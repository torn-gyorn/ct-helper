// Requires Node 20+, Chrome and playwright-core. Run: node --test ct-helper.test.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { chromium } = require('playwright-core');

const source = readFileSync(`${__dirname}/ct-helper.user.js`, 'utf8');
const diagnostics = readFileSync(`${__dirname}/ct-diagnostics.user.js`, 'utf8');
const pageUrl = 'https://www.torn.com/christmas_town.php';
let browser;
before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser.close(); });

function mockPage({ storage, prefs }) {
    for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value);
    const values = new Map([['cthelper_hardy_prefs', prefs]]);
    window.unsafeWindow = window;
    window.GM_getValue = (key, fallback) => values.get(key) ?? fallback;
    window.GM_setValue = (key, value) => values.set(key, value);
    window.GM_addStyle = text => {
        const style = document.createElement('style');
        style.textContent = text;
        document.head.append(style);
    };
    window.GM_registerMenuCommand = (_, callback) => { window.showReport = callback; };
    window.clones = 0;
    window.fetch = (input, init) => {
        // Consume an actual Request body as native fetch does.
        if (input instanceof Request) window.requestText = input.text();
        const response = new Response(window.payload ?? '{}', { status: window.statusCode ?? 200 });
        response.clone = () => {
            window.clones++;
            return Response.prototype.clone.call(response);
        };
        window.lastResponse = response;
        return window.lastPromise = Promise.resolve(response);
    };
    window.send = async (query, data, init) => {
        window.payload = JSON.stringify(data);
        const response = await fetch(`/christmas_town.php?q=${query}`, init);
        return response.json();
    };
}

async function setup(t, { hash = '', storage = {}, prefs, head = '', diagnose = false } = {}) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
        if (msg.type() === 'warning' && msg.text().includes('could not process')) errors.push(msg.text());
    });
    t.after(async () => {
        await context.close();
        assert.deepEqual(errors, []);
    });
    // No traffic leaves the test browser, including image and audio requests.
    await page.route('**/*', route => route.request().isNavigationRequest()
        ? route.fulfill({ contentType: 'text/html', body: `<!doctype html><head>${head}</head>
            <body><div class="content-wrapper"><div id="christmastownroot"></div></div></body>` })
        : route.abort());
    await page.addInitScript({ content: `(${mockPage})(${JSON.stringify({ storage, prefs })});\n${source}\n${diagnose ? diagnostics : ''}` });
    await page.goto(pageUrl + hash);
    return page;
}

test('only CT responses are cloned; even invalid JSON and HTTP errors remain readable', async t => {
    const page = await setup(t);
    const result = await page.evaluate(async () => {
        window.payload = '<html>login</html>';
        const responses = [];
        for (const url of ['/chat.php?q=move', 'https://other.test/christmas_town.php?q=initMap',
            '?q=movement', '?q=move', '?q=openChest']) {
            if (url.includes('Chest')) window.statusCode = 500;
            const promise = fetch(url);
            if (promise !== window.lastPromise) throw Error('Promise replaced');
            const response = await promise;
            if (response !== window.lastResponse) throw Error('Response replaced');
            responses.push(await response.text());
        }
        return [clones, ...responses];
    });
    assert.deepEqual(result, [1, ...Array(5).fill('<html>login</html>')]);
});

test('early map response, delayed DOM, remount, highlights, settings and bonus reset', async t => {
    const page = await setup(t, {
        prefs: JSON.stringify({ checkbox: { obsolete: 'yes', highlight_npc: 'no' } }),
        head: `<script>send("initMap", { mapData: {
            inventory: [2, "3"].map(modifier => ({ category:"ornaments", modifierType:"speed", modifier })),
            items: [null, {image:{url:"/chests/1.gif"},position:{x:12,y:8}}],
            trigger: {message:"You find an item",item:{image:{url:"https://www.torn.com/images/items/42/large.png"}}},
            cellEvent: {prizes:[{category:"tornItems",type:42}]}
        } });</script>`
    });
    await page.waitForFunction(() => localStorage.ctHelperFound);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), { items: { 42: 2 } });
    const root = page.locator('#christmastownroot');
    await root.evaluate(el => { el.innerHTML = '<div class="appCTContainer_x"></div>'; });
    assert.match(await page.innerText('.hardyNearbyChests'), /Gold Chest at 12, 8/);
    assert.match(await page.innerText('.ctHelperSpeedRate'), /5%/);
    await root.evaluate(el => {
        el.innerHTML = `<div class="appCTContainer_y"><div class="items-layer"><div class="ct-item"></div></div>
            <div class="ct-user npc"><svg fill="#fa5b27"></svg></div><div class="ct-user npc"></div></div>`;
    });
    await page.waitForSelector('[npctype=santa]', { state: 'attached' });
    const ring = (selector, pseudo) => page.locator(selector).evaluate((el, pseudo) => {
        const style = getComputedStyle(el, pseudo);
        return [style.width, style.height, style.boxSizing, style.pointerEvents, style.borderTopWidth];
    }, pseudo);
    assert.deepEqual(await ring('[npctype=santa]', '::before'), ['30px', '30px', 'border-box', 'none', '3px']);
    assert.match(await page.innerText('.hardyNearbyChests'), /Gold Chest/);
    await page.locator('.ct-item').evaluate(el => { el.innerHTML = '<img src="/chests/2.gif">'; });
    await page.waitForSelector('[data-ct-highlight=silver_chest]', { state: 'attached' });
    await page.locator('.ct-item img').evaluate(img => { img.src = '/keys/gold.png'; });
    await page.waitForSelector('[data-ct-highlight=chest_keys]', { state: 'attached' });
    await page.locator('.ct-item').evaluate(el => {
        el.style.cssText = 'position:absolute;width:30px;height:30px';
    });
    assert.deepEqual(await ring('.ct-item', '::after'), ['30px', '30px', 'border-box', 'none', '3px']);
    assert.equal(await page.locator('.ct-item').evaluate(el => el.offsetWidth), 30);
    await page.evaluate(() => {
        document.querySelector('.ctRecordLink').click();
        document.querySelector('.ctRecordLink').click();
    });
    assert.equal(await page.locator('.hardy_modal').count(), 1);
    assert.equal(await page.locator('#ct_highlight_npc').isChecked(), false);
    await page.locator('#ct_highlight_npc').check();
    await page.click('.hardy-save-prefs');
    assert.equal(await page.evaluate(() => JSON.parse(GM_getValue('cthelper_hardy_prefs')).checkbox.highlight_npc), 'yes');
    await page.evaluate(() => send('move', { mapData: { items: [], inventory: [] } }));
    await page.waitForFunction(() => document.querySelector('.ctHelperSpeedRate').textContent.includes('0%'));
    assert.match(await page.textContent('.hardyNearbyChests'), /\(0\)/);
});

test('late map response still records a prize without restoring stale items', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        window.payload = JSON.stringify({ mapData: {
            position: { x: 1, y: 2 },
            inventory: [{ category: 'ornaments', modifierType: 'itemSpawn', modifier: 12 }],
            items: [{ image: { url: '/gift' }, position: { x: 1, y: 2 } }],
            cellEvent: { prizes: [{ category: 'tornItems', type: 8 }] }
        } });
        const older = fetch(new URL('?other=1&q=initMap', location.href));
        const clone = lastResponse.clone;
        lastResponse.clone = () => ({ json: () => new Promise(resolve => {
            window.release = () => resolve(clone().json());
        }) });
        await older;
        await send('move', { mapData: { position: { x: 2, y: 5 }, items: [
            { image: { url: '/gift' }, position: { x: 10, y: 9 } },
            { image: { url: '/keys/gold.png' }, position: { x: 3, y: 4 } }
        ] } });
    });
    await page.waitForFunction(() => document.querySelector('.hardyNearbyItems')?.textContent.includes('Golden Key'));
    await page.evaluate(() => release());
    await page.waitForFunction(() => localStorage.ctHelperFound);
    assert.deepEqual(await page.locator('.hardyNearbyItems .ctGuideRow').allInnerTexts(), [
        'Golden Key at 3, 4\n1 right · 1 down', 'Mystery Gift at 10, 9\n8 right · 4 up'
    ]);
    assert.match(await page.textContent('.ctHelperSpawnRate'), /12%/);
    await page.click('.ctTrail summary');
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent === '2 visited · 0 event tiles');
});

test('map arrow tracks movement, pins a chest, marks arrival and falls back to the nearest find', async t => {
    const page = await setup(t);
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = `
            <div class="appCTContainer"><div class="ct-wrap" style="height:300px;position:relative">
                <div class="items-layer" style="position:absolute;top:180px;left:0">
                    <div class="ct-item" style="position:absolute;left:120px;top:-90px;width:30px;height:30px"></div>
                </div>
            </div></div>`;
        window.finds = [
            { image: { url: '/gift' }, position: { x: 4, y: 3 } },
            { image: { url: '/chests/1.gif' }, position: { x: 1, y: 5 } }
        ];
        window.move = (x, y, items = finds) => send('move', { mapData: { position: { x, y }, items } });
        return move(3, 3);
    });
    const pointer = page.locator('.ctMapGuide');
    const angle = () => pointer.evaluate(el => parseFloat(el.style.getPropertyValue('--ct-angle')));
    await page.waitForSelector('.items-layer > .ctMapGuide');
    assert.equal(await angle(), Math.PI / 2);
    assert.equal(await pointer.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
    const rect = await pointer.boundingBox();
    const layer = await page.locator('.items-layer').boundingBox();
    assert.equal(rect.x + rect.width / 2 - layer.x, 123);
    assert.equal(rect.y + rect.height / 2 - layer.y, -75);
    await page.click('.hardyNearbyChests button');
    assert.equal(await angle(), -Math.PI / 4);
    await page.evaluate(() => move(1, 4));
    await page.waitForFunction(() => document.querySelector('.ctFollowing').textContent.includes('1 up'));
    assert.equal(await angle(), 0);
    await page.evaluate(() => move(1, 5));
    await page.waitForSelector('.ctMapGuide.ctArrived');
    assert.match(await page.innerText('.ctFollowing'), /Here · Pinned/);
    await page.evaluate(() => move(1, 5, [finds[0]]));
    await page.waitForSelector('.hardyNearbyItems .ctFollowing');
    assert.ok(Math.abs(await angle() - Math.atan2(3, -2)) < 1e-10);
    await page.evaluate(() => document.querySelector('.items-layer').remove());
    await page.waitForSelector('.ct-wrap > .ctMapGuide.ctCompass');
    await page.evaluate(() => move(2, 5, []));
    await page.waitForSelector('.ctMapGuide', { state: 'detached' });
    assert.equal(await page.locator('.ctGuideRow').count(), 0);
});

