// ==UserScript==
// @name         Christmas Town Diagnostics (temporary)
// @namespace    ct-helper.local
// @version      1.2
// @description  Show a local, value-free summary of Christmas Town requests and page elements.
// @match        https://www.torn.com/christmas_town.php*
// @run-at       document-start
// @grant        unsafeWindow
// @grant        GM_registerMenuCommand
// @noframes
// ==/UserScript==

(() => {
    'use strict';

    // Strict allowlists: no arbitrary keys (which can include player IDs), URLs,
    // headers, request bodies, text, or field values go into the report.
    const actions = new Set(['move', 'initMap', 'openChest', 'miniGameAction']);
    const fields = new Set(`status message mapData items image url position x y inventory
        category type modifierType modifier trigger item cellEvent prizes quantity amount
        progress word words finished positions mistakes tails ends imageName rotation connections
        check attempt success combination action gameType result`.split(/\s+/));
    const selectors = [
        '#christmastownroot', 'div[class^="appCTContainer"]', '.ct-wrap', '.hardyCTBox',
        '.items-layer .ct-item', '.items-layer .ct-item img', '.ct-user.npc', '.ct-user.npc svg[fill]',
        'div[class^="game"] div[class^="board"] input', 'div[class^="ctMiniGameWrapper"] div[class^="tileRow"]',
        '.ct-wrap .status-area-container', '.ctChest', '.ctChestHistory [data-check]'
    ];
    const observed = {};
    const peak = {};

    function actionOf(input) {
        const url = new URL(input?.url ?? input, document.baseURI);
        if (url.origin !== location.origin || url.pathname !== '/christmas_town.php') return;
        const action = url.searchParams.get('q');
        return actions.has(action) ? action : 'other';
    }

    function describe(value, summary, path = 'response', depth = 0) {
        const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
        const types = summary[path] ??= [];
        if (!types.includes(type)) types.push(type);
        if (depth >= 6) return;
        if (type === 'array') {
            for (const entry of value.slice(0, 5)) describe(entry, summary, `${path}[]`, depth + 1);
        } else if (type === 'object') {
            for (const key of Object.keys(value)) {
                if (fields.has(key)) describe(value[key], summary, `${path}.${key}`, depth + 1);
            }
        }
    }

    function countElements() {
        for (const selector of selectors) {
            peak[selector] = Math.max(peak[selector] || 0, document.querySelectorAll(selector).length);
        }
    }

    function observeChest(entry, body, data) {
        if (body?.gameType !== 'gameCombinationChest') return;
        describe(body, entry.fields, 'request');
        if (!entry.chest || body.action === 'start') {
            entry.chest = { submissions: 0, validChecks: 0, finished: false };
        }
        // The start response has a truthy, empty check array. Only actual
        // submissions count toward completion. Never retain the guess or colors.
        if (body.action === 'start' || !body.result?.combination) return;
        const chest = entry.chest;
        chest.submissions++;
        const valid = Array.isArray(data.check) && data.check.length === 3 &&
            data.check.every(value => /^[012]$/.test(String(value)));
        if (valid) chest.validChecks++;
        chest.finished = data.success === true || data.finished === true ||
            (valid && (data.check.every(value => Number(value) === 2) || data.attempt === 4 ||
                (data.attempt == null && chest.validChecks === 4)));
    }

    const original = unsafeWindow.fetch;
    function observe(input, init) {
        const result = original.apply(unsafeWindow, arguments);
        try {
            const action = actionOf(input);
            if (!actions.has(action)) return result;
            const entry = observed[action] ??= { calls: 0, inputs: [], fields: {}, unreadable: 0 };
            entry.calls++;
            const kind = typeof input === 'string' ? 'string' : input?.url ? 'Request' : 'URL';
            const form = `${kind}, init.body: ${typeof init?.body}`;
            if (!entry.inputs.includes(form)) entry.inputs.push(form);
            result.then(response => response.clone().json())
                .then(data => {
                    describe(data, entry.fields);
                    if (action === 'miniGameAction' && typeof init?.body === 'string') {
                        observeChest(entry, JSON.parse(init.body), data);
                    }
                })
                .catch(() => { entry.unreadable++; });
            setTimeout(countElements, 750);
        } catch {
            // A diagnostic failure must never change what the game receives.
        }
        return result;
    }
    unsafeWindow.fetch = typeof exportFunction === 'function' ? exportFunction(observe, unsafeWindow) : observe;

    function getReport() {
        const resources = {};
        for (const resource of performance.getEntriesByType('resource')) {
            if (!['fetch', 'xmlhttprequest'].includes(resource.initiatorType)) continue;
            const action = actionOf(resource.name);
            if (!action) continue;
            const key = `${resource.initiatorType}: ${action}`;
            resources[key] = (resources[key] || 0) + 1;
        }
        countElements();
        return { resources, observed, peak };
    }

    GM_registerMenuCommand('Show Christmas Town report', () => {
        const dialog = document.createElement('dialog');
        const text = document.createElement('textarea');
        text.readOnly = true;
        text.style.cssText = 'display:block;width:70vw;height:55vh;font:14px monospace;color:black;background:white';
        text.value = JSON.stringify(getReport(), null, 2);
        const close = document.createElement('button');
        close.textContent = 'Close';
        close.onclick = () => dialog.close();
        dialog.append('Christmas Town report — review and copy with Ctrl+C or Cmd+C.', text, close);
        dialog.addEventListener('close', () => dialog.remove());
        document.body.append(dialog);
        dialog.showModal();
        text.select();
    });
})();
