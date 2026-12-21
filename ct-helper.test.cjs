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
    window.GM_xmlhttpRequest = options => { window.sheet = options; };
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
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => {
        if (msg.type() === 'warning' && msg.text().includes('could not process')) errors.push(msg.text());
    });
    t.after(async () => {
        await page.close();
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
    assert.match(await page.innerText('.hardyNearbyChests'), /Gold Chest/);
    await page.locator('.ct-item').evaluate(el => { el.innerHTML = '<img src="/chests/2.gif">'; });
    await page.waitForSelector('[data-ct-highlight=silver_chest]', { state: 'attached' });
    await page.locator('.ct-item img').evaluate(img => { img.src = '/keys/gold.png'; });
    await page.waitForSelector('[data-ct-highlight=chest_keys]', { state: 'attached' });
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

test('partial prices: safe text, numeric sorting and average exclude unknowns', async t => {
    const page = await setup(t, { hash: '#/page=ctitemsFound', storage: {
        ctHelperFound: JSON.stringify({ items: { 5: 1, 7: 3, 9: 2 } }),
        ctHelperItemInfo: JSON.stringify({ items: {
            7: { name: '<b>Test</b>', value: 500 }, 9: { name: 'Pie', value: 50 }
        } })
    } });
    assert.deepEqual(await page.locator('tbody td:nth-child(2)').allTextContents(), ['<b>Test</b>', 'Pie', 'Item #5']);
    assert.equal(await page.locator('tbody b').count(), 0);
    assert.match(await page.innerText('.hardyCTTable p'), /6.*\$1,600.*\$320.*1/);
    await page.click('th:nth-child(3)');
    assert.deepEqual(await page.locator('tbody td:nth-child(3)').allTextContents(), ['1', '2', '3']);
    await page.click('#hardyctHelperdelete');
    await page.click('#hardyCTNoDelete');
    assert.equal(await page.locator('tbody tr').count(), 3);
    await page.click('#hardyctHelperdelete');
    await page.click('#hardyCTConfirmDelete');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.ctHelperFound)), { items: {} });
});

test('finds remain visible without a price cache', async t => {
    const page = await setup(t, { hash: '#/page=ctitemsFound', storage: { ctHelperFound: '{"items":{"17":2}}' } });
    assert.match(await page.innerText('.hardyCTTable'), /Item #17.*Unknown/);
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