test('trail uses reported steps and events, ignores walking and resets on map changes', async t => {
    const page = await setup(t);
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        const position = { x: 180, y: -432 };
        return send('initMap', { mapData: { map: { id: 'a' }, position,
            steps: [{ position }, { position: { x: 180, y: -433 } }, null],
            objects: [{ position: { x: 181, y: -432 } }]
        } });
    });
    await page.click('.ctTrail summary');
    const stats = count => page.waitForFunction(text =>
        document.querySelector('.ctTrailStats').textContent === text, count);
    await stats('2 visited · 0 event tiles');
    const move = (x, trigger, cellEvent) => page.evaluate(data => send('move', { mapData: data }),
        { position: { x, y: -432 }, trigger, cellEvent });
    await move(179, { type: 'speed' });
    await stats('3 visited · 0 event tiles');
    await move(178, { type: 'speed' }, { type: 'gameSnowball' });
    await stats('4 visited · 1 event tile');
    await page.getByRole('button', { name: 'Fit map' }).click();
    await move(179, { type: 'speed' });
    await page.waitForFunction(() => {
        const ctx = document.querySelector('.ctTrail canvas').getContext('2d');
        const rgb = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3).join();
        return rgb(210, 135) === '255,209,102' && rgb(240, 135) === '255,255,255' &&
            rgb(270, 165) === '65,136,191';
    });
    await move(178, { type: 'speed' });
    await move(177, { type: '<b>Event</b>' });
    await stats('5 visited · 2 event tiles');
    assert.deepEqual(await page.locator('.ctTrailEvents p').allTextContents(),
        ['Snowball · 178, -432', '<b>Event</b> · 177, -432']);
    assert.equal(await page.locator('.ctTrailEvents b').count(), 0);
    await page.evaluate(() => send('initMap', { mapData: { map: { id: 'b' }, position: { x: 0, y: 0 } } }));
    await stats('1 visited · 0 event tiles');
    assert.equal(await page.locator('.ctTrailEvents p').count(), 0);
    await page.evaluate(() => send('initMap', { mapData: { map: { id: 'a' }, position: { x: 180, y: -432 } } }));
    await stats('5 visited · 2 event tiles');
});

test('gift and chest markers are ignored in old trails and live finds, leaving landmarks and counts intact', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        const old = ['Item', 'Prize', 'gameCombinationChest', 'Gift', 'gate'].map((event, x) => ({ x, y: 0, event }));
        sessionStorage.setItem('ctHelperTrail:town', JSON.stringify(old));
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        await send('initMap', { mapData: { map: { id: 'town' }, position: { x: 0, y: 0 } } });
        await send('move', { mapData: { position: { x: 4, y: 0 }, trigger: {
            type: 'Item', message: 'You find a gift', item: { image: { url: '/images/items/57/large.png' } }
        } } });
        await send('move', { mapData: { position: { x: 5, y: 0 }, trigger: { type: 'mysteryGift' } } });
        await send('move', { mapData: { position: { x: 6, y: 0 }, cellEvent: {
            type: 'goldChest', prizes: [{ category: 'tornItems', type: 57 }]
        } } });
    });
    await page.click('.ctTrail summary');
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent === '7 visited · 1 event tile');
    assert.deepEqual(await page.locator('.ctTrailEvents p').allTextContents(), ['gate · 4, 0']);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound).items[57]), 2);
});

test('default events need a description; saved visits, real landmarks and game names survive', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        sessionStorage.setItem('ctHelperTrail:town', JSON.stringify([
            { x: 485, y: -3, event: 'default', blocked: [true] },
            { x: 485, y: -2, event: 'gate' }
        ]));
        window.enter = id => send('initMap', { mapData: { map: { id }, position: { x: 485, y: -2 } } });
        await enter('town');
        const step = (y, trigger, cellEvent) => send('move', { mapData: { position: { x: 485, y }, trigger, cellEvent } });
        await step(-2, { type: 'default' });
        await step(-1, { type: ' Default ', message: ' <br> &nbsp; ' });
        await step(0, { type: 'default', message: 'You walk north.' });
        await step(1, { type: 'default', message: 'You find a gift' });
        await step(2, { type: 'default', message: '<b>North Bridge</b>  is open.' });
        await step(3, null, { type: 'default', title: 'Default', description: 'Ice rink' });
        await step(4, { type: 'gate' }, { type: 'default', message: 'Other text' });
        await step(5, { type: 'default', message: 'Other text' }, { gameType: 'gameHangman' });
    });
    await page.click('.ctTrail summary');
    const check = async () => {
        await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent === '9 visited · 5 event tiles');
        assert.deepEqual(await page.locator('.ctTrailEvents p').allTextContents(), [
            'gate · 485, -2', 'North Bridge is open. · 485, 2', 'Ice rink · 485, 3',
            'gate · 485, 4', 'Hangman · 485, 5'
        ]);
    };
    await check();
    await page.evaluate(() => enter('elsewhere'));
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('1 visited'));
    const old = await page.evaluate(() => JSON.parse(sessionStorage['ctHelperTrail:town'])[0]);
    assert.equal(old.event, '');
    assert.equal(old.blocked[0], true);
    await page.evaluate(() => enter('town'));
    await check();
});

test('quest tiles persist by map across resets and new tabs without treating old locations as current visits', async t => {
    const page = await setup(t, { head: `<script>
        window.enter = id => send('initMap', { mapData: { map: { id }, position: { x: 0, y: -3 } } });
        window.step = (x, trigger, cellEvent) => send('move', { mapData: { position: { x, y: -3 }, trigger, cellEvent } });
        document.addEventListener('DOMContentLoaded', () => {
            document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"><div class="ct-wrap"></div></div>';
        });
        enter('one');
    </script>` });
    await page.waitForSelector('.ctTrail summary');
    await page.evaluate(async () => {
        await step(1, { type: 'default', message: '<b>Crystal</b> 1/5' });
        await step(2, { type: 'setVariable' });
        await step(3, null, { type: 'default', message: 'Crystal collected' });
        await step(4, { type: 'default', message: 'You still need 3/5.' });
        await step(5, { type: 'Item', message: 'Collected 1/5', item: {} });
        await step(6, { type: 'default', message: 'Gift collected' });
        await step(7, null, { type: 'gameCombinationChest', message: 'Found 2/4' });
        await step(8, { type: 'default', message: 'You already collected this one.' });
        await step(9, { type: 'gameHangman', message: 'You have found 3/5 letters.' });
    });
    await page.click('.ctTrail summary');
    const count = text => page.waitForFunction(t => document.querySelector('.ctQuestCount')?.textContent === t, text);
    await count('2/3 checked locally');
    const pins = page.locator('.ctQuestRows button:first-of-type');
    assert.deepEqual(await pins.allTextContents(), ['Crystal 1/5 · 1, -3', 'Crystal collected · 3, -3', 'Story trigger · 2, -3']);
    await page.getByRole('button', { name: 'Clear checks' }).click();
    await count('0/3 checked locally');
    await page.evaluate(() => step(3, { type: 'default', message: 'Crystal 1 of 5' }));
    await count('1/3 checked locally');
    assert.equal(await pins.nth(1).innerText(), 'Crystal 1 of 5 · 3, -3');
    await page.evaluate(() => enter('two'));
    await count('0/0 checked locally');
    const fresh = await page.context().newPage();
    // This page starts with empty session storage and the same local storage.
    await fresh.route('**/*', r => r.fulfill({ contentType: 'text/html', body:
        '<!doctype html><div id="christmastownroot"><div class="appCTContainer"><div class="ct-wrap"></div></div></div>' }));
    await fresh.addInitScript({ content: `(${mockPage})({storage:{}});\n${source}` });
    await fresh.goto(pageUrl);
    await fresh.evaluate(() => send('initMap', { mapData: { map: { id: 'one' }, position: { x: 0, y: -3 } } }));
    await fresh.click('.ctTrail summary');
    await fresh.waitForSelector('.ctQuestRows button');
    assert.equal(await fresh.innerText('.ctQuestCount'), '1/3 checked locally');
    assert.equal(await fresh.innerText('.ctQuestReport'), 'Last report from Torn: 1/5');
    assert.equal(await fresh.innerText('.ctTrailStats'), '1 visited · 0 event tiles');
    await fresh.click('.ctQuestRows button:first-of-type');
    assert.equal(await fresh.innerText('.ctQuestRoute'), 'Straight line · 1, -3');
    await fresh.getByRole('button', { name: 'Forget 1, -3' }).click();
    assert.equal(await fresh.innerText('.ctQuestCount'), '1/2 checked locally');
    assert.equal(await fresh.evaluate(() => clones), 1);
    await fresh.close();
});

