# Christmas Town Helper

[Install or update in Tampermonkey](https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js)

Open Christmas Town in Torn. The yellow arrow points to the nearest item, key, or chest. Click a row to pin that target. Click it again to follow the nearest find. The arrow shows a straight-line direction and doesn't account for obstacles.

If you're using the local 3.1.0 build, install this version once to enable updates from this repository. Keep only one copy of the helper enabled.

## Trail map

Select **Trail map** beside the bonuses. It opens beside the game when there's room, or inside the helper panel on smaller screens. It keeps recording while closed.

The minimap stitches together the scenery from each 11 × 11 view as Torn loads it. You can see the surrounding terrain immediately. Players, NPCs and temporary loot stay off the background.

North is up. White shows your position, blue shows visited tiles, and gold marks past events. The list gives the latest recorded event and coordinates for each marked tile. Generic `default` events only appear when Torn supplies a useful title or description. Gift and chest finds still count in the Items Table, but leave no event markers.

The minimap starts in **Follow me** mode. Small dots around each tile show the directions Torn last reported as open (mint) or blocked (red). Dots are hidden when the overview gets too crowded.

- Drag to pan, or focus the map and use the arrow keys. Panning pauses following.
- Scroll over the map to zoom around the pointer. Use **−** and **+** to zoom while following.
- **Local area** fits the connected steps near you. The minimap switches to this view after a teleport so distant areas don't shrink your current view.
- **Fit map** shows everything explored. **Reset view** (or **Home** on the focused map) restores the original zoom and resumes following.
- **Export PNG** saves the full explored map at up to 4,096 pixels per side, independent of the current view. Clear **Include markers** for scenery alone. The export setting leaves the live display unchanged.

Each teleport gets a matching color and number at both ends. Select a row in **Teleports** to trace the route on the full map. The arrow shows the observed direction; **↔** means you've traveled both ways. The helper compares the tile you tried to enter with your landing position. If entrance data is unavailable, it uses the last known position before a jump of more than one tile.

Only steps and events Torn reports count toward the trail. Seeing a tile doesn't mark it visited or reveal hidden triggers. The helper skips routine walking messages and makes no extra game requests.

Returning to a map restores its scenery, steps, events and teleport links separately from other maps. The helper keeps up to 32 MiB of scenery per map and saves a snapshot in this tab's session storage when space permits. If storage is unavailable, maps stay in memory until reload.

## Quest tiles

Open **Trail map** to see the pink quest markers. The helper saves locations separately for each map in this browser's local storage. It recognizes collection messages such as “2 / 5 components” and marks the tile checked. **Last report from Torn** shows the last count seen, which can go stale after a reset. The checklist counts your local notes only.

- **Explore** points the yellow arrow along a shortest known open path to an unvisited tile. It updates as you walk. Unvisited tiles may contain nothing. The helper doesn't move your character.
- Select a saved location to get directions. **Partial route** follows known paths toward the closest open exit to unexplored tiles near your goal. **Straight line** shows a bearing when no closer route is known. Select the same location again to stop. Selecting nearby loot also stops quest directions.
- **Save here** records your current tile with an optional label. Use the checkboxes to correct the list, **×** to forget a location, or **Clear checks** to start another run with the same locations. None of these actions change Torn's progress.
- **Story trigger** marks a tile where Torn reported a story change without a clear pickup message.

### Rickmas Torn blue pins

Select **Blue pins** to filter the checklist and **Fit map** to see all known locations. Blue circles mark the pins themselves. The checklist and directions use the tile one square south of each pin, where a component interaction may occur. Pin counts include clues and do not measure quest progress.

The helper starts with three observed pins at `(193, -459)`, `(212, -441)` and `(213, -420)`. It scans all scenery objects Torn sends on load and during movement, including offscreen objects, and saves additional pins for future runs. Torn sends only part of the map at a time, so an unexplored area may contain more pins. No extra requests are made.

## Word Fixer

Grab the **gold letter** under the **DRAG** arrow and drop it in the **cyan slot**. The arrow disappears when you start dragging, and the cyan slot stays in place as the letters slide. The helper shows the answer, the two positions counted from the left, and the minimum number of drags remaining for this word. It recalculates after each drop, including moves you choose yourself. When several moves are equally good, it favors shorter mouse travel from your last drop.

Press **F** to focus the suggested letter while the board is active. Torn's keyboard instructions list **Space** to pick up or drop, **arrow keys** to move, and **Esc** to cancel. The helper never moves a letter or sends an answer. It matches the scrambled letters against the built-in word list and waits for a matching board before highlighting tiles.

## Hangman

The suggested letter appears beside **Try** and in gold on Torn's alphabet. Guessed letters and letters absent from every remaining match disappear. The other keys stay in place. Select **Show all untried** to reveal every unused letter. This happens automatically if the word list runs out of matches.

The helper uses the word lengths, exact letter positions and misses reported by Torn. It compares the five most promising letters and looks ahead at how each possible result would narrow the list, taking your remaining lives into account. The helper never submits guesses.

The count beside the suggestion shows how many matching entries contain that letter. **Only match** means one entry in the helper's built-in list fits. Torn may use other words. If none match, the helper shows the revealed pattern and suggests common letters you haven't tried.

## Combination chests

Open a combination chest and enter your guesses in Torn. The helper starts with `123`, then uses the colors from your actual guesses to narrow down the 729 possible codes. Digits can repeat. Red means absent, yellow means the digit belongs in another slot, and green means the position is correct.

**Test digits** suggests a guess for information. It may move a green digit to check other possibilities. **Only match** means just one code fits all the clues. If several codes still fit on the fourth attempt, **Last guess** suggests one of them. Four guesses cannot guarantee a win.

If the helper missed an attempt, enter its digits and colors in **Restore** to include it in the calculation. The helper never submits a guess. You can disable it separately from chest highlighting under **Games Helper**.

Original script by Hardy [2131687]. Changes made by Gyorn.

## Development

The browser tests require Node.js 20+, Chrome, and `playwright-core`. Install the development dependency with `npm install --no-save --no-package-lock playwright-core@1.66.1`, then run `node --test ct-helper.test.cjs`. Tests use simulated Torn responses.

`ct-diagnostics.user.js` is an optional diagnostic script. Its Tampermonkey menu command displays a local report of request types, response field types, and page element counts.
