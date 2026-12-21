# Christmas Town Helper

[Install or update in Tampermonkey](https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js)

Open Christmas Town in Torn. The yellow arrow points to the nearest item, key, or chest. Click a row to pin that target. Click it again to follow the nearest find. The arrow shows a straight-line direction and doesn't account for obstacles.

If you're using the local 3.1.0 build, install this version once to enable updates from this repository. Keep only one copy of the helper enabled.

## Combination chests

Open a combination chest and enter your guesses in Torn. The helper starts with `123`, then uses the colors from your actual guesses to narrow down the 729 possible codes. Digits can repeat. Red means absent, yellow means the digit belongs in another slot, and green means the position is correct.

**Test digits** suggests a guess for information. It may move a green digit to check other possibilities. **Only match** means just one code fits all the clues. If several codes still fit on the fourth attempt, **Last guess** suggests one of them. Four guesses cannot guarantee a win.

If the helper missed an attempt, enter its digits and colors in **Restore** to include it in the calculation. The helper never submits a guess. You can disable it separately from chest highlighting under **Games Helper**.

Original script by Hardy [2131687]. Changes made by Gyorn.

## Development

The browser tests require Node.js 20+, Chrome, and `playwright-core`. Run `node --test ct-helper.test.cjs` with `playwright-core` installed. Tests use simulated Torn responses.

`ct-diagnostics.user.js` is an optional diagnostic script. Its Tampermonkey menu command displays a local report of request types, response field types, and page element counts.