test('Rickmas loads known blue pins, scans offscreen objects, and remembers discoveries separately from visits', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"><div class="ct-wrap"></div></div>';
        window.rickmas = '61e05a61dfbf5c4f5d177792';
        localStorage.setItem(`ctHelperQuests:${rickmas}`, JSON.stringify({ report: '2/5', spots: [
            { x: 213, y: -421, label: 'My emitter', checked: true, manual: true },
            { x: 1, y: 0, label: 'Story trigger', checked: false }
        ] }));
        window.pin = (x, y) => ({ category: 'Gates', type: 13, position: { x, y } });
        window.enter = (id, objects = []) => send('initMap', { mapData: { map: { id }, position: { x: 0, y: 0 }, objects } });
        await enter(rickmas, [pin(20, 45), pin(20, 45), pin(212, -441), null, pin('10', 1),
            { ...pin(2, 3), category: 'Decorations' }, { ...pin(5, 6), type: 12 }]);
    });
    await page.click('.ctTrail summary');
    await page.waitForSelector('[data-spot="20,44"]');
    assert.equal(await page.innerText('.ctBluePins'), 'Blue pins (4)');
    assert.equal(await page.innerText('.ctTrailStats'), '1 visited · 0 event tiles');
    assert.equal(await page.innerText('.ctQuestReport'), 'Last report from Torn: 2/5');
    assert.equal(await page.innerText('[data-spot="213,-421"] .ctPinSpot'), 'My emitter · 213, -421');
    assert.ok(await page.isChecked('[data-spot="213,-421"] input'));
    await page.click('.ctBluePins');
    assert.equal(await page.locator('.ctQuestRows [data-spot]').count(), 4);
    assert.equal(await page.locator('[data-spot="1,0"]').count(), 0);
    await page.evaluate(() => send('move', { mapData: { position: { x: 1, y: 0 }, objects: { a: pin(30, -50) } } }));
    await page.waitForSelector('[data-spot="30,-51"]');
    assert.equal(await page.innerText('.ctBluePins'), 'Blue pins (5)');
    await page.click('[data-spot="30,-51"] .ctPinSpot');
    assert.equal(await page.innerText('.ctQuestRoute'), 'Straight line · 30, -51');
    await page.click('[data-spot="212,-442"] .ctForgetSpot');
    await page.evaluate(() => enter('another', [pin(30, -50)]));
    await page.waitForSelector('.ctBluePins', { state: 'hidden' });
    assert.equal(await page.locator('.ctPinSpot').count(), 0);
    await page.evaluate(() => enter(rickmas));
    await page.waitForSelector('[data-spot="30,-51"]');
    assert.equal(await page.innerText('.ctBluePins'), 'Blue pins (4)');
    assert.equal(await page.locator('[data-spot="212,-442"]').count(), 0);
    assert.equal(await page.evaluate(() => clones), 4);
});

test('Rickmas distinguishes visible pins, silent story tiles and the reported component count', async t => {
    const page = await setup(t);
    await page.route('**/library/Gates/13.png', route => route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="31"><circle cx="10" cy="10" r="8"/></svg>' }));
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer"><div class="ct-wrap">
            <div class="map-overview"><div class="objects-layer"><div class="ct-object"
                style="left:6420px;top:12600px;width:26px;height:31px"><img src="/library/Gates/13.png"></div></div></div>
            </div></div>`;
        await document.querySelector('.ct-object img').decode();
        window.step = (y, message) => send('move', { mapData: { position: { x: 213, y }, trigger: { type: 'setVariable', message } } });
        await send('initMap', { mapData: { map: { id: '61e05a61dfbf5c4f5d177792' }, position: { x: 213, y: -424 }, currentBlocking: { top: false } } });
    });
    await page.click('.ctTrail summary');
    await page.waitForSelector('[data-spot="214,-421"]');
    assert.match(await page.innerText('.ctQuestRows'), /Below blue pin\?/);
    assert.equal(await page.innerText('.ctTrailStats'), '1 visited · 0 event tiles');
    await page.click('[data-spot="213,-421"] button:first-of-type');
    assert.equal(await page.innerText('.ctQuestRoute'), 'Next: 1 up · 213, -421 · Partial route');
    await page.evaluate(async () => {
        await step(-423, 'You walk north.');
        await step(-422, 'You walk north.');
        await step(-421, "You've obtained the Zeta Ray Emitter!\n\nZeta Ray Emitter: A portable, high-powered projector of zeta radiation used to cut through the fabric of space-time.\n\nYou have found 2 / 5 components.");
    });
    await page.waitForFunction(() => document.querySelector('.ctQuestCount').textContent === '1/6 checked locally');
    assert.equal(await page.innerText('.ctBluePins'), 'Blue pins (4)');
    assert.equal(await page.innerText('.ctQuestReport'), 'Last report from Torn: 2/5');
    assert.equal(await page.innerText('[data-spot="213,-421"] button:first-of-type'), 'Zeta Ray Emitter · 213, -421');
    await page.click('.ctClearChecks');
    assert.equal(await page.innerText('.ctQuestReport'), '');
    assert.equal(await page.innerText('.ctQuestCount'), '0/6 checked locally');
    assert.equal(await page.evaluate(() => clones), 4);
});

test('Explore follows reported exits around obstacles and manual quest pins are reversible', async t => {
    const page = await setup(t);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.evaluate(async () => {
        sessionStorage.setItem('ctHelperTrail:town', JSON.stringify([{ x: -1, y: 1, event: 'setVariable' }]));
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"><div class="ct-wrap"></div></div>';
        window.walk = (y, currentBlocking) => send('move', { mapData: { position: { x: 0, y }, currentBlocking } });
        await send('initMap', { mapData: { map: { id: 'town' }, position: { x: 0, y: 1 }, currentBlocking: { right: false, bottom: false } } });
        await walk(0, { top: false, rightTop: true });
    });
    await page.click('.ctTrail summary');
    await page.waitForSelector('.ctQuestRows button');
    assert.equal(await page.innerText('.ctQuestCount'), '0/1 checked locally');
    await page.getByRole('button', { name: 'Explore', exact: true }).click();
    assert.equal(await page.innerText('.ctQuestRoute'), 'Next: 1 up · 1, 1');
    assert.equal(await page.locator('.ctMapGuide').evaluate(el => el.style.getPropertyValue('--ct-angle')), '0rad');
    await page.evaluate(() => walk(1, { right: false, bottom: false }));
    await page.waitForFunction(() => document.querySelector('.ctQuestRoute').textContent === 'Next: 1 right · 1, 1');
    await page.getByRole('button', { name: 'Stop exploring' }).click();
    assert.equal(await page.locator('.ctMapGuide').count(), 0);
    await page.getByLabel('Quest tile label').fill('<b>Key</b>');
    await page.getByRole('button', { name: 'Save here' }).click();
    assert.equal(await page.locator('.ctQuestRows b').count(), 0);
    assert.equal(await page.innerText('.ctQuestCount'), '1/2 checked locally');
    await page.getByLabel('Checked at 0, 1').uncheck();
    await page.getByRole('button', { name: '<b>Key</b> · 0, 1' }).click();
    assert.equal(await page.innerText('.ctQuestRoute'), 'Arrived · 0, 1');
    await page.evaluate(() => walk(0, { top: false, rightTop: true }));
    await page.waitForFunction(() => document.querySelector('.ctQuestRoute').textContent === 'Next: 1 up · 0, 1');
    assert.equal(await page.innerText('.ctQuestCount'), '0/2 checked locally');
    assert.equal(await page.evaluate(() => clones), 4);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test('compact bonuses recover from a late install and defer to fresh inventory', async t => {
    const page = await setup(t);
    await page.setViewportSize({ width: 360, height: 740 });
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer">
            <div class="ct-wrap"><div class="items-container"></div></div></div>`;
        const inventory = ['itemSpawn', 'speed'].map((modifierType, i) => ({
            category: 'ornaments', modifierType, modifier: i ? 10 : 60
        }));
        document.querySelector('.items-container').__reactFiber$test = { return: { memoizedProps: { inventory } } };
        document.querySelector('.ct-wrap').__reactFiber$test = { return: { memoizedProps: {
            map: { id: 'late' }, position: { x: 44, y: -90 }
        } } };
    });
    await page.waitForSelector('.ctBonuses');
    assert.deepEqual(await page.locator('.ctBonuses span').allTextContents(), ['Spawn +60%', 'Speed +10%']);
    const toggle = await page.locator('.ctTrail summary').boundingBox();
    const spawn = await page.locator('.ctHelperSpawnRate').boundingBox();
    const speed = await page.locator('.ctHelperSpeedRate').boundingBox();
    assert.ok(toggle.x + toggle.width <= spawn.x);
    assert.equal(spawn.y, speed.y);
    await page.evaluate(() => send('initMap', { mapData: { inventory: [] } }));
    await page.waitForFunction(() => document.querySelector('.ctHelperSpeedRate').textContent === 'Speed +0%');
    assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage['ctHelperTrail:late'])), [{ x: 44, y: -90, event: '' }]);
});

