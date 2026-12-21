# Christmas Town Helper

[Install or update in Tampermonkey](https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js)

Open Christmas Town in Torn. The yellow arrow points to the nearest item, key, or chest. Click a row to pin that target. Click it again to follow the nearest find. The arrow shows a straight-line direction and doesn't account for obstacles.

If you're using the local 3.1.0 build, install this version once to enable updates from this repository. Keep only one copy of the helper enabled.

Original script by Hardy [2131687]. Changes made by Gyorn.

## Development

The browser tests require Node.js 20+, Chrome, and `playwright-core`. Run `node --test ct-helper.test.cjs` with `playwright-core` installed. Tests use simulated Torn responses.

`ct-diagnostics.user.js` is an optional diagnostic script. Its Tampermonkey menu command displays a local report of request types, response field types, and page element counts.
