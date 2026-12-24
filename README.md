# Christmas Town Helper

[Install or update in Tampermonkey](https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js)

Open Christmas Town in Torn. The yellow arrow points to the nearest item, key, or chest. Click a row to pin that target. Click it again to follow the nearest find. The arrow shows a straight-line direction and doesn't account for obstacles.

If you're using the local 3.1.0 build, install this version once to enable updates from this repository. Keep only one copy of the helper enabled.

## Trail map

Select **Trail map** beside the bonuses. It opens beside the game when there's room, or inside the helper panel on smaller screens. It keeps recording while closed.

North is up. White shows your position, blue shows visited tiles, and gold marks past events. The list gives the latest recorded event type and coordinates for each marked tile. An event may have ended or moved.

Select **Follow me** for a close-up centered on your character. Small dots around each tile show the directions Torn last reported as open (mint) or blocked (red). Dots are hidden when the overview gets too crowded. Clear **Follow me** to see the full trail again.

The helper uses recent steps and events Torn sends during play. It skips routine walking messages and makes no extra game requests. Unexplored tiles and hidden triggers remain unknown. Each map's trail stays in this tab's session storage across reloads when available.

## Combination chests

Open a combination chest and enter your guesses in Torn. The helper starts with `123`, then uses the colors from your actual guesses to narrow down the 729 possible codes. Digits can repeat. Red means absent, yellow means the digit belongs in another slot, and green means the position is correct.

**Test digits** suggests a guess for information. It may move a green digit to check other possibilities. **Only match** means just one code fits all the clues. If several codes still fit on the fourth attempt, **Last guess** suggests one of them. Four guesses cannot guarantee a win.

If the helper missed an attempt, enter its digits and colors in **Restore** to include it in the calculation. The helper never submits a guess. You can disable it separately from chest highlighting under **Games Helper**.

Original script by Hardy [2131687]. Changes made by Gyorn.

## Development

The browser tests require Node.js 20+, Chrome, and `playwright-core`. Install the development dependency with `npm install --no-save --no-package-lock playwright-core@1.66.1`, then run `node --test ct-helper.test.cjs`. Tests use simulated Torn responses.

`ct-diagnostics.user.js` is an optional diagnostic script. Its Tampermonkey menu command displays a local report of request types, response field types, and page element counts.