test('trail stays beside the game when possible and follows movement without covering narrow screens', async t => {
    const page = await setup(t);
    await page.setViewportSize({ width: 1500, height: 800 });
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer" style="max-width:784px;margin:auto">
            <div></div><div class="ct-wrap" style="height:300px"></div></div>`;
        return send('initMap', { mapData: { position: { x: 49, y: 10 }, map: { id: 'trail' },
            steps: [{ position: { x: 0, y: 0 } }] } });
    });
    const game = page.locator('.ct-wrap');
    const panel = page.locator('.ctTrailBody');
    const toggle = page.locator('.ctTrail summary');
    await toggle.waitFor();
    const before = await game.boundingBox();
    assert.equal(await panel.isVisible(), false);
    await page.evaluate(() => send('move', { mapData: { position: { x: 50, y: 10 },
        currentBlocking: { top: true, right: false }, cellEvent: { gameType: 'gameHangman' }
    } }));
    await toggle.click();
    await page.waitForSelector('.ctTrail.ctSide .ctTrailEvents p');
    assert.deepEqual(await game.boundingBox(), before);
    const side = await panel.boundingBox();
    assert.ok(side.x >= before.x + before.width && side.x + side.width <= 1500);
    assert.equal(await page.innerText('.ctTrailEvents p'), 'Hangman · 50, 10');
    const follow = page.getByLabel('Follow me');
    const blocked = page.getByText('Blocked', { exact: true });
    assert.equal(await follow.isChecked(), true);
    await follow.uncheck();
    assert.equal(await blocked.isVisible(), false);
    await follow.check();
    assert.equal(await blocked.isVisible(), true);
    const pixel = (x, y) => page.locator('.ctTrail canvas').evaluate((el, [x, y]) =>
        [...el.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);
    assert.deepEqual(await pixel(240, 150), [255, 255, 255]);
    assert.deepEqual(await pixel(240, 138), [255, 120, 107]);
    assert.deepEqual(await pixel(251, 150), [145, 239, 210]);
    await page.evaluate(() => send('move', { mapData: { position: { x: 51, y: 10 } } }));
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('4 visited'));
    assert.deepEqual(await pixel(210, 150), [255, 209, 102]);
    assert.deepEqual(await pixel(210, 138), [255, 120, 107]);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.waitForSelector('.ctTrail:not(.ctSide) .ctTrailBody');
    const narrow = await panel.boundingBox();
    assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 360);
    assert.ok(narrow.y + narrow.height <= (await game.boundingBox()).y);
    await toggle.click();
    assert.equal(await panel.isVisible(), false);
    assert.equal(await page.evaluate(() => clones), 3);
});

test('teleports switch to local terrain, label both ends on the full map and survive revisits', async t => {
    const page = await setup(t, { head: `<script>
        document.addEventListener('DOMContentLoaded', () => {
            document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        });
        window.enter = id => send('initMap', { mapData: { map: { id }, position: { x: -1, y: 0 } } });
        enter('town');
    </script>` });
    await page.click('.ctTrail summary');
    const links = page.locator('.ctLinks button');
    const local = page.getByRole('button', { name: 'Local area' });
    const fit = page.getByRole('button', { name: 'Fit map' });
    const canvas = page.locator('.ctTrail canvas');
    const pixel = (x, y) => canvas.evaluate((el, [x, y]) =>
        [...el.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3), [x, y]);
    const move = (x, requested = x) => page.evaluate(([x, requested]) =>
        send('move', { mapData: { position: { x, y: 0 } } },
            { method: 'POST', body: JSON.stringify({ x: requested, y: 0 }) }), [x, requested]);
    await fit.click();
    await move(1000, 0);
    await links.first().waitFor();
    assert.equal(await local.getAttribute('aria-pressed'), 'true');
    assert.equal(await links.locator('span').innerText(), '0, 0 → 1000, 0');
    assert.deepEqual(await pixel(240, 150), [255, 255, 255]);
    await move(1001);
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent === '3 visited · 0 event tiles');
    assert.deepEqual(await pixel(252, 150), [255, 255, 255]);
    await links.click();
    assert.equal(await fit.getAttribute('aria-pressed'), 'true');
    assert.equal(await links.getAttribute('aria-pressed'), 'true');
    const color = await links.locator('b').evaluate(el => getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number));
    assert.deepEqual(await pixel(17, 143), color);
    assert.deepEqual(await pixel(463, 120), color);
    assert.deepEqual(await pixel(463, 150), [255, 255, 255]);
    assert.deepEqual(await pixel(235, 150), color);
    await links.click();
    assert.deepEqual(await pixel(235, 150), [10, 23, 37]);
    await move(0, 1000);
    await page.waitForFunction(() => document.querySelector('.ctLinks').textContent.includes('↔'));
    assert.equal(await links.count(), 1);
    assert.equal(await local.getAttribute('aria-pressed'), 'true');
    await page.evaluate(() => send('teleport', { mapData: { position: { x: -400, y: 330 } } }));
    await links.nth(1).waitFor();
    assert.equal(await links.nth(1).locator('span').innerText(), '0, 0 → -400, 330');
    assert.notEqual(...await links.locator('b').evaluateAll(nodes => nodes.map(n => getComputedStyle(n).backgroundColor)));
    await page.getByRole('button', { name: 'Reset view' }).click();
    assert.equal(await page.getByLabel('Follow me').isChecked(), true);
    await page.evaluate(() => enter('other'));
    await page.locator('.ctTeleports').waitFor({ state: 'hidden' });
    await page.evaluate(() => enter('town'));
    await links.nth(1).waitFor();
    await page.reload();
    await page.click('.ctTrail summary');
    await links.nth(1).waitFor();
    assert.deepEqual(await links.locator('span').allTextContents(), ['0, 0 ↔ 1000, 0', '0, 0 → -400, 330']);
});

test('diagonal, blocked, missed and out-of-order moves do not invent links; explicit jumps use the entrance', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        const position = { x: 0, y: 0 };
        await send('initMap', { mapData: { position, steps: [{ position: { x: 900, y: 300 } }] } });
        await send('move', { mapData: { position } }, { body: '{"x":1,"y":0}' });
        await send('move', { mapData: { position: { x: 1, y: 1 } } }, { body: '{"x":1,"y":1}' });
        window.statusCode = 500;
        await send('move', {});
        window.statusCode = 200;
        await send('move', { mapData: { position: { x: 20, y: 10 } } });
    });
    await page.click('.ctTrail summary');
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('4 visited'));
    await page.evaluate(async () => {
        const older = fetch('?q=move');
        window.lastResponse.clone = () => ({ json: () => new Promise(resolve => {
            window.deliverLate = () => resolve({ mapData: { position: { x: 50, y: 10 } } });
        }) });
        await older;
        await send('move', { mapData: { position: { x: 60, y: 10 } } });
        deliverLate();
    });
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('6 visited'));
    assert.equal(await page.locator('.ctLinks button').count(), 0);
    assert.equal(await page.getByLabel('Follow me').isChecked(), true);
    await page.evaluate(() => send('move', { mapData: {
        position: { x: 60, y: 11 }, trigger: { type: 'teleport', position: { x: 61, y: 10 } }
    } }));
    await page.waitForSelector('.ctLinks button');
    assert.equal(await page.innerText('.ctLinks span'), '61, 10 → 60, 11');
    assert.equal(await page.innerText('.ctTrailStats'), '7 visited · 0 event tiles');
});

test('minimap drag, wheel, keyboard and reset change only the view and resume following at default zoom', async t => {
    const page = await setup(t);
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        window.walk = x => send('move', { mapData: { position: { x, y: 0 } } });
        return send('initMap', { mapData: { position: { x: 0, y: 0 }, steps: [
            { position: { x: -2, y: 0 } }, { position: { x: -4, y: 0 } }
        ] } });
    });
    await page.click('.ctTrail summary');
    const canvas = page.locator('.ctTrail canvas');
    const follow = page.getByLabel('Follow me');
    const sample = (x, y = 150) => canvas.evaluate((el, [x, y]) =>
        Array.from(el.getContext('2d').getImageData(x, y, 1, 1).data).slice(0, 3), [x, y]);
    const white = [255, 255, 255], blue = [65, 136, 191], empty = [10, 23, 37];
    await page.waitForFunction(() => document.querySelector('.ctTrailStats')?.textContent.startsWith('3 visited'));
    assert.equal(await follow.isChecked(), true);
    assert.deepEqual(await sample(240), white);
    assert.deepEqual(await sample(120), blue);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    assert.deepEqual(await sample(90), blue);
    assert.deepEqual(await sample(120), empty);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    assert.deepEqual(await sample(120), blue);
    const r = await canvas.boundingBox();
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + r.width / 8, cy - r.height / 10, { steps: 4 });
    await page.mouse.up();
    assert.equal(await follow.isChecked(), false);
    assert.deepEqual(await sample(300, 120), white);
    await page.evaluate(() => walk(1));
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('4 visited'));
    assert.deepEqual(await sample(330, 120), white);
    await canvas.press('ArrowRight');
    assert.deepEqual(await sample(290, 120), white);
    await page.getByRole('button', { name: 'Reset view' }).click();
    assert.equal(await follow.isChecked(), true);
    assert.deepEqual(await sample(240), white);
    assert.deepEqual(await sample(90), blue);
    await page.mouse.move(cx - r.width / 8, cy);
    await page.mouse.wheel(0, -160);
    await page.waitForFunction(() => !document.querySelector('.ctFollow').checked);
    assert.deepEqual(await sample(270), white);
    await canvas.press('Home');
    await page.evaluate(() => walk(2));
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('5 visited'));
    assert.deepEqual(await sample(240), white);
    assert.deepEqual(await sample(60), blue);
    assert.equal(await page.evaluate(() => clones), 3);
});

test('full-map PNG downloads include or omit all markers independently of the current view', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer"><div class="map-overview">
            <div class="objects-layer"><div class="ct-object" style="left:-150px;top:-150px;width:330px;height:330px">
                <img></div></div></div></div>`;
        const img = document.querySelector('.ct-object img');
        img.src = 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="#008000"/></svg>');
        await img.decode();
        await send('initMap', { mapData: { position: { x: 0, y: 0 }, trigger: { type: 'gate' } } });
    });
    await page.click('.ctTrail summary');
    await page.waitForFunction(() => document.querySelector('.ctTrail canvas').getContext('2d').getImageData(140, 60, 1, 1).data[1] === 128);
    await page.evaluate(() => send('move', { mapData: { position: { x: 1, y: 0 }, currentBlocking: { top: true } } }));
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent.startsWith('2 visited'));
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.locator('.ctTrail canvas').press('ArrowRight');
    const snapshot = () => page.locator('.ctTrail canvas').evaluate(el => el.toDataURL());
    const before = await snapshot();
    async function download() {
        const [file] = await Promise.all([
            page.waitForEvent('download'), page.getByRole('button', { name: 'Export PNG' }).click()
        ]);
        assert.match(file.suggestedFilename(), /\.png$/);
        const bytes = readFileSync(await file.path());
        assert.equal(bytes.toString('ascii', 1, 4), 'PNG');
        return page.evaluate(async data => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + data;
            await img.decode();
            const ctx = new OffscreenCanvas(img.width, img.height).getContext('2d');
            ctx.drawImage(img, 0, 0);
            const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
            return [img.width, img.height, rgb(8, 8), rgb(88, 88), rgb(104, 88), rgb(104, 82)];
        }, bytes.toString('base64'));
    }
    const green = [0, 128, 0];
    assert.deepEqual(await download(), [192, 176, green, [255, 209, 102], [255, 255, 255], [255, 120, 107]]);
    await page.getByLabel('Include markers').uncheck();
    assert.deepEqual(await download(), [192, 176, green, green, green, green]);
    assert.equal(await snapshot(), before);
    assert.equal(await page.evaluate(() => clones), 2);
});

test('minimap stitches loaded scenery across chunk boundaries without inventing visits or events', async t => {
    const page = await setup(t);
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer"><div class="map-overview">
            <div class="world"><div class="negative-coordinates" style="top:15000px">
                <div class="objects-layer"></div><div class="users-layer"></div>
            </div></div></div></div>`;
        window.layer = document.querySelector('.objects-layer');
        window.pan = x => document.querySelector('.world').style.transform = `translate(${(5-x)*30}px,-14850px)`;
        window.sprite = (left, top, size, color, upper = false, parent = layer) => {
            const node = document.createElement('div');
            node.className = upper ? 'ct-object top-level' : 'ct-object';
            node.style.cssText = `left:${left*30}px;top:${top*30}px;width:${size*30}px;height:${size*30}px`;
            const img = new Image();
            node.append(img);
            parent.append(node);
            img.src = 'data:image/svg+xml,' + encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30"><rect width="30" height="30" fill="${color}"/></svg>`);
            return img.decode();
        };
        pan(0);
        await Promise.all([
            sprite(-6, -6, 2, '#ff0000', true), // only one corner is visible
            sprite(-5, -5, 11, '#008000'),
            sprite(4, 4, 2, '#ffff00', true),
            sprite(4, 4, 2, '#ff00ff', true, document.querySelector('.users-layer'))
        ]);
        await send('initMap', { mapData: { map: { id: 'one' }, position: { x: 0, y: 0 } } });
    });
    await page.click('.ctTrail summary');
    const colorAt = (x, y, rgb) => page.waitForFunction(([x, y, rgb]) => {
        const ctx = document.querySelector('.ctTrail canvas').getContext('2d');
        return [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3).join() === rgb;
    }, [x, y, rgb]);
    await colorAt(118, 28, '255,0,0');
    await colorAt(362, 272, '255,255,0');
    await colorAt(240, 28, '0,128,0');
    assert.equal(await page.innerText('.ctTrailStats'), '1 visited · 0 event tiles');
    await page.click('.ctTrail summary');
    await page.evaluate(async () => {
        layer.replaceChildren();
        await sprite(-1, -5, 11, '#0000ff');
        await send('move', { mapData: { position: { x: 4, y: 0 }, trigger: { type: 'gate' } } });
        pan(4);
    });
    await page.click('.ctTrail summary');
    // The original west edge is retained, and the new east edge and overlap are blue.
    await page.getByRole('button', { name: 'Fit map' }).click();
    await colorAt(69, 28, '255,0,0');
    await colorAt(240, 28, '0,0,255');
    await colorAt(411, 272, '0,0,255');
    assert.equal(await page.innerText('.ctTrailStats'), '2 visited · 1 event tile');
    await page.evaluate(() => sprite(8, 4, 2, '#00ffff', true));
    await colorAt(411, 272, '0,255,255');
    await page.getByLabel('Follow me').check();
    await colorAt(362, 272, '0,255,255');
    await page.evaluate(async () => {
        layer.replaceChildren();
        pan(0);
        await sprite(-5, -5, 11, '#800080');
        await send('initMap', { mapData: { map: { id: 'two' }, position: { x: 0, y: 0 } } });
    });
    await page.getByLabel('Follow me').uncheck();
    await colorAt(118, 28, '128,0,128');
    assert.equal(await page.innerText('.ctTrailStats'), '1 visited · 0 event tiles');
    await page.evaluate(async () => {
        layer.replaceChildren();
        pan(4);
        await sprite(-1, -5, 11, '#0000ff');
        await send('initMap', { mapData: { map: { id: 'one' }, position: { x: 4, y: 0 } } });
    });
    await page.waitForFunction(() => document.querySelector('.ctFollow').checked);
    await page.getByRole('button', { name: 'Fit map' }).click();
    await colorAt(69, 28, '255,0,0');
    await colorAt(411, 272, '0,0,255');
    assert.equal(await page.innerText('.ctTrailStats'), '2 visited · 1 event tile');
    assert.equal(await page.evaluate(() => clones), 4);
    await page.reload();
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        return send('initMap', { mapData: { map: { id: 'one' }, position: { x: 4, y: 0 } } });
    });
    await page.click('.ctTrail summary');
    await page.getByRole('button', { name: 'Fit map' }).click();
    await colorAt(69, 28, '255,0,0');
    await colorAt(411, 272, '0,0,255');
});

test('trail survives a tab reload and handles a corrupted map entry', async t => {
    const page = await setup(t, { head: `<script>
        send('initMap', { mapData: { map: { id: 'town' }, position: { x: 0, y: 0 } } });
        document.addEventListener('DOMContentLoaded', () => {
            document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        });
    </script>` });
    await page.click('.ctTrail summary');
    await page.evaluate(() => send('move', { mapData: {
        position: { x: 1, y: 0 }, trigger: { type: 'gate', message: 'unneeded text' }
    } }));
    await page.waitForSelector('.ctTrailEvents p');
    await page.reload();
    await page.click('.ctTrail summary');
    assert.equal(await page.innerText('.ctTrailEvents p'), 'gate · 1, 0');
    const stored = await page.evaluate(() => JSON.parse(sessionStorage.getItem('ctHelperTrail:town')));
    assert.deepEqual(stored, [{ x: 0, y: 0, event: '' }, { x: 1, y: 0, event: 'gate' }]);
    await page.evaluate(() => {
        sessionStorage.setItem('ctHelperTrail:other', '{');
        return send('initMap', { mapData: { map: { id: 'other' }, position: { x: 12, y: 30 } } });
    });
    await page.waitForFunction(() => document.querySelector('.ctTrailStats').textContent === '1 visited · 0 event tiles');
});

test('arrow uses the center of the 11-by-11 map before any item sprites appear', async t => {
    const page = await setup(t);
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = `<div class="appCTContainer">
            <div class="ct-wrap"><div class="map-overview" style="width:330px;height:330px"></div></div></div>`;
        return send('initMap', { mapData: { position: { x: 180, y: -432 },
            items: [{ image: { url: '/gift' }, position: { x: 181, y: -432 } }]
        } });
    });
    const arrow = await page.locator('.map-overview > .ctMapGuide').boundingBox();
    const map = await page.locator('.map-overview').boundingBox();
    assert.equal(arrow.x + arrow.width / 2 - map.x, 183);
    assert.equal(arrow.y + arrow.height / 2 - map.y, 165);
});

test('minigame Request bodies, game cleanup and successful chest tracking', async t => {
    const page = await setup(t, { prefs: 'invalid' });
    const body = await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="ct-wrap"></div>';
        window.payload = JSON.stringify({ progress: { word: 'YHLOL' } });
        await fetch(new Request('?a=1&q=miniGameAction', {
            method: 'POST', body: JSON.stringify({ action: 'start', gameType: 'gameWordFixer' })
        }));
        return JSON.parse(await window.requestText);
    });
    assert.equal(body.gameType, 'gameWordFixer');
    assert.equal(await page.innerText('.hardyGameBoxContent'), 'HOLLY');
    await page.evaluate(async () => {
        const prizes = [{ category: 'tornItems', type: '10' }, { category: 'other', type: 3 }];
        await send('miniGameAction', { finished: true, prizes }, { body: 'not JSON' });
        await send('openChest', { status: 'failure', prizes });
        await send('openChest', { status: 'success', prizes });
    });
    await page.waitForFunction(() => JSON.parse(localStorage.ctHelperFound).items[10] === 2);
    assert.equal(await page.locator('.ctHelperGameBox').count(), 0);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), { items: { 10: 2 } });
});

async function setupWordFixer(t, prefs) {
    const page = await setup(t, { prefs });
    await page.evaluate(() => {
        const root = document.querySelector('#christmastownroot');
        window.mountWord = () => {
            root.innerHTML = `<div class="ct-wrap"><div class="ctMiniGameWrapper___test">
                <div class="game-board___test"><ul class="lists-background___test"></ul>
                <ul class="lists-draggable___test"></ul><div><li class="draggable-item___test">X</li></div>
                </div></div></div><input id="chat">`;
            window.row = root.querySelector('.lists-draggable___test');
        };
        window.showLetters = text => {
            row.previousElementSibling.replaceChildren(...[...text].map(() => document.createElement('li')));
            row.replaceChildren(...[...text].map(c => {
                const tile = document.createElement('li');
                tile.tabIndex = 0;
                tile.setAttribute('aria-roledescription', 'sortable');
                tile.textContent = c;
                return tile;
            }));
        };
        window.round = async (word, action = 'start', finished = false) => {
            await send('miniGameAction', { finished, ...(word != null && { progress: { word } }) },
                { body: JSON.stringify({ gameType: 'gameWordFixer', action }) });
        };
        mountWord();
    });
    return page;
}

test('Word Fixer solves the eight recorded boards in 24 manual drags, with no extra requests', async t => {
    const page = await setupWordFixer(t);
    const boards = [
        ['tyo', 'TOY', 1], ['gdol', 'GOLD', 1], ['leslb', 'BELLS', 3], ['sglhit', 'LIGHTS', 3],
        ['hdiayol', 'HOLIDAY', 3], ['uieetldy', 'YULETIDE', 4], ['laepfirec', 'FIREPLACE', 4], ['rtncecraku', 'NUTCRACKER', 5]
    ];
    const results = await page.evaluate(async boards => {
        let drags = 0;
        for (const [scramble, target, minimum] of boards) {
            showLetters(scramble.toUpperCase());
            await round(scramble, drags ? 'completeLevel' : 'start');
            await new Promise(resolve => requestAnimationFrame(resolve));
            if (document.querySelector('.ctFixPanel strong').textContent !== target) throw Error(target);
            for (let left = minimum; left; left--) {
                const tiles = [...row.children];
                const from = tiles.findIndex(t => t.dataset.ctFix === 'pick');
                const to = tiles.findIndex(t => t.dataset.ctFix === 'drop');
                if (from < 0 || to < 0 || from === to || row.previousElementSibling.children[to].dataset.ctFix !== 'slot') {
                    throw Error(`Missing drag for ${row.textContent}`);
                }
                const hint = document.querySelector('.ctFixHint').textContent;
                if (hint !== `Drag ${tiles[from].textContent} #${from + 1} to #${to + 1} · ${left} drag${left === 1 ? '' : 's'} left`) throw Error(hint);
                const [tile] = tiles.splice(from, 1);
                tiles.splice(to, 0, tile);
                row.replaceChildren(...tiles);
                drags++;
                await Promise.resolve();
            }
            if (row.textContent !== target || document.querySelector('[data-ct-fix]') ||
                document.querySelector('.ctFixHint').textContent !== 'In order') throw Error(`Unsolved ${row.textContent}`);
        }
        return { drags, clones };
    }, boards);
    assert.deepEqual(results, { drags: 24, clones: 8 });
    await page.evaluate(() => round('', 'completeLevel', true));
    await page.waitForSelector('.ctHelperGameBox', { state: 'detached' });
});

test('Word Fixer points to the gold letter and keeps the cyan destination fixed while dragging', async t => {
    const page = await setupWordFixer(t);
    await page.addStyleTag({ content: `
        .game-board___test { position: relative; height: 120px; }
        .game-board___test ul { display: flex; position: absolute; top: 50px; margin: 0; padding: 0; }
        .game-board___test li { list-style: none; width: 36px; height: 36px; margin: 0 4px; background: white; }
    ` });
    await page.evaluate(async () => { showLetters('RTNCECRAKU'); await round('rtncecraku'); });
    const slot = page.locator('[data-ct-fix="slot"]');
    const drop = page.locator('[data-ct-fix="drop"]');
    const pick = page.locator('[data-ct-fix="pick"]');
    const color = node => node.evaluate(n => getComputedStyle(n).backgroundColor);
    const arrow = node => node.evaluate(n => getComputedStyle(n, '::after').content);
    await slot.waitFor();
    const before = await slot.boundingBox();
    assert.deepEqual(await drop.boundingBox(), before);
    assert.equal(await color(pick), 'rgb(255, 218, 98)');
    assert.equal(await color(drop), 'rgb(69, 227, 255)');
    assert.equal(await pick.evaluate(n => getComputedStyle(n, '::after').color), await color(pick));
    assert.equal(await color(page.locator('.ctFixPick')), await color(pick));
    assert.equal(await color(page.locator('.ctFixDrop')), await color(drop));
    assert.equal(await arrow(pick), '"DRAG"');
    assert.equal(await arrow(slot), 'none');
    assert.equal(await arrow(drop), 'none');
    await page.evaluate(() => {
        row.querySelector('[data-ct-fix="pick"]').setAttribute('aria-pressed', 'true');
        row.querySelector('[data-ct-fix="drop"]').style.transform = 'translateX(-44px)';
    });
    assert.notDeepEqual(await drop.boundingBox(), before);
    assert.deepEqual(await slot.boundingBox(), before);
    assert.equal(await color(drop), 'rgb(255, 255, 255)');
    assert.equal(await color(slot), 'rgb(69, 227, 255)');
    assert.equal(await arrow(pick), 'none');
});

test('Word Fixer follows off-plan drops and remounts, and only focuses a tile on request', async t => {
    const page = await setupWordFixer(t);
    await page.setViewportSize({ width: 360, height: 760 });
    await page.evaluate(() => round('rtncecraku'));
    assert.equal(await page.innerText('.ctFixPanel strong'), 'NUTCRACKER');
    await page.evaluate(() => showLetters('RTNCECRAKU'));
    const pick = page.locator('[data-ct-fix="pick"]');
    await pick.waitFor();
    assert.equal(await page.locator('[data-ct-fix]').count(), 3);
    assert.equal(await page.locator('.draggable-item___test[data-ct-fix]').count(), 0);
    await page.keyboard.press('f');
    assert.ok(await pick.evaluate(n => n === document.activeElement));
    assert.equal(await page.evaluate(() => row.textContent), 'RTNCECRAKU');
    await page.locator('#chat').focus();
    await page.keyboard.press('f');
    assert.equal(await page.inputValue('#chat'), 'f');
    await page.evaluate(async () => {
        row.children[2].setAttribute('aria-pressed', 'true');
        document.dispatchEvent(new PointerEvent('pointerup', { clientX: 40 }));
        row.prepend(row.children[2]);
        row.firstElementChild.removeAttribute('aria-pressed');
        await round(null, 'completeLevel');
    });
    await page.waitForFunction(() => document.querySelector('.ctFixHint').textContent.endsWith('4 drags left'));
    assert.equal(await page.evaluate(() => row.textContent), 'NRTCECRAKU');
    await page.evaluate(() => { mountWord(); showLetters('NUTCRACKRE'); });
    await page.waitForFunction(() => document.querySelector('.ctFixHint')?.textContent.endsWith('1 drag left'));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => {
        row.children[8].firstChild.data = 'E';
        row.children[9].firstChild.data = 'R';
    });
    await page.waitForFunction(() => document.querySelector('.ctFixHint').textContent === 'In order');
    await page.evaluate(() => { showLetters('NUTCRACKRE'); });
    await pick.waitFor();
    await page.evaluate(() => round(null, 'leave'));
    await page.waitForSelector('.ctHelperGameBox', { state: 'detached' });
    assert.equal(await page.locator('[data-ct-fix]').count(), 0);
    assert.equal(await page.evaluate(() => clones), 3);
});

test('Word Fixer handles spaces, incomplete boards, unknown words and disabled assistance', async t => {
    const page = await setupWordFixer(t);
    await page.evaluate(async () => { showLetters('CANDYCNAE'); await round('candycnae'); });
    await page.waitForSelector('[data-ct-fix="pick"]');
    assert.equal(await page.innerText('.ctFixPanel strong'), 'CANDY CANE');
    await page.evaluate(() => showLetters('CANDY CNAE'));
    await page.waitForFunction(() => document.querySelector('.ctFixHint').textContent.endsWith('1 drag left'));
    await page.evaluate(() => showLetters('CANDY'));
    await page.waitForSelector('[data-ct-fix]', { state: 'detached' });
    await page.evaluate(() => round('qqq', 'completeLevel'));
    assert.match(await page.innerText('.ctFixPanel'), /No match/);
    assert.equal(await page.locator('[data-ct-fix]').count(), 0);
    const disabled = await setupWordFixer(t, JSON.stringify({ checkbox: { word_fixer: 'no' } }));
    await disabled.evaluate(async () => { showLetters('FLE'); await round('fle'); });
    assert.equal(await disabled.locator('.ctHelperGameBox, [data-ct-fix]').count(), 0);
});

async function setupHangman(t, prefs) {
    const page = await setup(t, { prefs });
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="ct-wrap"></div>';
        const play = async (action, data, character) => {
            await send('miniGameAction', data, { body: JSON.stringify({
                gameType: 'gameHangman', action, result: { character }
            }) });
            // Let the helper finish reading its independent copy of the response.
            await new Promise(resolve => {
                const channel = new MessageChannel();
                channel.port1.onmessage = () => { channel.port1.close(); channel.port2.close(); resolve(); };
                channel.port2.postMessage(null);
            });
        };
        window.startWord = words => play('start', { progress: { words } });
        window.guess = (letter, positions, mistakes, extra) => play('complete', { positions, mistakes, ...extra }, letter);
    });
    return page;
}

test('Hangman narrows repeated letters, accepts other guesses and follows the observed PAGEANT round', async t => {
    const page = await setupHangman(t);
    const next = page.locator('.ctHangmanNext');
    const matches = page.locator('.ctHangmanMatches');
    await page.evaluate(() => startWord([7]));
    assert.equal(await next.innerText(), 'A');
    await page.evaluate(() => guess('a', [4, 1], 0));
    assert.equal(await matches.innerText(), 'Matches: PACKAGE, PAGEANT, WASSAIL');
    assert.equal(await next.innerText(), 'G');
    await page.evaluate(() => guess('g', [2], 0));
    assert.equal(await matches.innerText(), 'Only match: PAGEANT');
    await page.evaluate(async () => {
        await startWord([7]);
        let mistakes = 0;
        for (const c of 'cfhkm') await guess(c, [], ++mistakes);
    });
    assert.match(await page.innerText('.ctHangmanSummary'), /1 life left/);
    assert.equal(await matches.innerText(), 'Matches: PAGEANT, SWEATER, TIDINGS, WASSAIL');
    await page.evaluate(() => guess('p', [0], 5));
    assert.equal(await matches.innerText(), 'Only match: PAGEANT');
    await page.evaluate(async () => {
        await guess('a', [1, 4], 5);
        await guess('a', [1, 4], 5);
        await guess('g', [2], 5);
        await guess('e', [3], 5);
        await guess('n', [5], 5);
    });
    assert.equal(await next.innerText(), 'T');
    await page.evaluate(() => guess('t', [6], 5, { board: {}, message: 'Congratulations!' }));
    assert.equal(await page.locator('.ctHelperGameBox').count(), 0);
});

test('Hangman filters the live alphabet, highlights the next key and keeps the native controls in place', async t => {
    const page = await setupHangman(t);
    await page.evaluate(async () => {
        await startWord([7]);
        window.mountKeys = () => {
            const board = document.querySelector('.ct-wrap');
            board.innerHTML = `<ul class="word___xyz"><li>A</li></ul><ul class="alphabet___xyz">${
                [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(c => `<li>${c}<div class="cross-letter___xyz"></div></li>`).join('')
            }</ul>`;
            for (const key of board.querySelectorAll('.alphabet___xyz li')) {
                key.onclick = () => { window.clicked = key.textContent; };
            }
        };
        mountKeys();
    });
    const keys = page.locator('.alphabet___xyz li');
    const key = c => keys.filter({ hasText: c });
    const suggested = page.locator('li[data-ct-hangman="next"]');
    const showAll = page.getByLabel('Show all untried');
    assert.equal(await suggested.innerText(), 'A');
    assert.equal(await suggested.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 218, 98)');
    assert.equal(await key('Z').isVisible(), false);
    const before = await key('G').boundingBox();
    await suggested.click();
    assert.equal(await page.evaluate(() => window.clicked), 'A');
    await page.evaluate(() => guess('a', [1, 4], 0));
    assert.equal(await suggested.innerText(), 'G');
    assert.deepEqual(await suggested.boundingBox(), before);
    assert.equal(await key('A').isVisible(), false);
    assert.equal(await page.locator('.word___xyz li').isVisible(), true);
    await page.evaluate(() => guess('g', [2], 0));
    assert.equal(await suggested.innerText(), 'P');
    const visible = () => keys.evaluateAll(nodes => nodes.filter(n => getComputedStyle(n).visibility === 'visible')
        .map(n => n.textContent).join(''));
    assert.equal(await visible(), 'ENPT');
    await showAll.check();
    assert.equal(await visible(), 'BCDEFHIJKLMNOPQRSTUVWXYZ');
    await page.evaluate(() => guess('z', [], 1));
    assert.equal(await showAll.isChecked(), true);
    assert.equal(await key('Z').isVisible(), false);
    await showAll.uncheck();
    await page.evaluate(() => mountKeys());
    assert.equal(await suggested.innerText(), 'P');
    assert.equal(await visible(), 'ENPT');
    await page.evaluate(() => guess('p', [], 2));
    assert.equal(await visible(), 'BCDEFHIJKLMNOQRSTUVWXY');
    assert.equal(await suggested.innerText(), 'E');
    await page.evaluate(() => guess('e', [], 6));
    assert.equal(await page.locator('[data-ct-hangman]').count(), 0);
    assert.equal(await visible(), 'ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    assert.equal(await page.evaluate(() => clones), 6);
});

test('Hangman adapts to the last life even when the possible words are unchanged', async t => {
    const page = await setupHangman(t);
    await page.evaluate(() => startWord([3]));
    const before = await page.innerText('.ctHangmanMatches');
    assert.equal(await page.innerText('.ctHangmanNext'), 'I');
    await page.evaluate(async () => {
        let mistakes = 0;
        for (const c of 'zqxkb') await guess(c, [], ++mistakes);
    });
    assert.equal(await page.innerText('.ctHangmanMatches'), before);
    assert.equal(await page.innerText('.ctHangmanNext'), 'E');
});

test('Hangman tracks spaces, recovers after a remount, and offers untried letters without matches', async t => {
    const page = await setupHangman(t);
    await page.evaluate(async () => {
        await startWord([5, 4]);
        await guess('c', [0, 6], 0);
        document.querySelector('#christmastownroot').replaceChildren();
    });
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="ct-wrap"></div>';
    });
    assert.equal(await page.innerText('.ctHangmanMatches'), 'Only match: CANDY CANE');
    await page.evaluate(() => guess('e', [], 1));
    assert.match(await page.innerText('.ctHangmanMatches'), /No match in the word list for C____ C___/);
    assert.equal(await page.innerText('.ctHangmanNext'), 'T');
    await page.evaluate(() => guess('t', [], 2));
    assert.equal(await page.innerText('.ctHangmanNext'), 'A');
    await page.evaluate(() => guess('a', [], 6));
    assert.equal(await page.locator('.ctHelperGameBox').count(), 0);
    const disabled = await setupHangman(t, JSON.stringify({ checkbox: { hangman: 'no' } }));
    await disabled.evaluate(() => startWord([7]));
    assert.equal(await disabled.locator('.ctHelperGameBox').count(), 0);
});

test('following Hangman suggestions solves every built-in answer with at most three misses', async t => {
    const page = await setupHangman(t);
    const words = JSON.parse(source.match(/const wordList = (\[.*\]);/)[1]);
    const result = await page.evaluate(async words => {
        let total = 0, worst = 0, requests = 0;
        for (const answer of words) {
            await startWord(answer.split(' ').map(w => w.length));
            requests++;
            const used = new Set();
            let misses = 0;
            const target = answer.toUpperCase();
            while ([...target].some(c => c !== ' ' && !used.has(c))) {
                const letter = document.querySelector('.ctHangmanNext')?.textContent;
                if (!letter || used.has(letter) || !document.querySelector('.ctHangmanMatches').textContent.includes(target)) {
                    throw Error(`Invalid suggestion ${letter} for ${answer} after ${[...used]}`);
                }
                used.add(letter);
                const positions = [...target].flatMap((c, i) => c === letter ? [i] : []);
                if (!positions.length) misses++;
                await guess(letter.toLowerCase(), positions, misses);
                requests++;
            }
            total += misses;
            worst = Math.max(worst, misses);
        }
        return { total, worst, requests, clones };
    }, words);
    assert.ok(result.worst <= 3);
    assert.ok(result.total <= 99);
    assert.equal(result.clones, result.requests);
});

test('finds keep quantities and safe names without the old catalog or price columns', async t => {
    const page = await setup(t, { hash: '#/page=ctitemsFound', storage: {
        ctHelperFound: JSON.stringify({ items: { 5: 1, 7: 3, 9: 2 }, names: { 7: '<b>Test</b>', 9: 'Pie' } }),
        ctHelperItemInfo: JSON.stringify({ items: { 5: { name: 'Old cached name', value: 500 } } })
    } });
    assert.equal(await page.evaluate(() => localStorage.getItem('ctHelperItemInfo')), null);
    assert.deepEqual(await page.locator('thead th').allTextContents(), ['Image', 'Item', 'Amount']);
    assert.deepEqual(await page.locator('tbody td:nth-child(2)').allTextContents(), ['<b>Test</b>', 'Pie', 'Item #5']);
    assert.equal(await page.locator('tbody b').count(), 0);
    assert.equal(await page.innerText('.hardyCTTable p'), 'Number of items: 6.');
    await page.click('th:nth-child(3)');
    assert.deepEqual(await page.locator('tbody td:nth-child(3)').allTextContents(), ['1', '2', '3']);
    await page.click('#hardyctHelperdelete');
    await page.click('#hardyCTNoDelete');
    assert.equal(await page.locator('tbody tr').count(), 3);
    await page.click('#hardyctHelperdelete');
    await page.click('#hardyCTConfirmDelete');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), { items: {} });
});

test('older finds remain visible by ID without a name', async t => {
    const page = await setup(t, { hash: '#/page=ctitemsFound', storage: { ctHelperFound: '{"items":{"17":2}}' } });
    assert.match(await page.innerText('.hardyCTTable'), /Item #17\s+2/);
});

test('finds use names supplied by Torn without cross-origin request privileges', async t => {
    assert.doesNotMatch(source, /GM_xmlhttpRequest|@connect|script\.google/);
    const page = await setup(t);
    await page.evaluate(() => send('move', { mapData: {
        trigger: { message: 'You find an item', item: { name: 'Pie', image: { url: '/images/items/7/large.png' } } },
        cellEvent: { prizes: [{ category: 'tornItems', type: 9, name: 'Mittens' }] }
    } }));
    await page.waitForFunction(() => localStorage.ctHelperFound);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), {
        items: { 7: 1, 9: 1 }, names: { 7: 'Pie', 9: 'Mittens' }
    });
});

test('damaged finds are preserved and unrelated map updates still render', async t => {
    const page = await setup(t, { storage: { ctHelperFound: '{"items":' } });
    await page.evaluate(async () => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="appCTContainer"></div>';
        await send('move', { mapData: {
            items: [{ image: { url: '/keys/bronze.png' }, position: { x: 1, y: 4 } }],
            cellEvent: { prizes: [{ category: 'tornItems', type: 17 }] }
        } });
    });
    await page.waitForFunction(() => document.querySelector('.hardyNearbyItems')?.textContent.includes('Bronze Key'));
    assert.equal(await page.evaluate(() => localStorage.ctHelperFound), '{"items":');
});

test('leaving Garland before the board loads cancels the pending solver', async t => {
    const page = await setup(t);
    await page.clock.install();
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML = '<div class="ct-wrap"></div>';
        return send('miniGameAction', {}, { body: JSON.stringify({ action: 'start', gameType: 'gameGarlandAssemble' }) });
    });
    await page.waitForSelector('.ctHelperGameBox');
    await page.evaluate(() => send('miniGameAction', { progress: { word: 'FLE' } }, {
        body: JSON.stringify({ action: 'start', gameType: 'gameWordFixer' })
    }));
    await page.waitForFunction(() => document.querySelector('.hardyGameBoxContent')?.textContent === 'ELF');
    await page.clock.fastForward(1500);
    assert.equal(await page.innerText('.hardyGameBoxContent'), 'ELF');
});

test('optional diagnostics expose only expected field types and selectors, alongside the helper', async t => {
    const page = await setup(t, { diagnose: true });
    await page.evaluate(async () => {
        await send('move&key=PRIVATE_QUERY', { mapData: {
            PRIVATE_KEY: { player: 'PRIVATE_NAME' },
            trigger: { message: 'PRIVATE_MESSAGE' },
            items: [{ image: { url: 'PRIVATE_URL' }, position: { x: 112233, y: 445566 } }]
        } }, { body: 'PRIVATE_BODY', headers: { authorization: 'PRIVATE_HEADER' } });
        await send('PRIVATE_ACTION', { message: 'PRIVATE_OTHER' });
    });
    await page.evaluate(() => showReport());
    const text = await page.inputValue('dialog textarea');
    assert.doesNotMatch(text, /PRIVATE|112233|445566/);
    assert.deepEqual(JSON.parse(text).observed.move.fields['response.mapData.items[].position.x'], ['number']);
    await page.click('dialog button');
    await page.waitForSelector('dialog', { state: 'detached' });
});

async function chestPage(t, options = {}) {
    const page = await setup(t, { diagnose: true, ...options });
    await page.evaluate(() => {
        document.querySelector('#christmastownroot').innerHTML =
            '<div class="appCTContainer"><div class="ct-wrap"><div class="status-area-container"></div></div></div>';
        window.chestAction = (action, data, combination) => send('miniGameAction', data, {
            method: 'POST', body: JSON.stringify({
                gameType: 'gameCombinationChest', action,
                ...(combination ? { result: { combination } } : {})
            })
        });
        window.startChest = (attempt = 0) => chestAction('start', { attempt, check: [] });
        window.guess = (combination, check, attempt) => chestAction('complete', { check, attempt }, combination);
        window.report = () => {
            showReport();
            const dialog = document.querySelector('dialog');
            const body = JSON.parse(dialog.querySelector('textarea').value);
            dialog.close();
            dialog.remove();
            return body.observed.miniGameAction;
        };
    });
    return page;
}

test('chest start consumes no attempt; yellow and green isolate one code and success records prizes', async t => {
    const page = await chestPage(t);
    await page.evaluate(() => startChest());
    assert.equal(await page.innerText('.ctChestCode'), '123');
    assert.match(await page.innerText('.ctChestSummary'), /4 attempts left · 729 possible/);
    assert.deepEqual(await page.evaluate(() => report().chest), { submissions: 0, validChecks: 0, finished: false });
    await page.evaluate(() => guess([1, 2, 3], [1, 1, 2], 1));
    await page.waitForSelector('.ctChestHistory [data-check="1"]');
    assert.equal(await page.innerText('.ctChestCode'), '213');
    assert.match(await page.innerText('.ctChestSummary'), /Only match/);
    assert.equal(await page.evaluate(() => report().chest.finished), false);
    await page.evaluate(() => chestAction('complete', {
        success: true, finished: true, attempt: 2, prizes: [{ category: 'tornItems', type: 56 }]
    }, [2, 1, 3]));
    await page.waitForFunction(() => document.querySelector('.ctChest')?.textContent.includes('Chest opened!'));
    assert.equal(await page.locator('.ctChestCode').count(), 0);
    assert.equal(await page.locator('.ctChestHistory [data-check="2"]').count(), 4);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), { items: { 56: 1 } });
    const report = await page.evaluate(() => window.report());
    assert.deepEqual(report.chest, { submissions: 2, validChecks: 1, finished: true });
    assert.doesNotMatch(JSON.stringify(report), /213|123|\[1,1,2\]/);
    assert.equal(await page.evaluate(() => report().calls), 3);
    await page.evaluate(() => send('move', { mapData: { items: [] } }));
    await page.waitForSelector('.ctChest', { state: 'detached' });
});

test('the fourth chest guess is a remaining candidate, terminal feedback stops suggestions', async t => {
    const page = await chestPage(t);
    await page.evaluate(() => startChest());
    await page.waitForSelector('.ctChest');
    await page.evaluate(() => guess('123', [0, 0, 0], 1));
    await page.waitForFunction(() => document.querySelector('.ctChestCode')?.textContent === '456');
    assert.match(await page.innerText('.ctChestSummary'), /216 possible/);
    await page.evaluate(() => guess([4, 5, 6], [0, 0, 0], 2));
    await page.waitForFunction(() => document.querySelector('.ctChestCode')?.textContent === '789');
    assert.match(await page.innerText('.ctChestSummary'), /27 possible/);
    await page.evaluate(() => guess([7, 8, 9], [1, 1, 1], 3));
    await page.waitForFunction(() => document.querySelector('.ctChestSummary').textContent.includes('Last guess'));
    assert.equal(await page.innerText('.ctChestCode'), '897');
    assert.equal(await page.evaluate(() => report().chest.finished), false);
    await page.evaluate(() => guess([8, 9, 7], [1, 1, 1], 4));
    await page.waitForSelector('.ctChestCode', { state: 'detached' });
    assert.match(await page.innerText('.ctChestSummary'), /No attempts left/);
    assert.deepEqual(await page.evaluate(() => report().chest), { submissions: 4, validChecks: 4, finished: true });
    await page.evaluate(() => startChest());
    assert.equal(await page.innerText('.ctChestCode'), '123');
    assert.equal(await page.locator('.ctChestHistory [data-check]').count(), 0);
});

test('combination helper accepts off-plan guesses, keeps repeated solutions and ignores duplicate replies', async t => {
    const page = await chestPage(t);
    await page.evaluate(() => startChest());
    await page.waitForSelector('.ctChest');
    await page.evaluate(() => guess([9, 5, 1], [2, 0, 0], 1));
    await page.waitForFunction(() => document.querySelector('.ctChestCode')?.textContent === '234');
    await page.evaluate(() => guess([9, 5, 1], [2, 0, 0], 1));
    await page.evaluate(() => guess([4, 9, 6], [0, 2, 0], 2));
    await page.waitForFunction(() => document.querySelectorAll('.ctChestHistory > span').length === 2);
    await page.evaluate(() => guess([2, 3, 9], [0, 0, 2], 3));
    await page.waitForFunction(() => document.querySelector('.ctChestCode')?.textContent === '999');
    assert.match(await page.innerText('.ctChestSummary'), /1 attempt left · 1 possible/);
});

test('recover a missed chest attempt locally without sending an extra request', async t => {
    const page = await chestPage(t);
    await page.evaluate(() => startChest(1));
    await page.fill('.ctChestRestore input', '123');
    const selects = page.locator('.ctChestRestore select');
    await selects.nth(0).selectOption({ label: 'Yellow' });
    await selects.nth(1).selectOption({ label: 'Green' });
    await selects.nth(2).selectOption({ label: 'Yellow' });
    await page.click('.ctChestRestore button');
    assert.equal(await page.innerText('.ctChestCode'), '321');
    assert.equal(await page.evaluate(() => report().calls), 1);
    assert.match(await page.innerText('.ctChestSummary'), /3 attempts left/);
});

test('a red extra copy does not remove a green digit or consume a second attempt', async t => {
    const page = await chestPage(t);
    await page.evaluate(() => startChest());
    await page.waitForSelector('.ctChest');
    await page.evaluate(() => guess([1, 1, 2], [2, 0, 0], 1));
    await page.waitForSelector('.ctChestHistory [data-check="2"]');
    assert.match(await page.innerText('.ctChestSummary'), /3 attempts left · 49 possible/);
    await page.evaluate(() => startChest(1));
    assert.equal(await page.locator('.ctChestHistory > span').count(), 1);
    assert.equal(await page.locator('.ctChestRestore').count(), 0);
});

test('disabling the chest helper leaves other minigames usable', async t => {
    const page = await chestPage(t, { prefs: JSON.stringify({ checkbox: { combination_helper: 'no' } }) });
    await page.evaluate(() => startChest());
    await page.evaluate(() => guess([1, 2, 3], [2, 1, 1], 1));
    assert.equal(await page.locator('.ctChest').count(), 0);
    await page.evaluate(() => send('miniGameAction', { progress: { word: 'FLE' } }, {
        body: JSON.stringify({ action: 'start', gameType: 'gameWordFixer' })
    }));
    assert.equal(await page.innerText('.hardyGameBoxContent'), 'ELF');
});
