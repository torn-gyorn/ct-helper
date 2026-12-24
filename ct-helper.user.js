// ==UserScript==
// @name         Christmas Town Helper
// @namespace    hardy.ct.helper
// @version      3.10.2
// @description  Live directions to Christmas Town finds, combination chest suggestions, prize tracking and minigame helpers.
// @author       Hardy [2131687] — Changes made by Gyorn
// @match        https://www.torn.com/christmas_town.php*
// @noframes
// @run-at       document-start
// @grant        GM_addStyle
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @updateURL    https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/torn-gyorn/ct-helper/main/ct-helper.user.js
// ==/UserScript==
(function () {
    'use strict';

    const metadata = { "cache": { "spawn_rate": 0, "speed_rate": 0 } };
    let nearby = [];
    let playerPosition;
    let pinnedTarget;
    let guideTarget;
    let mapGuide;
    let latestMap = 0;
    let latestInventory = 0;
    const trail = new Map();
    let questSpots = new Map();
    let questReport = "";
    let latestQuestReport = 0;
    const rickmasId = "61e05a61dfbf5c4f5d177792";
    // Actual pin positions observed in Rickmas scenery. The likely interaction
    // tiles are one square south. Neither implies the player has been there.
    const knownPins = [{ x: 193, y: -459 }, { x: 212, y: -441 }, { x: 213, y: -420 }];
    const seenPins = new Set();
    let pinsOnly = false;
    let questTarget, questRoute, questSaveFailed = false;
    let teleports = [];
    const maps = new Map();
    let terrain = new Map();
    let terrainBounds, terrainPending;
    let trailView = { mode: "follow" };
    let trailMapId;
    let trailStart = 0;
    let saved;
    let cdForTypingGame;
    let garlandStart;
    let garlandEvents;
    let chirp;
    const options = { checkbox: {
        items: { name: "Highlight Items", def: "yes", color: "#e4e461" },
        gold_chest: { name: "Highlight Golden Chests", def: "yes", color: "#e4e461" },
        silver_chest: { name: "Highlight Silver Chests", def: "yes", color: "#e4e461" },
        bronze_chest: { name: "Highlight Bronze Chests", def: "yes", color: "#e4e461" },
        combo_chest: { name: "Highlight Combination Chests", def: "yes", color: "#e4e461" },
        chest_keys: { name: "Highlight Keys", def: "yes", color: "#e4e461" },
        highlight_santa: { name: "Highlight Santa", def: "yes", color: "#ff6200" },
        highlight_npc: { name: "Highlight Other NPCs", def: "yes", color: "#ff6200" },
        wreath: { name: "Christmas Wreath Helper", def: "yes" },
        snowball_shooter: { name: "Snowball Shooter Helper", def: "yes" },
        santa_clawz: { name: "Santa Clawz Helper", def: "yes" },
        word_fixer: { name: "Word Fixer Helper", def: "yes" },
        hangman: { name: "Hangman Helper", def: "yes" },
        typoGame: { name: "Typocalypse Helper", def: "yes" },
        garland: { name: "Garland Assemble Helper", def: "yes" },
        combination_helper: { name: "Combination Chest Helper", def: "yes" },
        chirp_alert_ct: { name: "Chirp Alert", def: "no" }
    } };

    const wordList = ["holly and ivy", "elf", "eve", "fir", "ham", "icy", "ivy", "joy", "pie", "toy", "gift", "gold", "list", "love", "nice", "sled", "star", "wish", "wrap", "xmas", "yule", "angel", "bells", "cider", "elves", "goose", "holly", "jesus", "merry", "myrrh", "party", "skate", "visit", "candle", "creche", "cookie", "eggnog", "family", "frosty", "icicle", "joyful", "manger", "season", "spirit", "tinsel", "turkey", "unwrap", "wonder", "winter", "wreath", "charity", "chimney", "festive", "holiday", "krampus", "mittens", "naughty", "package", "pageant", "rejoice", "rudolph", "scrooge", "snowman", "sweater", "tidings", "firewood", "nativity", "reindeer", "shopping", "snowball", "stocking", "toboggan", "trimming", "vacation", "wise men", "workshop", "yuletide", "chestnuts", "christmas", "fruitcake", "greetings", "mince pie", "mistletoe", "ornaments", "snowflake", "tradition", "candy cane", "decoration", "ice skates", "jack frost", "north pole", "nutcracker", "saint nick", "yule log", "card", "jolly", "hope", "scarf", "candy", "sleigh", "parade", "snowy", "wassail", "blizzard", "noel", "partridge", "give", "carols", "tree", "fireplace", "socks", "lights", "kings", "goodwill", "sugarplum", "bonus", "coal", "snow", "happy", "presents", "pinecone"];

    // Three slots, each 1–9. The same digit can occur in more than one slot.
    const chestCodes = Array.from({ length: 729 }, (_, index) =>
        [81, 9, 1].map(place => 1 + Math.floor(index / place) % 9).join(""));

    function chestFeedback(code, guess) {
        // Encode the three colors in base 3: absent = 0, misplaced = 1, exact = 2.
        let result = 0;
        for (let i = 0; i < 3; i++) {
            result = result * 3 + (code[i] === guess[i] ? 2 : code.includes(guess[i]) ? 1 : 0);
        }
        return result;
    }

    function filterChestCodes(candidates, guess, check) {
        const result = check[0] * 9 + check[1] * 3 + check[2];
        // If a repeated guess has both a hit and a red for the same digit,
        // the red accounts for an extra copy, not the absence of that digit.
        const extra = [...guess].some((digit, i) => !check[i] &&
            check.some((color, j) => color && guess[j] === digit));
        if (!extra) return candidates.filter(code => chestFeedback(code, guess) === result);
        return candidates.filter(code => {
            const remaining = [...code];
            for (let i = 0; i < 3; i++) {
                if ((guess[i] === code[i]) !== (check[i] === 2)) return false;
                if (check[i] === 2) remaining[i] = null;
            }
            for (let i = 0; i < 3; i++) {
                if (check[i] !== 1) continue;
                const index = remaining.indexOf(guess[i]);
                if (index < 0) return false;
                remaining[index] = null;
            }
            return check.every((color, i) => color !== 0 || !remaining.includes(guess[i]));
        });
    }

    function suggestChestCode(candidates, left, history) {
        if (left <= 0 || !candidates.length) return null;
        if (left === 1 || candidates.length <= 2) return candidates[0];
        // Test fresh digits early, even when we know one position. This leaves
        // the third attempt to distinguish the remaining arrangements.
        if (left >= 3) {
            const used = history.map(row => row.guess).join("");
            return [..."123456789"].filter(digit => !used.includes(digit)).slice(0, 3).join("");
        }
        const possible = new Set(candidates);
        const buckets = new Uint16Array(27);
        let best = null, mostGroups = 0, bestSpread = Infinity;
        for (const guess of chestCodes) {
            // A test with three distinct digits avoids ambiguity about duplicate colors.
            if (!possible.has(guess) && new Set(guess).size < 3) continue;
            buckets.fill(0);
            let groups = 0, squares = 0;
            for (const code of candidates) {
                const size = buckets[chestFeedback(code, guess)]++;
                if (!size) groups++;
                squares += 2 * size + 1;
            }
            // With two attempts, each distinct feedback group lets us solve
            // one code on the last try. Prefer an even split on ties.
            if (groups > mostGroups || (groups === mostGroups && (squares < bestSpread ||
                (squares === bestSpread && possible.has(guess) && !possible.has(best))))) {
                best = guess;
                mostGroups = groups;
                bestSpread = squares;
            }
        }
        return best;
    }

    let chest;
    const chestColors = ["Absent", "Wrong position", "Correct position"];
    function handleChest(body, data) {
        if (saved.checkbox.combination_helper !== "yes") return;
        const starting = body.action === "start";
        const raw = body.result?.combination;
        if (!starting && raw == null) {
            if (chest && (body.action === "leave" || data.finished)) gameHelper.stop();
            return;
        }
        const attempt = Number.isInteger(data.attempt) && data.attempt >= 0 && data.attempt <= 4
            ? data.attempt : null;
        if (starting && chest && !chest.done && attempt === chest.used && attempt > 0) {
            renderChest();
            return;
        }
        if (starting || !chest) {
            gameHelper.stop();
            mapGuide?.remove();
            guideTarget = null;
            gameHelper.state = "Combination Chest";
            const used = starting ? attempt ?? 0 : 0;
            chest = { used, history: [], candidates: chestCodes, done: used === 4 };
        }
        // Opening the chest also returns check: []; it isn't an attempt.
        if (!starting && !chest.done) {
            const guess = Array.isArray(raw) ? raw.join("") : String(raw);
            const check = data.success === true ? [2, 2, 2] : data.check;
            const valid = /^[1-9]{3}$/.test(guess) && Array.isArray(check) && check.length === 3 &&
                check.every(value => /^[012]$/.test(String(value)));
            if (attempt !== null && attempt <= chest.used && !data.success) return;
            if (valid) {
                chest.used = attempt > chest.used ? attempt : chest.used + 1;
                const row = { guess, check: check.map(Number), attempt: chest.used };
                chest.history.push(row);
                chest.candidates = filterChestCodes(chest.candidates, guess, row.check);
                chest.opened = row.check.every(color => color === 2);
            } else if (attempt !== null) {
                chest.used = attempt;
            }
            chest.done = chest.opened || chest.used >= 4 || data.finished === true;
        }
        renderChest();
    }

    function restoreChestAttempt() {
        const number = [1, 2, 3, 4].find(n => !chest.history.some(row => row.attempt === n));
        const controls = createElement("div", { class: "ctChestRestore" });
        const input = createElement("input", {
            "aria-label": `Guess ${number}`, placeholder: `#${number}`, maxlength: "3", inputmode: "numeric"
        });
        controls.append(input);
        const colors = [1, 2, 3].map(position => {
            const select = createElement("select", { "aria-label": `Color of digit ${position}` });
            for (const label of ["Red", "Yellow", "Green"]) {
                const option = document.createElement("option");
                option.textContent = label;
                select.append(option);
            }
            controls.append(select);
            return select;
        });
        const add = createElement("button", { type: "button" });
        add.textContent = `Restore #${number}`;
        const error = createElement("span", { class: "ctHelperError" });
        controls.append(add, error);
        controls.addEventListener("keydown", event => event.stopPropagation());
        add.addEventListener("click", () => {
            const guess = input.value.trim();
            if (!/^[1-9]{3}$/.test(guess)) {
                error.textContent = "Enter three digits from 1 to 9.";
                return;
            }
            const check = colors.map(select => select.selectedIndex);
            const matches = filterChestCodes(chest.candidates, guess, check);
            if (!matches.length || check.every(color => color === 2)) {
                error.textContent = "Check the digits and colors.";
                return;
            }
            chest.history.push({ guess, check, attempt: number });
            chest.history.sort((a, b) => a.attempt - b.attempt);
            chest.candidates = matches;
            renderChest();
        });
        return controls;
    }

    function renderChest() {
        if (!chest || !document.querySelector(".ct-wrap")) return;
        if (!document.querySelector(".ctHelperGameBox")) gameHelper.start();
        const container = document.querySelector(".ctHelperGameBox .hardyGameBoxContent");
        const { candidates, history, used, opened, done } = chest;
        const left = 4 - used;
        const missing = used > history.length;
        const suggestion = done || missing ? null : suggestChestCode(candidates, left, history);
        const panel = createElement("div", { class: "ctChest", role: "status" });
        const summary = createElement("div", { class: "ctChestSummary" });
        const title = document.createElement("strong");
        const note = document.createElement("span");
        if (opened) {
            title.textContent = "Chest opened!";
        } else if (done || !left) {
            title.textContent = "No attempts left";
        } else if (missing) {
            title.textContent = "Missing feedback";
            note.textContent = "Enter the earlier guess and colors here. This won't use an attempt.";
        } else if (!suggestion) {
            title.textContent = "No matching codes";
            note.textContent = "The feedback conflicts with an earlier attempt.";
        } else {
            const probe = !candidates.includes(suggestion);
            title.textContent = candidates.length === 1 ? "Only match" : left === 1 ? "Last guess" : probe ? "Test digits" : "Try";
            const digits = createElement("b", { class: "ctChestCode" });
            digits.textContent = suggestion;
            title.append(digits);
            if (probe) note.textContent = "Tests new positions or digits to narrow the next guess.";
            else if (candidates.length > 1 && candidates.length <= 8) note.textContent = `Possible: ${candidates.join(", ")}`;
        }
        const stats = document.createElement("span");
        stats.textContent = opened ? `Opened on attempt ${used} of 4` : `${left} ${left === 1 ? "attempt" : "attempts"} left`;
        if (!done && !missing) stats.textContent += ` · ${candidates.length} possible`;
        summary.append(title, stats, note);
        panel.append(summary);
        const rows = createElement("div", { class: "ctChestHistory" });
        for (const { guess, check, attempt } of history) {
            const row = document.createElement("span");
            row.append(`#${attempt}`);
            check.forEach((color, index) => {
                const label = `${guess[index]}: ${chestColors[color]}`;
                const chip = createElement("span", { "data-check": color, title: label, "aria-label": label });
                chip.textContent = guess[index];
                row.append(chip);
            });
            rows.append(row);
        }
        panel.append(rows);
        if (missing && !done && left > 0) panel.append(restoreChestAttempt());
        container.replaceChildren(panel);
    }

    let hangman;

    function startHangman(lengths) {
        if (!lengths.length || !lengths.every(n => Number.isInteger(n) && n > 0 && n <= 64)) return;
        const pattern = lengths.map(n => "_".repeat(n)).join(" ");
        hangman = {
            pattern: [...pattern], used: new Set(), mistakes: 0, showAll: false,
            list: wordList.filter(word => word.replace(/[a-z]/g, "_") === pattern).map(word => word.toUpperCase())
        };
        gameHelper.state = "Hangman";
        gameHelper.start();
        renderHangman();
    }

    // Torn reports every occurrence, indexing spaces in phrases as well.
    function letterPositions(word, letter) {
        const positions = [];
        for (let i = 0; i < word.length; i++) if (word[i] === letter) positions.push(i);
        return positions.join(",");
    }

    function updateHangman(body, data) {
        if (data.board || data.mistakes >= 6 || data.message?.startsWith("Congratulations") || body?.action === "leave") {
            gameHelper.stop();
            return;
        }
        const raw = body?.result?.character;
        if (typeof raw !== "string" || !/^[a-z]$/i.test(raw) || !Array.isArray(data.positions)) return;
        const letter = raw.toUpperCase();
        const { used, pattern } = hangman;
        const positions = [...new Set(data.positions)].sort((a, b) => a - b);
        if (used.has(letter) || positions.some(i => !Number.isInteger(i) || pattern[i] !== "_")) return;
        used.add(letter);
        for (const i of positions) pattern[i] = letter;
        hangman.mistakes = Number.isInteger(data.mistakes) ? Math.max(hangman.mistakes, data.mistakes)
            : hangman.mistakes + Number(!positions.length);
        if (!pattern.includes("_") || hangman.mistakes >= 6) return gameHelper.stop();
        const feedback = positions.join(",");
        hangman.list = hangman.list.filter(word => letterPositions(word, letter) === feedback);
        renderHangman();
    }

    function hangmanChoices(words, used) {
        const choices = [];
        for (const letter of new Set(words.join(""))) {
            if (letter === " " || used?.has(letter)) continue;
            const groups = new Map();
            for (const word of words) {
                const key = letterPositions(word, letter);
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key).push(word);
            }
            // In simulated turns, already revealed letters and other identical
            // hits cannot distinguish words or cost a mistake.
            if (!used && groups.size === 1) continue;
            const misses = groups.get("")?.length ?? 0;
            let spread = 0;
            for (const group of groups.values()) spread += group.length ** 2;
            choices.push({ letter, groups, misses, spread });
        }
        // For equal hit rates, prefer smaller expected groups after the reveal.
        return choices.sort((a, b) => a.misses - b.misses || a.spread - b.spread);
    }

    // Search the five most promising letters per turn. First minimize losses
    // with the remaining lives, then worst-case misses, then total misses.
    function bestHangmanChoice(choices, left, memo) {
        let best;
        for (const choice of choices.slice(0, 5)) {
            let lost = 0, worst = 0, total = choice.misses;
            for (const [pattern, group] of choice.groups) {
                const miss = pattern === "" ? 1 : 0;
                const remaining = left - miss;
                if (!remaining) lost += group.length;
                let branch = miss;
                if (remaining && group.length > 1 && choice.groups.size > 1) {
                    const key = remaining + ":" + group.join(",");
                    if (!memo.has(key)) memo.set(key, bestHangmanChoice(hangmanChoices(group), remaining, memo));
                    const next = memo.get(key);
                    lost += next.lost;
                    total += next.total;
                    branch += next.worst;
                }
                worst = Math.max(worst, branch);
            }
            if (!best || lost < best.lost || (lost === best.lost &&
                (worst < best.worst || (worst === best.worst && total < best.total)))) {
                best = { choice, lost, worst, total };
            }
            if (!choice.misses) break; // Free information or a known letter.
        }
        return best;
    }

    function updateHangmanBoard() {
        // Keep Torn's alphabet in place so the click targets never shift.
        const keys = document.querySelectorAll('.ct-wrap ul[class^="alphabet"] > li');
        const { used, possible, showAll, next } = hangman;
        for (const key of keys) {
            const letter = key.textContent.trim().toUpperCase();
            if (!/^[A-Z]$/.test(letter)) continue;
            const guessed = used.has(letter) || key.matches('[class*="wrong-letter"], [class*="correct-letter"]');
            const hide = guessed || (!showAll && possible.size && !possible.has(letter));
            if (hide) key.dataset.ctHangman = "hidden";
            else if (letter === next) key.dataset.ctHangman = "next";
            else delete key.dataset.ctHangman;
        }
    }

    function renderHangman() {
        if (!document.querySelector(".ct-wrap")) return;
        if (!document.querySelector(".ctHelperGameBox")) gameHelper.start();
        const content = document.querySelector(".ctHelperGameBox .hardyGameBoxContent");
        const { list, used, mistakes, pattern } = hangman;
        const left = 6 - mistakes;
        const choices = hangmanChoices(list, used);
        const best = bestHangmanChoice(choices, left, new Map())?.choice;
        const panel = createElement("div", { class: "ctHangman", "aria-live": "polite" });
        const next = createElement("strong", { class: "ctHangmanNext" });
        const other = document.createElement("span");
        if (best) {
            next.textContent = best.letter;
            const hits = list.length - best.misses;
            other.textContent = list.length === 1 ? "In the only match" : `In ${hits}/${list.length} matches`;
            const alternatives = choices.filter(c => c !== best).slice(0, 4);
            if (alternatives.length) other.textContent += " · Also: " + alternatives.map(c => c.letter).join(" ");
        } else {
            const common = [..."ETAOINSHRDLUCMFPGWYBVKXJQZ"].filter(c => !used.has(c));
            next.textContent = common.shift() ?? "–";
            other.textContent = "Common letters only: " + common.slice(0, 4).join(" ");
        }
        const summary = createElement("div", { class: "ctHangmanSummary" });
        const label = document.createElement("b");
        label.textContent = "Try ";
        label.append(next);
        const lives = createElement("span", { class: left === 1 ? "ctHelperError" : "" });
        lives.textContent = `${left} ${left === 1 ? "life" : "lives"} left`;
        summary.append(label, other, lives);
        hangman.next = next.textContent;
        hangman.possible = new Set(choices.map(choice => choice.letter));
        if (choices.length && choices.length + used.size < 26) {
            const toggle = document.createElement("label");
            const checkbox = createElement("input", { type: "checkbox" });
            checkbox.checked = hangman.showAll;
            checkbox.onchange = () => {
                hangman.showAll = checkbox.checked;
                updateHangmanBoard();
            };
            toggle.append(checkbox, " Show all untried");
            summary.append(toggle);
        }
        const matches = createElement("div", { class: "ctHangmanMatches" });
        matches.textContent = list.length ? `${list.length === 1 ? "Only match" : "Matches"}: ${list.join(", ")}`
            : `No match in the word list for ${pattern.join("")}.`;
        panel.append(summary, matches);
        content.replaceChildren(panel);
        updateHangmanBoard();
    }

    // Match phrases even if the board omits spaces between words.
    const wordKey = text => [...text.toUpperCase().replace(/\s/g, "")].sort().join("");
    const fixerWords = new Map(wordList.map(word => [wordKey(word), word.toUpperCase()]));
    let wordFixer;

    // Dragging inserts one letter and shifts the intervening letters. The
    // untouched tiles must be a common subsequence; a longest one lets us
    // finish by moving each other tile exactly once, even with repeats.
    function dragsLeft(letters, target) {
        const lengths = new Uint8Array(target.length + 1);
        for (const letter of letters) {
            let diagonal = 0;
            for (let i = 0; i < target.length; i++) {
                const above = lengths[i + 1];
                lengths[i + 1] = letter === target[i] ? diagonal + 1 : Math.max(above, lengths[i]);
                diagonal = above;
            }
        }
        return letters.length - lengths[target.length];
    }

    function nextWordDrag(letters, target, cursor) {
        const count = dragsLeft(letters, target);
        if (!count) return;
        let best;
        for (let from = 0; from < letters.length; from++) {
            for (let to = 0; to < letters.length; to++) {
                if (from === to) continue;
                const next = [...letters];
                const [letter] = next.splice(from, 1);
                next.splice(to, 0, letter);
                if (dragsLeft(next, target) !== count - 1) continue;
                // Among optimal moves, prefer less travel from the last drop.
                const travel = Math.abs(from - to) + (cursor == null ? 0 : Math.abs(cursor - from));
                const matches = next.filter((c, i) => c === target[i]).length;
                if (!best || travel < best.travel || (travel === best.travel && matches > best.matches)) {
                    best = { from, to, count, travel, matches };
                }
            }
        }
        return best;
    }

    function clearWordMarks() {
        for (const node of document.querySelectorAll("[data-ct-fix]")) delete node.dataset.ctFix;
    }

    function updateWordBoard() {
        const hint = document.querySelector(".ctFixHint");
        if (!wordFixer?.answer || !hint) return;
        const board = document.querySelector('.ct-wrap ul[class*="lists-draggable"]');
        if (wordFixer.board !== board) {
            wordFixer.observer.disconnect();
            wordFixer.board = board;
            wordFixer.tiles = null;
            if (board) wordFixer.observer.observe(board, { subtree: true, characterData: true,
                childList: true, attributeFilter: ["aria-pressed"] });
        }
        if (board?.querySelector('[aria-pressed="true"]')) return;
        const tiles = board ? [...board.children] : [];
        const letters = tiles.map(tile => tile.textContent.toUpperCase().replace(/\s/g, " ")).join("");
        if (letters === wordFixer.letters && wordFixer.tiles?.length === tiles.length &&
            wordFixer.tiles.every((tile, i) => tile === tiles[i])) return;
        wordFixer.tiles = tiles;
        wordFixer.letters = letters;
        clearWordMarks();
        hint.replaceChildren();
        hint.removeAttribute("title");
        const target = letters.includes(" ") ? wordFixer.answer : wordFixer.answer.replace(/ /g, "");
        if (tiles.length !== letters.length || letters.length !== target.length || wordKey(letters) !== wordKey(target)) return;
        const move = nextWordDrag(letters, target, wordFixer.cursor);
        if (!move) {
            hint.textContent = "In order";
            return;
        }
        const { from, to, count } = move;
        tiles[from].dataset.ctFix = "pick";
        tiles[to].dataset.ctFix = "drop";
        // The draggable row shifts under the pointer. Mark the fixed slot too.
        const slots = board.parentElement.querySelector('ul[class*="lists-background"]');
        if (slots?.children.length === tiles.length) slots.children[to].dataset.ctFix = "slot";
        const pick = createElement("b", { class: "ctFixPick" });
        pick.textContent = `${letters[from] === " " ? "Space" : letters[from]} #${from + 1}`;
        const drop = createElement("b", { class: "ctFixDrop" });
        drop.textContent = `#${to + 1}`;
        hint.append("Drag ", pick, " to ", drop, ` · ${count} drag${count === 1 ? "" : "s"} left`);
        hint.title = "F focuses the cyan letter. Drag it to the gold slot.";
    }

    function focusWordTile(event) {
        if (event.key !== "f" || event.repeat || event.defaultPrevented || event.isComposing ||
            event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        const board = wordFixer?.board;
        if (!board || board.querySelector('[aria-pressed="true"]')) return;
        if (event.target.isContentEditable || (event.target !== document.body && !wordFixer.tiles?.includes(event.target))) return;
        board.querySelector('[data-ct-fix="pick"]')?.focus({ preventScroll: true });
    }

    function rememberDrop(event) {
        const board = wordFixer?.board;
        if (!board || !board.querySelector('[aria-pressed="true"]')) return;
        const rect = board.getBoundingClientRect();
        if (rect.width && event.clientX >= rect.left && event.clientX <= rect.right) {
            wordFixer.cursor = (event.clientX - rect.left) * board.children.length / rect.width - 0.5;
        }
    }

    function renderWordFixer() {
        if (!document.querySelector(".ct-wrap")) return;
        if (!document.querySelector(".ctHelperGameBox")) gameHelper.start();
        const content = document.querySelector(".ctHelperGameBox .hardyGameBoxContent");
        const solution = wordFixer.answer;
        const answer = createElement("strong", { class: solution ? "ctHelperSuccess" : "ctHelperError" });
        answer.textContent = solution || "No match in the helper's word list.";
        const panel = createElement("div", { class: "ctFixPanel" });
        panel.append(answer);
        if (solution) panel.append(createElement("span", { class: "ctFixHint", role: "status" }));
        content.replaceChildren(panel);
        wordFixer.tiles = null;
        updateWordBoard();
    }

    const gameHelper = {
        "state": "Inactive",
        "html": "",
        "start": function () {
            if (!document.querySelector(".ctHelperGameBox")) {
                const node = document.createElement("div");
                node.className = "ctHelperGameBox";
                const reference = document.querySelector(".ct-wrap");
                reference.parentNode.insertBefore(node, reference);
            }
            document.querySelector(".ctHelperGameBox").innerHTML = `<div class="hardyCTHeader">${this.state} Helper</div><div class="hardyGameBoxContent"></div>`;
        },
        "update": function () {
            const node = document.querySelector(".hardyGameBoxContent");
            if (node) {
                node.innerHTML = this.html;
                this.html = "";
            }
        },
        "stop": function () {
            chest = null;
            const node = document.querySelector(".ctHelperGameBox");
            if (node) {
                node.remove();
            }
            if (this.state === "Word Fixer") {
                wordFixer?.observer.disconnect();
                document.removeEventListener("keydown", focusWordTile);
                document.removeEventListener("pointerup", rememberDrop, true);
                clearWordMarks();
                wordFixer = null;
            } else if (this.state === "Hangman") {
                hangman = null;
                for (const key of document.querySelectorAll("li[data-ct-hangman]")) delete key.dataset.ctHangman;
            }
            clearInterval(cdForTypingGame);
            clearTimeout(garlandStart);
            garlandEvents?.abort();
            for (const tile of document.querySelectorAll("[ct_garland_clicks]")) tile.removeAttribute("ct_garland_clicks");
            this.state = "Inactive";
            this.html = "";
        },
        'gameTypocalypseStart': function () {
            document.querySelector(".hardyGameBoxContent").addEventListener("click", (e) => {
                const target = e.target;
                if (target.className === "hardyCTTypoAnswer") {
                    const input = document.querySelector("div[class^='game'] div[class^='board'] input");
                    if (input) {
                        input.value = target.dataset.answer;
                        const event = new Event('input', { bubbles: true });
                        const tracker = input._valueTracker;
                        if (tracker) {
                            tracker.setValue('');
                        }
                        input.dispatchEvent(event);
                    }
                }
            });
            cdForTypingGame = setInterval(() => {
                const boxes = document.querySelectorAll("div[class^='game'] div[class^='board'] div[class^='gift']");
                const content = document.querySelector(".hardyGameBoxContent");
                if (!content) return this.stop();
                const answers = Array.from(boxes, gift => gift.innerText).reverse();
                if (answers.length === content.childElementCount &&
                    answers.every((answer, i) => content.children[i].dataset.answer === answer)) return;
                content.replaceChildren(...answers.map(answer => {
                    const button = createElement("button", { type: "button", class: "hardyCTTypoAnswer" });
                    button.dataset.answer = answer;
                    button.textContent = answer;
                    return button;
                }));
            }, 500);
        },
        "garlandAssembleSolve": async function (gridData) {
            this.html = "Solving...";
            this.update();
            try {
                const solution = await new GarlandSolver(gridData).solve();
                garlandColor(calculateClicks(gridData, solution));
                this.html = `<label class="ctHelperSuccess">Click each yellow tile slowly until it is no longer yellow.</label>`;
            } catch {
                this.html = `<label class="ctHelperError">Could not solve this Garland board.</label>`;
            }
            this.update();
        }


    }
    const chirp_sound = {
        "getLast": function () {
            const last_chirp = GM_getValue("last_chirp", 0);
            metadata.cache.last_chirp = last_chirp;
        },
        "setLast": function () {
            metadata.cache.last_chirp = Math.round(Date.now() / 1000);
            GM_setValue("last_chirp", metadata.cache.last_chirp);
        },
        "play": function () {
            if (saved.checkbox.chirp_alert_ct === "yes") {
                const last_chirp = metadata.cache.last_chirp;
                const now = Math.round(Date.now() / 1000);
                const diff = now - last_chirp;
                if (diff >= 60) {
                    chirp ??= new Audio("https://www.torn.com/js/chat/sounds/Chirp_1.mp3");
                    chirp.play().then(() => chirp_sound.setLast()).catch(() => {
                        // The browser can block audio until the first user interaction.
                    });
                }
            }
        }
    }
    // Observe only requests made by the page. Never delay or consume Torn's response.
    function observeFetch() {
        const fetch = unsafeWindow.fetch;
        let sequence = 0;
        let lastMapRequest = 0;
        function observe(input, init) {
            let action, body;
            try {
                const url = new URL(input?.url ?? input, document.baseURI);
                if (url.origin === location.origin && url.pathname === "/christmas_town.php") {
                    action = url.searchParams.get("q");
                    if (action === "miniGameAction" || action === "move") {
                        if (typeof init?.body === "string") body = JSON.parse(init.body);
                        else if (init?.body == null && input.body) body = input.clone().json().catch(() => null);
                    }
                }
            } catch {
                // An unreadable request body should not prevent recording prizes.
            }
            const result = fetch.apply(unsafeWindow, arguments);
            if (!["move", "teleport", "initMap", "miniGameAction", "openChest"].includes(action)) return result;

            const id = ++sequence;
            const previous = lastMapRequest;
            if (action === "initMap" || action === "move" || action === "teleport") lastMapRequest = id;
            if (action === "initMap") {
                // A move can finish before initMap. Keep those steps on the new map.
                saveTrail();
                trail.clear();
                questSpots = new Map();
                questReport = "";
                seenPins.clear();
                pinsOnly = false;
                questTarget = null;
                questRoute = null;
                questSaveFailed = false;
                teleports = [];
                terrain = new Map();
                terrainBounds = null;
                trailView = { mode: "follow" };
                playerPosition = null;
                trailMapId = null;
                trailStart = id;
            }
            result.then(async response => {
                if (!response.ok || !response.body) return;
                const data = await response.clone().json().catch(() => null);
                if (!data || typeof data !== "object") return;
                if (action === "miniGameAction") {
                    recordPrizes(data.prizes);
                    const request = await body;
                    if (id > latestMap) handleMinigame(request, data);
                } else if (action === "openChest") {
                    if (data.status === "success") recordPrizes(data.prizes);
                } else if (data.mapData) {
                    handleMap(data.mapData, id, action, previous, await body);
                }
            }, () => {}).catch(error => console.warn(`CT Helper: could not process ${action}`, error.name));
            return result;
        }
        unsafeWindow.fetch = typeof exportFunction === "function" ? exportFunction(observe, unsafeWindow) : observe;
    }

    function recordPrizes(prizes, trigger) {
        const finds = [];
        if (typeof trigger?.message === "string" && trigger.message.includes("You find")) {
            const match = /\/images\/items\/(\d+)\/large\.png/.exec(trigger.item?.image?.url);
            if (match) finds.push([match[1], trigger.item.name]);
        }
        if (Array.isArray(prizes)) {
            for (const prize of prizes) {
                if (prize?.category === "tornItems" && /^\d+$/.test(prize.type)) finds.push([prize.type, prize.name]);
            }
        }
        if (!finds.length) return;
        const savedData = getRecordedPrizes();
        if (!savedData) return;
        for (const [id, name] of finds) {
            savedData.items[id] = (Number(savedData.items[id]) || 0) + 1;
            if (typeof name === "string" && name.trim()) {
                savedData.names ??= {};
                savedData.names[id] = name.trim();
            }
        }
        setRecordPrizes(savedData);
    }

    function readBonuses(inventory, id) {
        if (!Array.isArray(inventory)) return;
        latestInventory = id;
        metadata.cache.spawn_rate = 0;
        metadata.cache.speed_rate = 0;
        for (const item of inventory) {
            if (item?.category !== "ornaments") continue;
            const amount = Number(item.modifier);
            if (!Number.isFinite(amount)) continue;
            if (item.modifierType === "itemSpawn") metadata.cache.spawn_rate += amount;
            if (item.modifierType === "speed") metadata.cache.speed_rate += amount;
        }
    }

    // Optional fallback when installed after the page has already loaded initMap.
    function renderedProps(selector) {
        try {
            const node = unsafeWindow.document.querySelector(selector);
            const key = node && Object.keys(node).find(k => k.startsWith("__reactFiber"));
            if (key) return node[key].return?.memoizedProps;
        } catch { /* Wait for the next response. */ }
    }

    function showBonuses(box) {
        if (!box) return;
        if (!latestInventory) readBonuses(renderedProps(".ct-wrap .items-container")?.inventory, -1);
        if (!latestInventory) return;
        box.querySelector(".ctHelperSpawnRate").textContent = `Spawn +${metadata.cache.spawn_rate}%`;
        box.querySelector(".ctHelperSpeedRate").textContent = `Speed +${metadata.cache.speed_rate}%`;
    }

    function handleMap(map, id, action, previous, requested) {
        // Late responses can still contain finds, but must not rewind the map.
        recordPrizes(map.cellEvent?.prizes, map.trigger);
        if (id >= trailStart) trackTrail(map, action, id);
        // Inventory is usually sent with initMap only. A faster move can arrive first.
        if (id > latestInventory) readBonuses(map.inventory, id);
        if (id >= trailStart && id > latestMap) {
            // Never infer a link across a failed, skipped or out-of-order move.
            const jumped = previous === latestMap && detectTeleport(map, action, requested);
            latestMap = id;
            if (gameHelper.state !== "Inactive") gameHelper.stop();
            if (action === "initMap") pinnedTarget = null;
            if (action === "initMap" || jumped) nearby = [];
            playerPosition = map.position;
            scheduleTerrain();
            if (Array.isArray(map.items)) {
                nearby = map.items.filter(item => typeof item?.image?.url === "string" && item.position);
                if (nearby.length) chirp_sound.play();
            }
        }
        renderMap();
    }

    function validPosition(p) {
        return Number.isSafeInteger(p?.x) && Number.isSafeInteger(p?.y);
    }

    function distance(a, b) {
        return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    }

    function detectTeleport(map, action, requested) {
        const to = map.position;
        if (action === "initMap" || !validPosition(playerPosition) || !validPosition(to)) return false;
        if (map.map?.id && trailMapId && map.map.id !== trailMapId) return false;
        const explicit = action === "teleport" || /teleport/i.test(map.trigger?.type) || /teleport/i.test(map.cellEvent?.type);
        const delta = distance(playerPosition, to);
        if (!delta) return false;
        // A move requests the tile being entered. Teleports return a different
        // landing tile. Ignore blocked moves, diagonal steps and ordinary walks.
        const entered = validPosition(requested) && distance(requested, playerPosition) === 1;
        const redirected = entered && distance(requested, to) > 0;
        if (!explicit && !redirected && (delta <= 1 || validPosition(requested))) return false;
        const source = map.trigger?.position ?? map.cellEvent?.position;
        let from = redirected ? requested : playerPosition;
        if (explicit && validPosition(source) && distance(source, playerPosition) <= 1 && distance(source, to)) {
            from = source;
        }
        const link = teleports.find(t => !distance(t.from, from) && !distance(t.to, to));
        if (!link) {
            const reverse = teleports.find(t => !distance(t.from, to) && !distance(t.to, from));
            if (reverse) reverse.bothWays = true;
            else teleports.push({ from: { x: from.x, y: from.y }, to: { x: to.x, y: to.y } });
        }
        trailView = { mode: "local" };
        return true;
    }

    // Clockwise from north. Blocking describes movement from this tile.
    const directions = ["top", "rightTop", "right", "rightBottom", "bottom", "leftBottom", "left", "leftTop"];

    // Save when leaving the page or starting another map, not on every step.
    function saveTrail() {
        if (!trailMapId || !trail.size) return;
        const points = [...trail.values()];
        maps.set(trailMapId, { points, terrain, bounds: terrainBounds, teleports });
        try {
            sessionStorage.setItem(`ctHelperTrail:${trailMapId}`, JSON.stringify(points));
            sessionStorage.setItem(`ctHelperTeleports:${trailMapId}`, JSON.stringify(teleports));
            if (!terrain.size) return;
            const chunks = [...terrain.values()].map(({ col, row, canvas }) => [col, row, canvas.toDataURL()]);
            sessionStorage.setItem(`ctHelperScenery:${trailMapId}`, JSON.stringify([terrainBounds, chunks]));
        } catch { /* Keep working in memory when storage is disabled or full. */ }
    }

    function restoreScenery() {
        const saved = maps.get(trailMapId);
        if (saved) {
            terrain = saved.terrain;
            terrainBounds = saved.bounds;
            return;
        }
        const data = sessionStorage.getItem(`ctHelperScenery:${trailMapId}`);
        if (!data) return;
        const [bounds, chunks] = JSON.parse(data);
        if (!Array.isArray(chunks) || ![bounds.minX, bounds.maxX, bounds.minY, bounds.maxY].every(Number.isInteger)) return;
        terrainBounds = bounds;
        const target = terrain;
        for (const [col, row, src] of chunks.slice(-128)) {
            if (!Number.isInteger(col) || !Number.isInteger(row) || !/^data:image\/png;base64,/.test(src)) continue;
            const img = new Image();
            img.onload = () => {
                const chunk = terrainChunk(target, col, row);
                const ctx = chunk.canvas.getContext("2d");
                // Never paint over a newer live view while saved images decode.
                ctx.globalCompositeOperation = "destination-over";
                ctx.drawImage(img, 0, 0);
                ctx.globalCompositeOperation = "source-over";
                if (target === terrain) renderTrail(document.querySelector(".ctTrail"));
            };
            img.src = src;
        }
    }

    // Save locations independently of the tab's trail. Checks are local notes;
    // Torn can reset a quest without notifying the page.
    function saveQuestSpots() {
        if (!trailMapId) return;
        try {
            const record = { report: questReport, spots: [...questSpots.values()] };
            if (trailMapId === rickmasId) record.seededPins = knownPins.length;
            localStorage.setItem(`ctHelperQuests:${trailMapId}`, JSON.stringify(record));
            questSaveFailed = false;
        } catch { questSaveFailed = true; }
    }

    function restoreQuestSpots() {
        // A move may have arrived before initMap identified the map.
        const pending = questSpots;
        questSpots = new Map();
        let changed = pending.size > 0;
        try {
            const raw = localStorage.getItem(`ctHelperQuests:${trailMapId}`);
            const saved = JSON.parse(raw ?? '{"spots":[]}');
            if (!Array.isArray(saved.spots)) throw Error();
            if (!questReport && typeof saved.report === "string") questReport = saved.report;
            for (const spot of saved.spots) {
                if (!validPosition(spot) || typeof spot.label !== "string") continue;
                if (trailMapId === rickmasId && spot.label === "Below blue pin?") spot.bluePin = true;
                questSpots.set(`${spot.x},${spot.y}`, spot);
            }
            // Import story triggers from the current tab on first upgrade.
            if (raw == null) {
                for (const [key, { x, y, event }] of trail) {
                    if (event === "setVariable") questSpots.set(key, { x, y, label: "Story trigger", checked: false });
                }
                if (questSpots.size) changed = true;
            }
            // Import each built-in location once, so a forgotten suggestion
            // stays off the list until Torn actually shows that pin again.
            if (trailMapId === rickmasId) {
                for (const pin of knownPins.slice(saved.seededPins || 0)) {
                    rememberPin(pin);
                    changed = true;
                }
            }
        } catch { questSaveFailed = true; }
        for (const [key, spot] of pending) {
            const prior = questSpots.get(key);
            if (prior?.bluePin) spot.bluePin = true;
            if (!prior || spot.manual || (spot.checked && !prior.manual)) questSpots.set(key, spot);
            else if (spot.checked) prior.checked = true;
        }
        if (changed) saveQuestSpots();
    }

    function rememberPin(position) {
        if (!validPosition(position)) return false;
        const x = position.x, y = position.y - 1;
        const key = `${x},${y}`;
        if (seenPins.has(key)) return false;
        seenPins.add(key);
        const spot = questSpots.get(key) ?? { x, y, checked: false };
        if (spot.bluePin) return false;
        if (!spot.label || (!spot.manual && spot.label === "Story trigger")) spot.label = "Below blue pin?";
        spot.bluePin = true;
        questSpots.set(key, spot);
        return true;
    }

    function scanPins(objects) {
        if (trailMapId !== rickmasId || !objects) return;
        let changed = false;
        for (const obj of Object.values(objects)) {
            if (obj?.category === "Gates" && Number(obj.type) === 13 && rememberPin(obj.position)) changed = true;
        }
        if (changed) saveQuestSpots();
    }

    function saveQuestSpot({ x, y }, label, manual = false, checked = true) {
        const key = `${x},${y}`;
        const prior = questSpots.get(key);
        if (prior && !checked) return;
        const spot = { x, y, label: label.slice(0, 120), manual, checked };
        if (prior?.bluePin) spot.bluePin = true;
        if (!manual && prior?.manual) {
            spot.label = prior.label;
            spot.manual = true;
        }
        questSpots.set(key, spot);
        saveQuestSpots();
    }

    function collectionMessage(event) {
        if (!event || event.item || event.prizes?.length || event.gameType ||
            /gift|chest|^(?:items?|tornItems|findItem)|loot|prize|teleport|^game/i.test(event.type)) return;
        for (const value of [event.message, event.description, event.title]) {
            if (typeof value !== "string") continue;
            const text = value.replace(/<[^>]*>|&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
            if (/gift|chest|prize coupon|\b(?:not|nothing|still need|left to find|already|haven['’]t)\b/i.test(text)) continue;
            const count = text.match(/\b(\d{1,3})\s*(?:\/|of)\s*(\d{1,3})\b/i);
            const pickup = text.match(/\byou(?:['’]ve| have)? (?:obtained|picked up|found) (?:the |an? )?([^!.\n]+)[!.]/i);
            if (count && +count[1] > 0 && +count[1] <= +count[2]) {
                if (!pickup && /\b(?:remaining|need to|must|requires?)\b/i.test(text)) continue;
                const label = pickup && !/\d/.test(pickup[1]) ? pickup[1] : text;
                return { label, report: `${count[1]}/${count[2]}` };
            }
            if (!count && (pickup || /\bcollected\b|\byou (?:have )?(?:found|picked up)\b/i.test(text))) {
                return { label: pickup?.[1] ?? text };
            }
        }
    }

    function trackTrail(map, action, id) {
        if (action === "initMap") {
            trailMapId = map.map?.id;
            if (trailMapId) {
                try {
                    const points = maps.get(trailMapId)?.points ?? JSON.parse(sessionStorage.getItem(`ctHelperTrail:${trailMapId}`));
                    if (Array.isArray(points)) {
                        for (const point of points) {
                            markTile(point, point?.event, point?.blocked, true);
                        }
                    }
                } catch { /* An unreadable trail must not stop live tracking. */ }
                restoreQuestSpots();
                try {
                    const links = maps.get(trailMapId)?.teleports ?? JSON.parse(sessionStorage.getItem(`ctHelperTeleports:${trailMapId}`));
                    if (Array.isArray(links)) teleports = links.filter(t => validPosition(t?.from) && validPosition(t?.to));
                } catch { /* Continue recording links even if the previous list is unreadable. */ }
                try { restoreScenery(); } catch { /* Discard unreadable scenery only. */ }
            }
            if (Array.isArray(map.steps)) {
                for (const step of map.steps) markTile(step?.position);
            }
        }
        // Torn may send objects outside the current viewport. Inspect the whole
        // batch before React renders or discards any sprites.
        scanPins(map.objects);
        const { cellEvent, trigger } = map;
        if (validPosition(map.position)) {
            const message = collectionMessage(cellEvent) ?? collectionMessage(trigger);
            if (message) {
                if (message.report && id > latestQuestReport) {
                    latestQuestReport = id;
                    questReport = message.report;
                }
                saveQuestSpot(map.position, message.label);
            } else if (cellEvent?.type === "setVariable" || trigger?.type === "setVariable") {
                saveQuestSpot(map.position, "Story trigger", false, false);
            }
        }
        const event = [cellEvent?.gameType, cellEvent?.type, !trigger?.item && trigger?.type].find(isLandmark)
            ?? describeDefault(cellEvent) ?? describeDefault(trigger);
        markTile(map.position, event, map.currentBlocking);
    }

    function isLandmark(type) {
        return typeof type === "string" && type.trim() && !/gift|chest|teleport|^(default|speed|items?|tornItems|prizes?|loot|findItem)$/i.test(type.trim());
    }

    function describeDefault(event) {
        if (typeof event?.type !== "string" || event.type.trim().toLowerCase() !== "default") return;
        if (event.item || event.prizes?.length) return;
        for (const value of [event.title, event.description, event.message]) {
            if (typeof value !== "string") continue;
            const text = value.replace(/<[^>]*>|&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
            if (!isLandmark(text) || !/\p{L}/u.test(text)) continue;
            if (/^(?:default(?: event)?|none|null|undefined|ok|success|event|n\/a)[.!]*$/i.test(text)) continue;
            if (/^you (?:walk|move|step|can't move|cannot move)\b/i.test(text)) continue;
            if (/^you (?:find|found|collect|receive)\b.*\b(?:items?|prizes?|loot|keys?)\b/i.test(text)) continue;
            return text.length > 120 ? text.slice(0, 119) + "…" : text;
        }
    }

    function markTile(position, event, blocking, restoring = false) {
        const { x, y } = position ?? {};
        if (!Number.isInteger(x) || !Number.isInteger(y)) return;
        const key = `${x},${y}`;
        const tile = trail.get(key) || { x, y, event: "" };
        if (isLandmark(event) && !(restoring && tile.event)) tile.event = event;
        if (blocking && !(restoring && tile.blocked)) {
            tile.blocked = directions.map((name, i) => {
                const value = blocking[restoring ? i : name];
                return typeof value === "boolean" ? value : null;
            });
        }
        trail.set(key, tile);
    }

    // The map and its images can finish updating in either order.
    function scheduleTerrain() {
        if (terrainPending) return;
        terrainPending = true;
        requestAnimationFrame(() => {
            terrainPending = false;
            const layer = document.querySelector("#christmastownroot .map-overview .objects-layer");
            if (layer && playerPosition && captureTerrain(layer)) {
                renderTrail(document.querySelector(".hardyCTBox .ctTrail"));
            }
        });
    }

    // The DOM uses 30px tiles with rows increasing south. Canvas coordinates
    // stay in that convention until we overlay Torn's north-positive trail.
    const terrainPixels = 16;
    const chunkTiles = 16;
    function terrainChunk(target, col, row) {
        const key = `${col},${row}`;
        let chunk = target.get(key);
        if (!chunk) {
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = chunkTiles * terrainPixels;
            chunk = { canvas, col, row };
        }
        target.delete(key);
        target.set(key, chunk);
        // Bound raw scenery to 32 MiB per map.
        if (target.size > 128) target.delete(target.keys().next().value);
        return chunk;
    }

    function captureTerrain(layer) {
        const { x, y } = playerPosition;
        if (!Number.isInteger(x) || !Number.isInteger(y)) return;
        const left = x - 5, top = -y - 5;
        const world = layer.closest(".world");
        const transform = world?.style.transform;
        if (transform && transform !== "none") {
            // Use the transition's destination, not the animated screen position.
            const offset = new DOMMatrixReadOnly(transform);
            const middle = parseFloat(layer.closest(".negative-coordinates")?.style.top) || 0;
            if (Math.round(-offset.e / 30) !== left || Math.round((-offset.f - middle) / 30) !== top) return;
        }
        const sprites = [];
        for (const img of layer.querySelectorAll(".ct-object img")) {
            const node = img.closest(".ct-object");
            const [col, row, w, h] = ["left", "top", "width", "height"].map(k => parseFloat(node.style[k]) / 30);
            const dx = col - left, dy = row - top;
            if (!(dx < 11 && dy < 11 && dx + w > 0 && dy + h > 0)) continue;
            if (!img.complete) return; // The capturing load listener retries.
            // Rickmas uses a visible blue pin one square north of some
            // component encounters. Treat this as a clue, never as a visit.
            if (trailMapId === rickmasId && img.naturalWidth && /\/library\/Gates\/13\.png(?:[?#]|$)/.test(img.src) &&
                rememberPin({ x: col, y: -row })) saveQuestSpots();
            if (img.naturalWidth) sprites.push({ img, dx, dy, w, h, upper: node.classList.contains("top-level") });
        }
        // Composite whole sprites in paint order, including those spanning the
        // edge. Only use images already loaded by the game. No player or loot layers.
        const patch = document.createElement("canvas");
        const px = terrainPixels;
        patch.width = patch.height = 11 * px;
        const ctx = patch.getContext("2d");
        sprites.sort((a, b) => a.upper - b.upper);
        for (const { img, dx, dy, w, h } of sprites) {
            ctx.drawImage(img, dx * px, dy * px, w * px, h * px);
        }

        // Copy the viewport into fixed-size chunks. Revisiting the same area
        // replaces the old pixels without retaining any of Torn's DOM nodes.
        const n = chunkTiles;
        for (let col = Math.floor(left / n) * n; col < left + 11; col += n) {
            for (let row = Math.floor(top / n) * n; row < top + 11; row += n) {
                const chunk = terrainChunk(terrain, col, row);
                const out = chunk.canvas.getContext("2d");
                const dx = (left - col) * px, dy = (top - row) * px;
                out.drawImage(patch, dx, dy);
                // Torn can remove outgoing scenery before updating the camera.
                out.globalCompositeOperation = "destination-over";
                out.fillStyle = "#cbd8e0";
                out.fillRect(dx, dy, patch.width, patch.height);
                out.globalCompositeOperation = "source-over";
            }
        }
        const bounds = terrainBounds ??= { minX: x, maxX: x, minY: y, maxY: y };
        bounds.minX = Math.min(bounds.minX, x - 5);
        bounds.maxX = Math.max(bounds.maxX, x + 5);
        bounds.minY = Math.min(bounds.minY, y - 5);
        bounds.maxY = Math.max(bounds.maxY, y + 5);
        return true;
    }

    // Breadth-first search over exits Torn has reported open. A route to a
    // new tile is a suggestion for exploration, never a predicted event.
    function findQuestRoute() {
        if (!questTarget || !validPosition(playerPosition)) return;
        const target = questSpots.get(questTarget);
        const { x, y } = playerPosition;
        const route = (goal, first, steps) => {
            const dx = first.x - x, dy = first.y - y;
            return { goal, dx, dy, distance: Math.hypot(dx, dy), steps };
        };
        if (target && !distance(target, playerPosition)) return route(target, target, 0);
        const start = trail.get(`${x},${y}`);
        const queue = start ? [{ point: start, steps: 0 }] : [];
        const seen = new Set([start]);
        let approach, closest = target && Math.hypot(target.x - x, target.y - y);
        for (const { point, first, steps } of queue) {
            for (let i = 0; i < directions.length; i++) {
                if (point.blocked?.[i] !== false) continue;
                const nx = point.x + Math.round(Math.sin(i * Math.PI / 4));
                const ny = point.y + Math.round(Math.cos(i * Math.PI / 4));
                const key = `${nx},${ny}`;
                const next = trail.get(key);
                if (key === questTarget || (!target && !next)) {
                    const goal = { x: nx, y: ny };
                    return route(goal, first || goal, steps + 1);
                }
                // A visible clue may be just beyond the explored paths. Follow
                // the trail to its closest open exit before showing a bearing.
                if (target && !next) {
                    const gap = Math.hypot(target.x - nx, target.y - ny);
                    if (gap < closest) {
                        closest = gap;
                        approach = route(target, first || { x: nx, y: ny }, steps + 1);
                        approach.partial = true;
                    }
                }
                if (next && !seen.has(next)) {
                    seen.add(next);
                    queue.push({ point: next, first: first || next, steps: steps + 1 });
                }
            }
        }
        if (target) return approach ?? route(target, target, null);
    }

    function bindQuestControls(panel) {
        const box = panel.querySelector(".ctQuests");
        const name = box.querySelector("input");
        name.addEventListener("keydown", e => e.stopPropagation());
        name.addEventListener("keyup", e => e.stopPropagation());
        box.querySelector(".ctSaveSpot").onclick = () => {
            if (!validPosition(playerPosition)) return;
            const { x, y } = playerPosition;
            const label = name.value.trim() || questSpots.get(`${x},${y}`)?.label || trail.get(`${x},${y}`)?.event || "Saved tile";
            saveQuestSpot(playerPosition, label, true);
            name.value = "";
            renderMap();
        };
        box.querySelector(".ctClearChecks").onclick = () => {
            for (const spot of questSpots.values()) spot.checked = false;
            questReport = "";
            saveQuestSpots();
            renderMap();
        };
        box.querySelector(".ctExplore").onclick = () => {
            questTarget = questTarget === "search" ? null : "search";
            renderMap();
        };
        box.querySelector(".ctBluePins").onclick = () => {
            pinsOnly = !pinsOnly;
            box.querySelector(".ctQuestRows").scrollTop = 0;
            renderQuests(panel);
        };
        box.querySelector(".ctQuestRows").onclick = e => {
            const key = e.target.closest("[data-spot]")?.dataset.spot;
            if (!questSpots.has(key)) return;
            if (e.target.matches("input")) {
                questSpots.get(key).checked = e.target.checked;
                saveQuestSpots();
            } else if (e.target.matches(".ctForgetSpot")) {
                if (questTarget === key) questTarget = null;
                questSpots.delete(key);
                saveQuestSpots();
            } else if (e.target.matches("button")) {
                questTarget = questTarget === key ? null : key;
            } else return;
            renderMap();
        };
    }

    function renderQuests(panel) {
        const box = panel.querySelector(".ctQuests");
        const rows = box.querySelector(".ctQuestRows");
        const search = box.querySelector(".ctExplore");
        search.setAttribute("aria-pressed", String(questTarget === "search"));
        search.textContent = questTarget === "search" ? "Stop exploring" : "Explore";
        const info = box.querySelector(".ctQuestRoute");
        if (questRoute) {
            const { goal, steps } = questRoute;
            const mode = steps == null ? "Straight line" : steps === 0 ? "Arrived" : `Next: ${directionText(questRoute)}`;
            info.textContent = `${mode} · ${goal.x}, ${goal.y}` + (questRoute.partial ? " · Partial route" : "");
        } else info.textContent = questTarget ? "No known open path to an unvisited tile." : "";
        const spots = [...questSpots.values()];
        const checks = spots.filter(spot => spot.checked).length;
        const pins = spots.filter(spot => spot.bluePin).length;
        const filter = box.querySelector(".ctBluePins");
        if (!pins) pinsOnly = false;
        filter.hidden = !pins;
        filter.textContent = `Blue pins (${pins})`;
        filter.setAttribute("aria-pressed", String(pinsOnly));
        box.querySelector(".ctQuestCount").textContent = `${checks}/${questSpots.size} checked locally` +
            (questSaveFailed || !trailMapId ? " · Not saved" : "");
        box.querySelector(".ctQuestReport").textContent = questReport ? `Last report from Torn: ${questReport}` : "";
        box.querySelector(".ctClearChecks").disabled = !checks && !questReport;
        // Only rebuild when the checklist changes, keeping focus while walking.
        const version = JSON.stringify([questTarget, pinsOnly, ...spots]);
        if (rows.questVersion === version) return;
        rows.questVersion = version;
        const scroll = rows.scrollTop;
        rows.replaceChildren();
        const priority = ([, spot]) => spot.bluePin ? -1 : spot.label === "Story trigger" && !spot.manual ? 1 : 0;
        for (const [key, { label, x, y, checked, bluePin }] of [...questSpots].sort((a, b) => priority(a) - priority(b))) {
            if (pinsOnly && !bluePin) continue;
            const row = createElement("div", { "data-spot": key });
            const check = createElement("input", { type: "checkbox", "aria-label": `Checked at ${x}, ${y}` });
            check.checked = checked;
            const pin = createElement("button", { type: "button", "aria-pressed": String(questTarget === key),
                title: bluePin ? `Blue pin at ${x}, ${y + 1} · Toggle directions to the tile below` : "Toggle directions to this tile" });
            pin.classList.toggle("ctPinSpot", !!bluePin);
            pin.textContent = `${label} · ${x}, ${y}`;
            const forget = createElement("button", { type: "button", class: "ctForgetSpot", "aria-label": `Forget ${x}, ${y}` });
            forget.textContent = "×";
            row.append(check, pin, forget);
            rows.append(row);
        }
        rows.scrollTop = scroll;
    }

    function addTrailPanel(box) {
        const panel = createElement("details", { class: "ctTrail" });
        panel.innerHTML = `<summary>Trail map</summary>
            <div class="ctTrailBody">
                <canvas width="480" height="300" tabindex="0" role="img" aria-label="Minimap. North is up. Drag or use arrow keys to pan. Scroll or use plus and minus to zoom."></canvas>
                <div><strong class="ctTrailStats"></strong>
                    <label><input class="ctFollow" type="checkbox" checked> Follow me</label>
                    <div class="ctViewTools">
                        <button type="button" aria-label="Zoom out">−</button>
                        <button type="button" aria-label="Zoom in">+</button>
                        <button type="button" class="ctLocal">Local area</button>
                        <button type="button" class="ctFit">Fit map</button>
                        <button type="button">Reset view</button>
                    </div>
                    <p class="ctTrailLegend"><span>You</span><span>Visited</span><span>Past event</span><span>Open</span><span>Blocked</span></p>
                    <div class="ctQuests">
                        <strong>Quest tiles</strong> · <span class="ctQuestCount"></span>
                        <div class="ctQuestReport"></div>
                        <div class="ctQuestTools">
                            <input type="text" placeholder="Optional label" aria-label="Quest tile label" maxlength="80">
                            <button type="button" class="ctSaveSpot">Save here</button>
                        </div>
                        <div class="ctQuestTools">
                            <button type="button" class="ctExplore" title="Guide me to the nearest unvisited tile">Explore</button>
                            <button type="button" class="ctBluePins" title="Show only known blue-pin locations" hidden></button>
                            <button type="button" class="ctClearChecks" title="Clear local checks and keep locations">Clear checks</button>
                        </div>
                        <div class="ctQuestRoute"></div>
                        <div class="ctQuestRows"></div>
                    </div>
                    <div class="ctTeleports" hidden>
                        <strong>Teleports</strong> · Select to trace on map
                        <div class="ctLinks"></div>
                    </div>
                    <div class="ctTrailEvents"></div>
                    <div class="ctViewTools">
                        <button type="button" title="Save the full map">Export PNG</button>
                        <label><input class="ctMarkers" type="checkbox" checked> Include markers</label>
                    </div>
                    <span role="status"></span>
                </div>
            </div>`;
        panel.addEventListener("toggle", () => renderTrail(panel));
        bindTrailControls(panel);
        bindQuestControls(panel);
        box.querySelector(".hardyCTContent").append(panel);
    }

    function bindTrailControls(panel) {
        const canvas = panel.querySelector("canvas");
        const follow = panel.querySelector(".ctFollow");
        const [minus, plus, local, fit, reset, save] = panel.querySelectorAll(".ctViewTools button");
        function mode(name) {
            trailView = { mode: name };
            renderTrail(panel);
        }
        function pan(dx, dy) {
            const v = trailView;
            if (!v.scale) return;
            v.mode = "manual";
            v.x -= dx / v.scale;
            v.y += dy / v.scale;
            paintView(panel);
        }
        function zoom(factor, dx = 0, dy = 0) {
            const v = trailView;
            if (!v.scale) return;
            const old = v.scale;
            v.scale = Math.max(Math.min(6, v.fit), Math.min(96, old * factor));
            // Keep the world coordinate under the pointer stationary.
            if (v.mode !== "follow" || dx || dy) pan(dx * (1 - v.scale / old), dy * (1 - v.scale / old));
            else {
                v.followScale = v.scale;
                paintView(panel);
            }
        }
        minus.onclick = () => zoom(0.8);
        plus.onclick = () => zoom(1.25);
        local.onclick = () => mode("local");
        fit.onclick = () => mode("fit");
        reset.onclick = () => mode("follow");
        follow.onchange = () => mode(follow.checked ? "follow" : "fit");
        save.onclick = () => exportTrail(panel);
        panel.querySelector(".ctLinks").onclick = event => {
            const button = event.target.closest("button");
            if (!button) return;
            const id = Number(button.dataset.link);
            trailView = { mode: "fit", selected: trailView.selected === id ? undefined : id };
            renderTrail(panel);
        };
        let drag;
        canvas.onpointerdown = e => {
            if (!e.isPrimary || e.button !== 0) return;
            canvas.setPointerCapture(e.pointerId);
            drag = e;
        };
        canvas.onlostpointercapture = () => { drag = null; };
        canvas.onpointermove = e => {
            if (drag?.pointerId !== e.pointerId) return;
            const r = canvas.getBoundingClientRect();
            pan((e.clientX - drag.clientX) * canvas.width / r.width, (e.clientY - drag.clientY) * canvas.height / r.height);
            drag = e;
        };
        canvas.addEventListener("wheel", e => {
            e.preventDefault();
            e.stopPropagation();
            const r = canvas.getBoundingClientRect();
            const dx = canvas.width / r.width, dy = canvas.height / r.height;
            if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
                pan(-(e.deltaX || e.deltaY) * dx, 0);
            } else {
                const delta = e.deltaY * (e.deltaMode ? 18 : 1);
                zoom(Math.exp(-Math.max(-1, Math.min(1, delta / 400))),
                    (e.clientX - r.left) * dx - canvas.width / 2, (e.clientY - r.top) * dy - canvas.height / 2);
            }
        }, { passive: false });
        canvas.onkeydown = e => {
            const moves = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] };
            if (moves[e.key]) pan(...moves[e.key]);
            else if (e.key === "+" || e.key === "=") plus.click();
            else if (e.key === "-") minus.click();
            else if (e.key === "Home") reset.click();
            else return;
            e.stopPropagation();
            e.preventDefault();
        };
    }

    function trailExtent() {
        let { minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity } = terrainBounds || {};
        const marked = [];
        for (const point of trail.values()) {
            minX = Math.min(minX, point.x);
            minY = Math.min(minY, point.y);
            maxX = Math.max(maxX, point.x);
            maxY = Math.max(maxY, point.y);
            if (point.event) marked.push(point);
        }
        for (const { from, to } of teleports) {
            minX = Math.min(minX, from.x, to.x);
            minY = Math.min(minY, from.y, to.y);
            maxX = Math.max(maxX, from.x, to.x);
            maxY = Math.max(maxY, from.y, to.y);
        }
        for (const { x, y, bluePin } of questSpots.values()) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, bluePin ? y + 1 : y);
        }
        return { minX, maxX, minY, maxY, marked, x: (minX + maxX) / 2, y: (minY + maxY) / 2,
            cols: maxX - minX + 1, rows: maxY - minY + 1 };
    }

    // Walk only the connected steps around the player. Distant destinations
    // never inflate this extent, even if several jumps are in the saved trail.
    function localView(canvas) {
        const { x, y } = playerPosition;
        let left = x, right = x, bottom = y, top = y;
        const current = trail.get(`${x},${y}`);
        const area = new Set(current ? [current] : []);
        for (const point of area) {
            left = Math.min(left, point.x);
            right = Math.max(right, point.x);
            bottom = Math.min(bottom, point.y);
            top = Math.max(top, point.y);
            for (let dx = -1; dx <= 1; dx++) {
                for (let dy = -1; dy <= 1; dy++) {
                    const i = point.x + dx, j = point.y + dy;
                    if (Math.abs(i - x) > 24 || Math.abs(j - y) > 14) continue;
                    const next = trail.get(`${i},${j}`);
                    if (next) area.add(next);
                }
            }
        }
        // Include the five visible tiles on each side of every visited tile.
        return {
            x: (left + right) / 2,
            y: (bottom + top) / 2,
            scale: Math.min((canvas.width - 32) / (right - left + 11), (canvas.height - 32) / (top - bottom + 11))
        };
    }

    function linkColor(index) {
        return `hsl(${(177 + index * 137.508) % 360} 95% 69%)`;
    }

    function renderLinks(panel) {
        panel.querySelector(".ctTeleports").hidden = !teleports.length;
        const list = panel.querySelector(".ctLinks");
        // Keep the list's scroll position and keyboard focus during movement.
        const coords = p => `${p.x}, ${p.y}`;
        teleports.forEach(({ from, to, bothWays }, i) => {
            let button = list.children[i];
            if (!button) {
                button = createElement("button", { type: "button", "data-link": i });
                button.innerHTML = "<b></b><span></span>";
                button.firstChild.textContent = i + 1;
                button.style.setProperty("--link-color", linkColor(i));
                list.append(button);
            }
            const text = `${coords(from)} ${bothWays ? "↔" : "→"} ${coords(to)}`;
            if (button.lastChild.textContent !== text) button.lastChild.textContent = text;
            button.setAttribute("aria-pressed", String(trailView.selected === i));
        });
        while (list.children.length > teleports.length) list.lastChild.remove();
    }

    function renderTrail(panel) {
        if (!panel?.open) return;
        const right = panel.closest(".hardyCTBox").getBoundingClientRect().right;
        panel.classList.toggle("ctSide", document.documentElement.clientWidth - right >= 340);
        const canvas = panel.querySelector("canvas");
        const events = panel.querySelector(".ctTrailEvents");
        events.replaceChildren();
        renderQuests(panel);
        renderLinks(panel);
        const stats = panel.querySelector(".ctTrailStats");
        if (!trail.size) {
            canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
            stats.textContent = "Waiting for a map position";
            return;
        }
        const v = trailView;
        const bounds = v.bounds = trailExtent();
        v.fit = Math.min(30, (canvas.width - 32) / bounds.cols, (canvas.height - 32) / bounds.rows);
        if (v.mode === "follow" && playerPosition) {
            v.x = playerPosition.x;
            v.y = playerPosition.y;
            v.scale = v.followScale ?? (terrain.size ? (canvas.height - 32) / 11 : 30);
        } else if (v.mode === "local" && playerPosition) {
            Object.assign(v, localView(canvas));
        } else if (v.mode !== "manual") {
            v.x = bounds.x;
            v.y = bounds.y;
            v.scale = v.fit;
        }
        paintView(panel);
        for (const point of bounds.marked) {
            const row = document.createElement("p");
            const name = point.event.replace(/^game(?=[A-Z])/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
            row.textContent = `${name} · ${point.x}, ${point.y}`;
            events.append(row);
        }
        const count = bounds.marked.length;
        stats.textContent = `${trail.size} visited · ${count} event tile${count === 1 ? "" : "s"}`;
        if (!count) events.textContent = "No events recorded on this map yet.";
    }

    function paintView(panel) {
        const canvas = panel.querySelector("canvas");
        const v = trailView, b = v.bounds;
        const pad = 80 / v.scale;
        v.x = Math.max(b.minX - pad, Math.min(b.maxX + pad, v.x));
        v.y = Math.max(b.minY - pad, Math.min(b.maxY + pad, v.y));
        panel.querySelector(".ctFollow").checked = v.mode === "follow";
        panel.querySelector(".ctLocal").setAttribute("aria-pressed", String(v.mode === "local"));
        panel.querySelector(".ctFit").setAttribute("aria-pressed", String(v.mode === "fit"));
        panel.querySelector(".ctTrailLegend").classList.toggle("ctZoomedOut", v.scale < 16);
        drawTrail(canvas, v, b.marked);
    }

    async function exportTrail(panel) {
        const status = panel.querySelector('[role="status"]');
        const markers = panel.querySelector(".ctMarkers").checked;
        if (!trail.size || (!markers && !terrain.size)) {
            status.textContent = "Waiting for map scenery.";
            return;
        }
        try {
            const b = trailExtent();
            const scale = Math.min(terrainPixels, 4096 / Math.max(b.cols, b.rows));
            const canvas = document.createElement("canvas");
            canvas.width = Math.ceil(b.cols * scale);
            canvas.height = Math.ceil(b.rows * scale);
            drawTrail(canvas, { x: b.x, y: b.y, scale }, markers ? b.marked : null);
            const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
            const link = document.createElement("a");
            link.href = URL.createObjectURL(blob);
            link.download = `christmas-town-${markers ? "trail" : "scenery"}.png`;
            link.click();
            setTimeout(() => URL.revokeObjectURL(link.href), 30000);
            status.textContent = "";
        } catch {
            status.textContent = "The browser couldn't export this map.";
        }
    }

    function drawTrail(canvas, { x, y, scale, selected }, marked) {
        const ctx = canvas.getContext("2d");
        const { width, height } = canvas;
        ctx.fillStyle = "#0a1725";
        ctx.fillRect(0, 0, width, height);
        const originX = width / 2 - x * scale;
        const originY = height / 2 + y * scale;
        function draw({ x, y }, size, color) {
            ctx.fillStyle = color;
            ctx.fillRect(originX + x * scale - size / 2, originY - y * scale - size / 2, size, size);
        }
        for (const { canvas: image, col, row } of terrain.values()) {
            const edge = v => Math.round(v - .5 * scale);
            const left = edge(originX + col * scale), top = edge(originY + row * scale);
            const right = edge(originX + (col + chunkTiles) * scale);
            const bottom = edge(originY + (row + chunkTiles) * scale);
            ctx.drawImage(image, left, top, right - left, bottom - top);
        }
        if (!marked) return;
        for (const point of trail.values()) draw(point, Math.max(2, scale - 2), terrain.size ? "#147fdb99" : "#4188bf");
        for (const point of marked) draw(point, Math.max(12, scale - 2), "#ffd166");
        for (const spot of questSpots.values()) {
            draw(spot, Math.max(10, scale - 2), "#ff83cb");
            if (spot.checked) draw(spot, Math.max(5, scale * .65), "#142334");
        }
        for (const { x, y, bluePin } of questSpots.values()) {
            if (!bluePin) continue;
            ctx.beginPath();
            ctx.arc(originX + x * scale, originY - (y + 1) * scale, Math.max(4, scale * .29), 0, Math.PI * 2);
            ctx.fillStyle = "#60d2fd";
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "#fff";
            ctx.stroke();
        }
        if (questRoute && canvas.isConnected) draw(questRoute.goal, Math.max(8, scale * .55), "#ffe245");
        const playerSize = Math.max(8, scale * 0.55);
        if (playerPosition && terrain.size) draw(playerPosition, playerSize + 3, "#0a1725");
        // Keep direction markers inside their source tile. Hide them at low zoom.
        if (scale >= 16) {
            for (const { x, y, blocked } of trail.values()) {
                blocked?.forEach((wall, i) => {
                    if (wall === null) return;
                    const dx = Math.round(Math.sin(i * Math.PI / 4));
                    const dy = Math.round(Math.cos(i * Math.PI / 4));
                    draw({ x: x + dx * .38, y: y + dy * .38 }, scale * .16, wall ? "#ff786b" : "#91efd2");
                });
            }
        }
        if (teleports.length) drawTeleports(ctx, originX, originY, scale, selected);
        if (playerPosition) draw(playerPosition, playerSize, "#fff");
    }

    function drawTeleports(ctx, ox, oy, scale, selected) {
        ctx.save();
        ctx.font = "bold 13px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const occupied = [];
        if (playerPosition) occupied.push([ox + playerPosition.x * scale, oy - playerPosition.y * scale]);
        // Nearby endpoints can occupy the same pixel on the overview. Move
        // their labels aside and draw a short stem to the actual position.
        function label(cx, cy, color) {
            const clampX = x => Math.max(12, Math.min(ctx.canvas.width - 12, x));
            const clampY = y => Math.max(12, Math.min(ctx.canvas.height - 12, y));
            for (const [dx, dy] of [[0, 0], [0, -23], [0, 23], [-23, 0], [23, 0],
                [-23, -23], [23, -23], [-23, 23], [23, 23]]) {
                const x = clampX(cx + dx), y = clampY(cy + dy);
                if (occupied.some(([a, b]) => Math.abs(a - x) < 21 && Math.abs(b - y) < 21)) continue;
                occupied.push([x, y]);
                if (dx || dy) {
                    ctx.beginPath();
                    ctx.moveTo(cx, cy);
                    ctx.lineTo(x, y);
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 2;
                    ctx.stroke();
                }
                return [x, y];
            }
            return [clampX(cx), clampY(cy)];
        }
        function pair({ from, to }, i) {
            const color = linkColor(i);
            ctx.globalAlpha = selected == null || selected === i ? 1 : 0.45;
            if (selected === i) {
                ctx.beginPath();
                ctx.moveTo(ox + from.x * scale, oy - from.y * scale);
                ctx.lineTo(ox + to.x * scale, oy - to.y * scale);
                ctx.lineWidth = 3;
                ctx.strokeStyle = color;
                ctx.setLineDash([7, 5]);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            for (const point of [from, to]) {
                const cx = ox + point.x * scale, cy = oy - point.y * scale;
                if (cx < 0 || cx > ctx.canvas.width || cy < 0 || cy > ctx.canvas.height) continue;
                const [x, y] = label(cx, cy, color);
                ctx.fillStyle = color;
                ctx.strokeStyle = "#091622";
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(x, y, 10, 0, 2 * Math.PI);
                ctx.fill();
                ctx.stroke();
                ctx.fillStyle = "#091622";
                ctx.fillText(i + 1, x, y + 0.5, 17);
            }
        }
        teleports.forEach((link, i) => { if (i !== selected) pair(link, i); });
        if (teleports[selected]) pair(teleports[selected], selected);
        ctx.restore();
    }

    function handleMinigame(body, data) {
        if (body?.gameType === "gameCombinationChest") {
            handleChest(body, data);
            return;
        }
        if (data.finished) {
            gameHelper.stop();
            return;
        }
        if (body?.action === "start") {
            gameHelper.stop();
            mapGuide?.remove();
            guideTarget = null;
            const gameType = body.gameType;
            if (gameType === "gameWordFixer" && saved.checkbox.word_fixer === "yes" && typeof data.progress?.word === "string") {
                gameHelper.state = "Word Fixer";
                wordFixer = { observer: new MutationObserver(updateWordBoard) };
                document.addEventListener("keydown", focusWordTile);
                document.addEventListener("pointerup", rememberDrop, true);
            } else if (!document.querySelector(".ct-wrap")) {
                return;
            } else if (gameType === "gameHangman" && saved.checkbox.hangman === "yes" && Array.isArray(data.progress?.words)) {
                startHangman(data.progress.words);
                return;
            } else if (gameType === "gameTypocalypse" && saved.checkbox.typoGame === "yes") {
                gameHelper.state = "Typocalypse";
                gameHelper.start();
                gameHelper.gameTypocalypseStart();
            } else if (gameType === "gameGarlandAssemble" && saved.checkbox.garland === "yes") {
                gameHelper.state = "Garland Assemble";
                gameHelper.start();
                garlandStart = setTimeout(() => gameHelper.garlandAssembleSolve(data), 500);
            }
        }
        if (wordFixer && body?.action === "leave") {
            gameHelper.stop();
        } else if (wordFixer && typeof data.progress?.word === "string") {
            clearWordMarks();
            wordFixer.answer = fixerWords.get(wordKey(data.progress.word));
            renderWordFixer();
        } else if (hangman && body?.gameType === "gameHangman") {
            updateHangman(body, data);
        }
    }
    ///////////////////functions/////////////////////
    function ctHelperGetInfo(link) {
        let type = "items";
        const categories = ["/keys/", "/chests/", "/combinationChest/"];
        for (const category of categories) {
            if (link.indexOf(category) !== -1) {
                const typetxt = category.replace(/\//g, "");
                if (typetxt === "combinationChest") type = "combo_chest";
                else if (typetxt === "keys") type = "chest_keys";
                else if (typetxt === "chests") type = "chests";
                break;
            }
        }
        let name, index;
        switch (type) {
            case "chest_keys":
                if (link.includes("bronze")) name = "Bronze Key";
                else if (link.includes("gold")) name = "Golden Key";
                else if (link.includes("silver")) name = "Silver Key";
                else name = "Key";
                break;
            case "chests":
                if (link.includes("1.gif")) { name = "Gold Chest"; index = 0; }
                else if (link.includes("2.gif")) { name = "Silver Chest"; index = 1; }
                else if (link.includes("3.gif")) { name = "Bronze Chest"; index = 3; }
                else { name = "Chest"; index = 4; }
                break;
            case "combo_chest":
                name = "Combination Chest";
                index = 2;
                break;
            default:
                name = "Mystery Gift";
        }
        return { type, name, index };
    }
    function directionText({ dx, dy }) {
        if (!dx && !dy) return "Here";
        const parts = [];
        if (dx) parts.push(`${Math.abs(dx)} ${dx > 0 ? "right" : "left"}`);
        if (dy) parts.push(`${Math.abs(dy)} ${dy > 0 ? "up" : "down"}`);
        return parts.join(" · ");
    }

    function makeArrow() {
        const arrow = createElement("span", { class: "ctGuideArrow", "aria-hidden": "true" });
        arrow.innerHTML = `<svg viewBox="0 0 32 32" fill="currentColor" stroke-linejoin="round">
            <path d="M16 2 29 28 16 22 3 28Z" stroke="#142032" stroke-width="2.5"/>
        </svg>`;
        return arrow;
    }

    function pointArrow(arrow, target) {
        // The SVG points up at zero. Torn's positive Y is north; CSS rotates clockwise.
        arrow.style.setProperty("--ct-angle", `${Math.atan2(target.dx, target.dy)}rad`);
        arrow.classList.toggle("ctArrived", target.distance === 0);
    }

    function placeMapGuide(root) {
        if (!root || !guideTarget || !playerPosition) {
            mapGuide?.remove();
            return;
        }
        const layer = root.querySelector(".items-layer");
        const tile = layer?.querySelector(".ct-item");
        const viewport = root.querySelector(".map-overview");
        const map = viewport || root.querySelector(".ct-wrap") || root.closest(".ct-wrap");
        if (!map && !tile) {
            mapGuide?.remove();
            return;
        }
        if (!mapGuide) {
            mapGuide = makeArrow();
            mapGuide.classList.add("ctMapGuide");
        }
        pointArrow(mapGuide, guideTarget);

        // Use Torn's tile plane so the pointer follows map zoom and scrolling. Only
        // use the plane when its coordinates agree with a find from the response.
        const cell = parseFloat(tile?.style.width) || 30;
        const x = Math.round(parseFloat(tile?.style.left) / cell);
        const y = Math.round(-parseFloat(tile?.style.top) / cell);
        const aligned = tile && nearby.some(item => Number(item.position.x) === x && Number(item.position.y) === y);
        const parent = aligned ? layer : map;
        if (!parent) {
            mapGuide.remove();
            return;
        }
        if (mapGuide.parentNode !== parent) parent.append(mapGuide);
        mapGuide.classList.toggle("ctCompass", !aligned && !viewport);
        if (!aligned && getComputedStyle(map).position === "static") map.classList.add("ctGuideHost");
        const radius = Math.min(1.15, guideTarget.distance * 0.6) * cell;
        mapGuide.style.setProperty("--ct-radius", aligned || viewport ? `${radius}px` : "0px");
        const fallback = viewport ? "50%" : "30px";
        mapGuide.style.left = aligned ? `${(Number(playerPosition.x) + 0.5) * cell}px` : fallback;
        mapGuide.style.top = aligned ? `${(0.5 - Number(playerPosition.y)) * cell}px` : fallback;
    }

    function renderMap() {
        const box = document.querySelector(".hardyCTBox");
        if (!box) return; // Replayed on mount, even if initMap arrived before the DOM.
        box.hidden = /mapeditor|parametereditor|mymaps/.test(location.href);
        if (box.hidden) {
            guideTarget = null;
            mapGuide?.remove();
            return;
        }
        const items = [], chests = [];
        for (const { image, position } of nearby) {
            const info = ctHelperGetInfo(image.url);
            const list = info.index === undefined ? items : chests;
            const dx = position.x - playerPosition?.x;
            const dy = position.y - playerPosition?.y;
            const distance = Math.hypot(dx, dy);
            const key = `${info.name}:${position.x}:${position.y}`;
            list.push({ ...info, position, key, dx, dy, distance: Number.isFinite(distance) ? distance : Infinity });
        }
        items.sort((a, b) => a.distance - b.distance);
        chests.sort((a, b) => a.index - b.index || a.distance - b.distance);
        const targets = [...items, ...chests].filter(target => Number.isFinite(target.distance));
        guideTarget = targets.find(target => target.key === pinnedTarget);
        if (!guideTarget) {
            pinnedTarget = null;
            guideTarget = targets.sort((a, b) => a.distance - b.distance)[0];
        }
        questRoute = findQuestRoute();
        if (questRoute) guideTarget = questRoute;
        placeMapGuide(document.querySelector("#christmastownroot"));
        function showList(selector, title, list) {
            const node = box.querySelector(selector);
            node.querySelector("label").textContent = `${title} (${list.length})`;
            node.querySelector(".content").replaceChildren(...list.map(target => {
                const { name, position, key, distance } = target;
                const text = `${name} at ${position.x}, ${position.y}`;
                if (!Number.isFinite(distance)) {
                    const line = document.createElement("p");
                    line.textContent = text;
                    return line;
                }
                const line = createElement("button", {
                    class: "ctGuideRow", type: "button", "aria-pressed": String(key === pinnedTarget),
                    title: `${text} — ${key === pinnedTarget ? "Unpin and follow the nearest find" : "Point the map arrow at this find"}`
                });
                line.classList.toggle("ctFollowing", target === guideTarget);
                const arrow = makeArrow();
                pointArrow(arrow, target);
                const details = document.createElement("span");
                const direction = document.createElement("strong");
                direction.textContent = directionText(target) + (key === pinnedTarget ? " · Pinned" : "");
                const coordinates = createElement("span", { class: "ctCoordinates" });
                coordinates.textContent = ` at ${position.x}, ${position.y}`;
                details.append(name, coordinates, direction);
                line.append(arrow, details);
                line.addEventListener("click", () => {
                    questTarget = null;
                    pinnedTarget = key === pinnedTarget ? null : key;
                    renderMap();
                });
                return line;
            }));
        }
        showList(".hardyNearbyItems", "Nearby Items", items);
        showList(".hardyNearbyChests", "Nearby Chests", chests);
        renderTrail(box.querySelector(".ctTrail"));
        showBonuses(box);
    }

    function observeMap(root) {
        let pending = false;
        let sceneryLayer;
        const sceneryObserver = new MutationObserver(scheduleTerrain);
        const imageReady = event => {
            if (event.target.matches?.(".objects-layer .ct-object img")) scheduleTerrain();
        };
        root.addEventListener("load", imageReady, true);
        root.addEventListener("error", imageReady, true);
        function refresh() {
            pending = false;
            if (!trailStart && !trailMapId) {
                const { map, position } = renderedProps(".ct-wrap") || {};
                if (map?.id && position) {
                    playerPosition ??= position;
                    const objects = renderedProps(".objects-layer")?.objects;
                    trackTrail({ map, position: playerPosition, objects }, "initMap");
                    scheduleTerrain();
                }
            }
            const layer = root.querySelector(".map-overview .objects-layer");
            if (sceneryLayer !== layer) {
                sceneryObserver.disconnect();
                sceneryLayer = layer;
                if (layer) {
                    sceneryObserver.observe(layer, { childList: true, subtree: true, attributeFilter: ["src", "style", "class"] });
                    const world = layer.closest(".world");
                    if (world) sceneryObserver.observe(world, { attributeFilter: ["style"] });
                    scheduleTerrain();
                }
            }
            const element = root.querySelector("div[class^='appCTContainer']");
            if (element && !element.querySelector(".hardyCTBox")) {
                const newBox = createElement("div", { 'class': 'hardyCTBox' });
                newBox.innerHTML = `<div class="hardyCTHeader">Christmas Town Helper</div>
                    <div class="hardyCTContent">
                        <div class="ctToolbar">
                            <div class="ctBonuses ctHelperSuccess">
                                <span class="ctHelperSpawnRate">Spawn —</span>
                                <span class="ctHelperSpeedRate">Speed —</span>
                            </div>
                            <button class="ctRecordLink" type="button" aria-label="Christmas Town Helper preferences">⚙︎</button>
                        </div>
                        <div class="nearby-items-chests">
                            <div class="hardyNearbyItems"><label>Nearby Items (0)</label><div class="content"></div></div>
                            <div class="hardyNearbyChests"><label>Nearby Chests (0)</label><div class="content"></div></div>
                        </div>
                    </div>`;
                element.insertBefore(newBox, element.children[1] ?? null);
                newBox.querySelector(".ctRecordLink").addEventListener("click", createPreferencesBox);
                addTrailPanel(newBox);
                renderMap();
            } else if (!latestInventory) showBonuses(root.querySelector(".hardyCTBox"));
            highlightItems(root);
            highlightNPC(root);
            placeMapGuide(root);
            if (chest && !document.querySelector(".ctHelperGameBox")) renderChest();
            if (wordFixer) {
                if (!document.querySelector(".ctFixPanel")) renderWordFixer();
                else updateWordBoard();
            }
            if (hangman) {
                if (!document.querySelector(".ctHelperGameBox")) renderHangman();
                else updateHangmanBoard();
            }
        }
        // Torn can replace map nodes after its fetch handler has already run.
        const observer = new MutationObserver(changes => {
            if (pending || changes.every(change => change.target.closest(".hardyCTBox, .ctHelperGameBox"))) return;
            pending = true;
            requestAnimationFrame(refresh);
        });
        observer.observe(root, { childList: true, subtree: true, attributeFilter: ["src", "fill"] });
        window.addEventListener("hashchange", renderMap);
        window.addEventListener("resize", () => renderTrail(root.querySelector(".ctTrail")));
        refresh();
    }
    function highlightItems(root) {
        const items = root.querySelectorAll(".items-layer .ct-item");
        const obj = { "Mystery Gift": "items", "Gold Chest": "gold_chest", "Silver Chest": "silver_chest", "Bronze Chest": "bronze_chest", "Combination Chest": "combo_chest", "Golden Key": "chest_keys", "Silver Key": "chest_keys", "Bronze Key": "chest_keys" };
        for (const item of items) {
            const link = item.querySelector("img")?.getAttribute("src");
            const key = link && obj[ctHelperGetInfo(link).name];
            if (key && saved.checkbox[key] === "yes") {
                item.dataset.ctHighlight = key;
            } else delete item.dataset.ctHighlight;
        }
    }
    function highlighter_css() {
        // Torn positions a zero-sized NPC anchor at the top left of a 30px sprite.
        // Animate only the ring, leaving the sprite and its click target untouched.
        const colors = ["items", "gold_chest", "combo_chest", "silver_chest", "bronze_chest", "chest_keys"]
            .map(key => `.ct-item[data-ct-highlight="${key}"] { --ct-ring: ${saved.color[`color_${key}`]}; }`);
        GM_addStyle(`${colors.join("\n")}
            .ct-user[npctype="santa"] { --ct-ring: ${saved.color.color_highlight_santa}; }
            .ct-user[npctype="other"] { --ct-ring: ${saved.color.color_highlight_npc}; }
            .ct-user[npctype]::before, .items-layer .ct-item[data-ct-highlight]::after {
                content: ""; position: absolute; inset: 0; pointer-events: none;
                box-sizing: border-box; border: 3px solid var(--ct-ring); border-radius: 50%;
                box-shadow: inset 0 0 0 1px #152536ba; z-index: 1;
                animation: 1.5s ease-in-out infinite ct-helper-pulse;
            }
            .ct-user[npctype]::before { width: 30px; height: 30px; }
            @keyframes ct-helper-pulse { 50% { opacity: .65; transform: scale(.88); } }`);
    }

    function highlightNPC(root) {
        const npcList = root.querySelectorAll(".ct-user.npc");
        for (const npc of npcList) {
            const fill = npc.querySelector("svg")?.getAttribute("fill");
            const santa = fill?.toUpperCase() === "#FA5B27";
            if (fill && saved.checkbox[santa ? "highlight_santa" : "highlight_npc"] === "yes") {
                npc.setAttribute("npctype", santa ? "santa" : "other");
            } else npc.removeAttribute("npctype");
        }
    }
    /// pre-made functions
    function whenAvailable(selector, callback) {
        const match = document.querySelector(selector);
        if (match) return callback(match);
        const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
                observer.disconnect();
                clearTimeout(timeout);
                callback(element);
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        const timeout = setTimeout(() => observer.disconnect(), 60000);
    }
    function createElement(tagName, attributes) {
        const element = document.createElement(tagName);
        for (const key in attributes) {
            element.setAttribute(key, attributes[key]);
        }
        return element;
    }
    function createStorage() {
        let prefs;
        try {
            prefs = JSON.parse(GM_getValue("cthelper_hardy_prefs", "{}"));
        } catch {
            console.warn("CT Helper: unreadable preferences, using defaults.");
        }
        saved = { checkbox: {}, color: {} };
        for (const [key, option] of Object.entries(options.checkbox)) {
            const value = prefs?.checkbox?.[key];
            saved.checkbox[key] = ["yes", "no"].includes(value) ? value : option.def;
            if (option.color) {
                const color = prefs?.color?.[`color_${key}`];
                saved.color[`color_${key}`] = /^#[0-9a-f]{6}$/i.test(color) ? color : option.color;
            }
        }
        chirp_sound.getLast();
    }

    function gamesHelper_css() {
        //christmas wreath
        if (saved.checkbox["wreath"] === "yes") {
            GM_addStyle(`img[alt='christmas wreath'] {display: none;}`);
        }
        //snowball shooter
        if (saved.checkbox["snowball_shooter"] === "yes") {
            GM_addStyle(`div[class^='moving-block'] img[alt^='santa'] {display: none;}`);
        }
        //santa clawz
        if (saved.checkbox["santa_clawz"] === "yes") {
            const prefix = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAMAAABHPGVmAAA";
            const variants = `
                DAFBMVEUAAADuy DAFBMVEUAAADu4 DAFBMVEUAAADms DAFBMVEUAAADjr DAFBMVEUAAADj4 DAFBMVEUAAADSx
                DAFBMVEUAAADPy DAFBMVEUAAADOx DAFBMVEUAAADLx DAFBMVEUAAADKq DAFBMVEUAAADCS DAFBMVEUAAAD03
                DAFBMVEUAAACun DAFBMVEUAAACnk DAFBMVEUAAACmg DAFBMVEUAAACSe DAFBMVEUAAACGL DAFBMVEUAAAC1U
                DAFBMVEUAAAC0w DAFBMVEUAAAByX DAFBMVEUAAABsX DAFBMVEUAAAB7g CzVBMVEUAAACTM C9FBMVEUAAADlw
                C9FBMVEUAAAD67 C9FBMVEUAAACnR C91BMVEUAAADy2 C91BMVEUAAADrw C91BMVEUAAADlt C91BMVEUAAADl5
                C91BMVEUAAADgp C91BMVEUAAADgo C91BMVEUAAADak C91BMVEUAAADKx C91BMVEUAAADJn C91BMVEUAAAD9+
                C91BMVEUAAAD57 C91BMVEUAAAD16 C91BMVEUAAAClR C91BMVEUAAACdN C91BMVEUAAAC0R C91BMVEUAAABxW
                C8VBMVEUAAADKe C8VBMVEUAAADKc C7lBMVEUAAACXN C/VBMVEUAAADy1 C/VBMVEUAAADw7 C/VBMVEUAAADvz
                C/VBMVEUAAADu6 C/VBMVEUAAADsx C/VBMVEUAAADrx C/VBMVEUAAADr1 C/VBMVEUAAADpv C/VBMVEUAAADnt
                C/VBMVEUAAADe6 C/VBMVEUAAADc2 C/VBMVEUAAADVg C/VBMVEUAAADOv C/VBMVEUAAADLh C/VBMVEUAAADFV
                C/VBMVEUAAADEx C/VBMVEUAAAD68 C/VBMVEUAAAD28 C/VBMVEUAAACup C/VBMVEUAAACQN C/VBMVEUAAAC0p
                C/VBMVEUAAAC0l C/VBMVEUAAABsX C/VBMVEUAAABpe C/VBMVEUAAAB2V C/VBMVEUAAAB/e C+lBMVEUAAADy1
                C+lBMVEUAAADt5 C+lBMVEUAAADj4 C+lBMVEUAAADf0 C+lBMVEUAAADcr C+lBMVEUAAADal C+lBMVEUAAADLv
                C+lBMVEUAAADJx C+lBMVEUAAAD9+ C+lBMVEUAAACnl C+lBMVEUAAACWM C+lBMVEUAAACMh C+lBMVEUAAAC+Y
            `.trim().split(/\s+/);
            const selectors = variants.map(id => `[class^='cell'] img[src^='${prefix}${id}']`);
            GM_addStyle(`${selectors.join(", ")} {display: none;}`);
        }
        GM_addStyle(`div[ct_garland_clicks="num_1"], div[ct_garland_clicks="num_2"], div[ct_garland_clicks="num_3"] {
            background-color: yellow;
            }`);
    }
    function savePrefs() {
        GM_setValue("cthelper_hardy_prefs", JSON.stringify(saved));
    }
    function createPreferencesBox() {
        const id = "hardy_pref_box_q-links";
        const prefBox = document.getElementById(id);
        if (!prefBox) {
            const box = createElement("div", { id, class: "hardy_modal_dialog" });
            box.innerHTML = `<div class="hardy_modal"><div class="hardy_modal_header"><label>Christmas Town Helper Preferences</label></div><div style="text-align: right;"><button class="hardy_modal_close">Close</button></div><div style="overflow: auto;"><div class="hardy_modal_content"></div><div class="hardy_modal_msg"></div></div></div>`;
            box.querySelector(".hardy_modal_close").addEventListener("click", () => {
                box.remove();
            });
            let html = `<p>Highlighter</p>`;
            const checkboxes = saved.checkbox;
            for (const checkbox in checkboxes) {
                const info = options.checkbox[checkbox].name;
                const color = options.checkbox[checkbox].color;
                html += `<label for="ct_${checkbox}">${info}: </label>${color ? `<input type="color" aria-label="${info} color" name="color_${checkbox}" value="${saved.color[`color_${checkbox}`]}">` : ''}<input type="checkbox" id="ct_${checkbox}" name="${checkbox}" ${checkboxes[checkbox] === "yes" ? "checked" : ""}><br>`;
            }
            html += `<button class="hardy-save-prefs">Save</button> <button class="hardy-ct-itemstable">Items Table</button>`;
            box.querySelector(".hardy_modal_content").innerHTML = html;
            const firstgameHelperLabel = box.querySelector('input[name="wreath"]').previousSibling;
            const p = createElement("p", {});
            p.innerText = "Games Helper"
            firstgameHelperLabel.parentNode.insertBefore(p, firstgameHelperLabel);
            const chirpAlertLabel = box.querySelector('input[name="chirp_alert_ct"]').previousSibling;
            const pElement = createElement("p", {});
            pElement.innerText = "Miscellaneous";
            chirpAlertLabel.parentNode.insertBefore(pElement, chirpAlertLabel);
            document.body.insertBefore(box, document.body.firstChild);
            box.querySelector(".hardy-save-prefs").addEventListener("click", () => {
                for (const input of box.querySelectorAll("input")) {
                    if (input.type === "checkbox") saved.checkbox[input.name] = input.checked ? "yes" : "no";
                    if (input.type === "color") saved.color[input.name] = input.value;
                }
                savePrefs();
                box.querySelector(".hardy_modal_msg").textContent = "Preferences saved. Refresh to apply all changes.";
            });
            box.querySelector(".hardy-ct-itemstable").addEventListener("click", () => {
                window.location.href = "https://www.torn.com/christmas_town.php#/page=ctitemsFound";
                window.location.reload();
            });
        }
    }
    //garland assemble utilities

    function calculateClicks(originalGrid, solutionGrid) {
        let a = 0;
        let b = 0;
        const array = [];
        for (let i = 0; i < 25; i++) {
            let clicks = 0;
            const orig_cell = originalGrid.tails[a][b];
            const sol_cell = solutionGrid.tails[a][b];
            if (orig_cell !== null && sol_cell !== null) {
                const img = orig_cell.imageName;
                if (!img.includes("cross")) {
                    const orig_rot = normaliseRotationValue(orig_cell.rotation, img);
                    const sol_rot = normaliseRotationValue(sol_cell.rotation, img);
                    if (orig_rot !== sol_rot) {
                        if (img.includes("straight")) {
                            clicks += 1;
                        } else if (img.includes("angle")) {
                            if (orig_rot > sol_rot) {
                                clicks += ((360 - orig_rot) / 90) + (sol_rot / 90)
                            } else {
                                clicks += (sol_rot - orig_rot) / 90;
                            }
                        }
                    }
                }
            }
            if (clicks > 0) {
                array.push([a, b, clicks]);
            }
            b += 1;
            if (b === 5) {
                b = 0;
                a += 1;
            }
        }
        return array;
    }
    function normaliseRotationValue(rotation, img) {
        let rot = rotation;
        if (rot >= 360) {
            while (rot >= 360) {
                rot -= 360;
            }
        }
        if (img.includes("straight")) {
            if (rot === 0 || rot === 180) {
                rot = 0;
            } else if (rot === 270 || rot === 90) {
                rot = 90;
            }
        } else if (img.includes("angle")) {
            if (rot === 0) {
                rot = 360;
            }
        }
        return rot;
    }

    function garlandColor(clicks, retries = 20) {
        const rows = document.querySelectorAll('div[class^="ctMiniGameWrapper"] div[class^="fixedSizeBoard"] div[class^="tileRow"]');
        const tiles = Array.from(rows, row => row.querySelectorAll('div[class^="tile"]'));
        if (tiles.length !== 5 || tiles.some(row => row.length !== 5)) {
            if (retries > 0) garlandStart = setTimeout(() => garlandColor(clicks, retries - 1), 250);
            else {
                gameHelper.html = '<label class="ctHelperError">Could not locate the Garland tiles.</label>';
                gameHelper.update();
            }
            return;
        }
        garlandEvents = new AbortController();
        for (const [x, y, num] of clicks) {
            const cell = tiles[x][y];
            let remaining = num;
            cell.setAttribute("ct_garland_clicks", `num_${remaining}`);
            cell.addEventListener("click", () => {
                if (remaining > 0) cell.setAttribute("ct_garland_clicks", `num_${--remaining}`);
            }, { signal: garlandEvents.signal });
        }
    }
    function getRecordedPrizes() {
        try {
            const data = JSON.parse(localStorage.getItem("ctHelperFound") ?? '{"items":{}}');
            if (data?.items && typeof data.items === "object" && !Array.isArray(data.items)) return data;
        } catch {
            // Preserve unreadable finds so the user can recover them.
        }
        console.warn("CT Helper: could not read ctHelperFound.");
        return null;
    }
    function setRecordPrizes(obj) {
        try {
            localStorage.setItem("ctHelperFound", JSON.stringify(obj));
            return true;
        } catch {
            console.warn("CT Helper: could not save finds. Check browser storage.");
            return false;
        }
    }

    function createItemsTable() {
        whenAvailable(".content-wrapper", wrapper => {
            if (document.querySelector('.hardyCTBox2')) return;

            const container = document.createElement('div');
            container.className = 'hardyCTBox2';
            container.innerHTML = '<div class="hardyCTTable" style="overflow-x:auto;"></div><button id="hardyctHelperdelete">Delete Finds</button><button id="go_to_ct">Go back to Christmas Town</button><div class="hardyCTtextBox"></div>';
            wrapper.appendChild(container);
            container.addEventListener('click', handleButtonClick);
            populateItemTable();

            function handleButtonClick(e) {
                const { id } = e.target;

                if (id === 'hardyctHelperdelete') {
                    updateTextBox(
                        `<p>Are you sure you want to delete the finds data?</p>
                     <button id="hardyCTConfirmDelete">Yes</button>
                     <button id="hardyCTNoDelete">No</button>`
                    );
                } else if (id === 'hardyCTConfirmDelete') {
                    clearSavedData();
                } else if (id === 'hardyCTNoDelete') {
                    updateTextBox('');
                } else if (id === 'go_to_ct') {
                    window.location.href = 'https://www.torn.com/christmas_town.php';
                }
            }

            function updateTextBox(content) {
                const textBox = document.querySelector('.hardyCTtextBox');
                if (textBox) textBox.innerHTML = content;
            }

            function clearSavedData() {
                if (!setRecordPrizes({ items: {} })) return showErrorMessage("Unable to delete finds. Check browser storage.");
                updateTextBox('<label class="ctHelperSuccess">Data deleted!</label>');
                clearTableContent();
            }

            function clearTableContent() {
                const table = document.querySelector('.hardyCTTable');
                if (table) table.innerHTML = '';
            }

            function populateItemTable() {
                const savedData = getRecordedPrizes();
                if (!savedData) return showErrorMessage("Saved finds are unreadable. Recording is paused to preserve them.");
                const entries = Object.entries(savedData.items).filter(([id, count]) =>
                    /^\d+$/.test(id) && Number.isSafeInteger(Number(count)) && Number(count) > 0);
                if (!entries.length) {
                    showErrorMessage("You haven't found any items yet. Try again later!");
                    return;
                }

                displayItemTable(entries, savedData.names ?? {});
            }

            function showErrorMessage(message) {
                document.querySelector('.hardyCTtextBox').innerHTML = `<label class="ctHelperError">${message}</label>`;
            }

            function displayItemTable(entries, names) {
                let count = 0;
                const host = container.querySelector(".hardyCTTable");
                host.innerHTML = `
                <table id="hardyCTTable-items-Found">
                    <thead>
                    <tr><th>Image</th><th>Item</th><th>Amount</th></tr>
                    </thead>
                    <tbody></tbody>
                </table>`;
                const table = host.querySelector("table");
                for (const [id, amount] of entries) {
                    const quantity = Number(amount);
                    count += quantity;
                    const row = table.tBodies[0].insertRow();
                    row.insertCell().append(createElement("img", { src: `/images/items/${id}/medium.png`, alt: "" }));
                    row.insertCell().textContent = names[id] || `Item #${id}`;
                    row.insertCell().textContent = quantity;
                }
                const sorter = new SourTable(table, [0]);
                sorter.addCustomParseFunction(1, name => name);
                sorter.initiate();
                sorter.sort(2, "desc");
                const summary = document.createElement("p");
                summary.textContent = `Number of items: ${count}.`;
                host.append(summary);
            }
        })
    }

    function addStyles() {
        // General
        GM_addStyle(`.ct-user-wrap .user-map:before { display: none; }
.hardyGameBoxContent { background-color: #f2f2f2; border: 1px solid #ccc; border-radius: 0 0 10px 10px; max-height: 150px; margin-bottom: 5px; padding: 10px; }
.ctFixPanel { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; font:14px/24px sans-serif; }
.ctFixPanel strong { font-size:17px; letter-spacing:1px; }
.ctFixHint { white-space:nowrap; min-height:24px; font-size:13px; }
@media (max-width:540px) { .ctFixHint { flex-basis:100%; } }
.ctFixHint b { padding:3px 6px; border-radius:4px; color:#142334; }
.ctFixPanel:has(.ctFixPick)::after { content:"F to focus"; margin-left:auto; font-size:12px; opacity:.85; }
@media (max-width:540px), (pointer:coarse) { .ctFixPanel:has(.ctFixPick)::after { display:none; } }
.ctFixPick { background:#45e3ff; }
.ctFixDrop { background:#ffda62; }
.ct-wrap li[data-ct-fix="pick"] { position:relative; background:#45e3ff !important; color:#09273b !important; border-color:#09273b !important; text-shadow:none !important; box-shadow:0 0 0 2px #45e3ff; }
.ct-wrap ul:not(:has([aria-pressed=true])) > li[data-ct-fix="drop"],
.ct-wrap li[data-ct-fix="slot"] { background:#ffda62 !important; color:#142334 !important; border-color:#142334 !important; text-shadow:none !important; }
.ct-wrap li[data-ct-fix="slot"] { box-shadow:0 0 0 2px #142334, 0 0 0 4px #ffda62; }
/* Point at the letter to pick up. During a drag only the fixed gold target stays marked. */
.ct-wrap ul:not(:has([aria-pressed=true])) > li[data-ct-fix="pick"]::after {
    content:"DRAG"; position:absolute; z-index:2; pointer-events:none; left:50%; bottom:calc(100% + 5px);
    transform:translateX(-50%); width:48px; padding-bottom:11px; background:#09273b; color:#45e3ff;
    font:bold 13px/23px sans-serif; text-align:center; letter-spacing:.4px; border-radius:5px 5px 0 0;
    clip-path:polygon(0 0,100% 0,100% 23px,72% 23px,50% 100%,28% 23px,0 23px);
}
.ctHangman { font:13px/1.5 sans-serif; color:#172431; }
.ctHangmanSummary { display:flex; flex-wrap:wrap; align-items:center; gap:4px 14px; }
.ctHangmanSummary label { display:inline-flex; align-items:center; gap:4px; cursor:pointer; }
.ct-wrap li[data-ct-hangman="hidden"] { visibility:hidden !important; pointer-events:none !important; }
.ct-wrap li[data-ct-hangman="next"] { background:#ffda62 !important; color:#142334 !important; text-shadow:none !important; font-weight:bold; box-shadow:inset 0 0 0 2px #fff1b8; border-radius:5px; }
.ctHangmanNext { display:inline-block; text-align:center; min-width:30px; background:#216657; color:white; font:bold 19px/30px monospace; border-radius:5px; }
.ctHangmanMatches { margin-top:5px; overflow-wrap:anywhere; }
.hardyCTBox { background-color: #f2f2f2; border: 1px solid #ccc; border-radius: 10px; margin-bottom: 5px; }
.hardyCTBox p { margin: 2px 0; }
.hardyCTHeader { background-color: #200505; color: #f2f2f2; padding: 6px; font-size: 1.5em; font-weight: bold; text-align: center; border-radius: 10px 10px 0 0; }
.hardyCTContent { padding: 10px; font-size: 1.2em; position:relative; }
.ctRecordLink { font:22px/24px sans-serif; border:none; padding:0 4px; cursor:pointer; }
.nearby-items-chests { display: flex; justify-content: space-between; margin-top: 6px; }
.hardyNearbyItems, .hardyNearbyChests { background-color: #f9f9f9; padding: 5px; border: 1px solid #ddd; border-radius: 8px; flex: 1;}
.hardyNearbyItems { margin-right: 5px; }
.hardyNearbyChests { margin-left: 5px; }
.hardyNearbyItems label, .hardyNearbyChests label { display: block; text-align: center; font-weight: bold; font-size: 1.1em; }
.hardyNearbyItems .content, .hardyNearbyChests .content { padding: 10px; border-radius: 5px; text-align: left; font-size: 0.9em; line-height: 1.3; overflow-y: auto; max-height: 80px; }
.ctHelperSuccess { color: green; font-weight: bold; }
.ctToolbar { display:flex; align-items:center; padding-left:80px; }
.ctBonuses { display:flex; flex:1; flex-wrap:wrap; justify-content:center; gap:1px 12px; font: bold 12px/16px sans-serif; }
.ctBonuses span { white-space:nowrap; }
.ctTrail { font-size:13px; line-height:1.5; }
.ctTrail summary { cursor:pointer; font-weight:bold; position:absolute; top:8px; left:10px; padding:4px; }
.ctTrail summary:hover { text-decoration:underline; }
.ctTrail.ctSide .ctTrailBody { position:absolute; top:-30px; left:calc(100% + 12px); width:320px; box-sizing:border-box; }
.ctTrailBody { display:flex; flex-wrap:wrap; align-items:center; gap:12px; padding:8px; margin-top:5px; background:#142334; color:#f6fafc; border-radius:7px; }
.ctTrail canvas { flex:1 1 220px; width:100%; min-width:0; max-width:304px; background:#0a1725; border-radius:5px; }
.ctTrail canvas { cursor:grab; touch-action:none; }
.ctTrail canvas:active { cursor:grabbing; }
.ctViewTools { display:flex; align-items:center; flex-wrap:wrap; gap:5px; margin:6px 0; }
.ctViewTools button, .ctQuests button { cursor:pointer; color:#fff; background:#29455e; border:1px solid #507390; border-radius:5px; min-width:30px; padding:5px 8px; font:bold 12px/18px sans-serif; }
.ctTrail button:hover, .ctTrail button:focus-visible { background:#376790; }
.ctViewTools button[aria-pressed=true], .ctQuests button[aria-pressed=true] { background:#216657; border-color:#91efd2; }
.ctQuests { margin:6px 0; border-block:1px solid #395069; padding:5px 0; font:12px/18px sans-serif; }
.ctQuests strong::before { content:""; display:inline-block; width:9px; height:9px; background:#ff83cb; margin-right:4px; }
.ctQuestTools { display:flex; gap:5px; margin-top:4px; }
.ctQuestTools > * { flex:auto; min-width:0; }
.ctQuestTools input { width:45%; padding:3px 5px; background:#0a1725; color:white; border:1px solid #507390; border-radius:5px; }
.ctQuests button:disabled { opacity:.55; cursor:default; }
.ctQuestRoute { color:#ffe245; }
.ctQuestRows { max-height:122px; overflow:auto; }
.ctQuestRows > div { display:flex; align-items:center; gap:4px; margin-top:4px; }
.ctQuestRows button:first-of-type { flex:1; text-align:left; overflow-wrap:anywhere; font-weight:normal; }
.ctQuestRows input { cursor:pointer; accent-color:#ff83cb; }
.ctPinSpot::before { content:""; display:inline-block; width:8px; height:8px; border-radius:50%; background:#60d2fd; border:1px solid white; margin-right:5px; }
.ctTeleports { margin-top:8px; font-size:12px; color:#cbdcea; }
.ctLinks { overflow:auto; max-height:100px; margin-top:3px; }
.ctLinks button { display:flex; align-items:center; gap:7px; text-align:left; width:100%; padding:4px; cursor:pointer; border:1px solid transparent; border-radius:5px; background:#0a1725; color:white; font:12px/16px monospace; }
.ctLinks button:hover, .ctLinks button[aria-pressed=true] { border-color:var(--link-color); }
.ctLinks b { background:var(--link-color); color:#091622; text-align:center; font:bold 12px/22px sans-serif; border-radius:50%; min-width:22px; }
.ctTrailBody > div { flex:1 1 220px; min-width:0; }
.ctTrailBody label { display:inline-flex; gap:4px; margin-left:6px; cursor:pointer; }
.ctTrailLegend { display:flex; flex-wrap:wrap; gap:2px 9px; font-size:12px; }
.ctTrailLegend span::before { content:""; display:inline-block; width:9px; height:9px; margin-right:4px; background:white; }
.ctTrailLegend span:nth-child(2)::before { background:#4188bf; }
.ctTrailLegend span:nth-child(3)::before { background:#ffd166; }
.ctTrailLegend span:nth-child(4)::before { background:#91efd2; }
.ctTrailLegend span:nth-child(5)::before { background:#ff786b; }
.ctTrailLegend.ctZoomedOut span:nth-child(n+4) { display:none; }
.ctTrailEvents { margin-top:6px; max-height:96px; overflow:auto; overflow-wrap:anywhere; color:#cbdcea; }

body.dark-mode .hardyCTHeader { background-color: #191919; }
body.dark-mode .hardyCTBox { background-color: #333; border: 1px solid #444; }
body.dark-mode .hardyCTContent { color: #ddd; }
body.dark-mode .ctRecordLink { color: #f0f0f0; }
body.dark-mode .ctHangman { color:#f4f6fa; }
body.dark-mode .hardyNearbyItems, body.dark-mode .hardyNearbyChests { background-color: #2c2c2c; border: 1px solid #555; color: #ddd; }
body.dark-mode .ctHelperSuccess { color: lightgreen; }
body.dark-mode .hardyGameBoxContent { background-color: #333; }
.hardyCTTypoAnswer { padding: 5px 6px; background-color: #4a9f33; color: white; margin: 5px; border-radius: 5px; }
.hardyCTTypoAnswer:hover, .hardyCTTypoAnswer:focus { color: white; }`);
        //Dialog
        GM_addStyle(`.hardy_modal_dialog { position: fixed; z-index: 10211; padding-top: 6px; left: 0; top: 0; width: 100%; height: 100%; background-color: rgba(0, 0, 0, 0.4); }
.hardy_modal { position: absolute; top: 50%; left: 50%; height: auto; transform: translate(-50%, -50%); background-color: #f2f2f2; width: 40%; border-radius: 0.5rem; overflow: hidden; box-shadow: 0px 4px 10px rgba(0, 0, 0, 0.2); }
.hardy_modal_header { background-color: #000; text-align: center; color: #fff; border-radius: 6px 6px 0 0; padding: 5px; width: 100%; }
.hardy_modal_close { padding: 5px 8px; background-color: #d76767; border-radius: 6px; margin: 5px; border: none; cursor: pointer; font-weight: bold; }
.hardy_modal_content { margin: 4px; display: block; padding: 10px; overflow-y: auto; }
.hardy-save-prefs { background-color: #40d546; color: #000; padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: 1em; font-weight: bold; margin-top: 15px; }
.hardy_modal_msg { margin: 10px; padding: 5px; color: #191919; font-size: 0.9em; text-align: center; }
body.dark-mode .hardy_modal { background-color: #333; }
body.dark-mode .hardy_modal_header { background-color: #191919; }
body.dark-mode .hardy_modal_close { background-color: #d76767; color: #e2dbdb; }
body.dark-mode .hardy-save-prefs { background-color: #4CAF50; color: #e2dbdb; }
body.dark-mode .hardy_modal_msg { color: white; }
.hardy_modal_content p { text-align: center; font-size: 1.2em; font-weight: bold; }
.hardy_modal_content label { display: inline-block; width: 70%; margin-bottom: 10px; font-size: 1em; font-weight: bold; vertical-align: middle; }
.hardy_modal_content input[type = "checkbox"] { margin-left: 10px; vertical-align: middle; }
.hardy_modal_content input[type = "checkbox"] { transform: scale(1.2); }
.hardy_modal_content div { margin-bottom: 15px; }
.hardy-ct-itemstable { background-color: #3a8fe2; color: white; padding: 5px 8px; border-radius: 6px; cursor: pointer; font-size: 1em; margin-top: 15px; }
@media (max-width: 600px) {
    .hardy_modal { width: 92%; }
    .hardyNearbyItems .content, .hardyNearbyChests .content { font-size: 0.8em; padding: 4px; }
}`);
        // Table
        GM_addStyle(`.hardyCTBox2 { padding: 20px; background-color: #f9f9f9; border: 1px solid #ddd; border-radius: 8px; margin-top: 20px; font-family: Arial, sans-serif; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1); }
body.dark-mode .hardyCTBox2 { background-color: #1e1e1e; border: 1px solid #333; box-shadow: 0 2px 8px rgba(255, 255, 255, 0.1); color: #f0f0f0; }
.hardyCTTable { width: 100%; overflow-x: auto; margin-top: 20px; }
.hardyCTTable table { width: 100%; border-collapse: collapse; text-align: left; }
.hardyCTTable th, .hardyCTTable td { padding: 12px 15px; border: 1px solid #ddd; }
body.dark-mode .hardyCTTable th, body.dark-mode .hardyCTTable td { border: 1px solid #555; }
.hardyCTTable th { background-color: #007bff; color: white; font-weight: bold; text-transform: uppercase; font-size: 14px; }
body.dark-mode .hardyCTTable th { background-color: #0056b3; }
.hardyCTTable tr:nth-child(even) { background-color: #f2f2f2; }
body.dark-mode .hardyCTTable tr:nth-child(even) { background-color: #2a2a2a; }
.hardyCTTable tr:hover { background-color: #f1f9ff; }
body.dark-mode .hardyCTTable tr:hover { background-color: #333; }
.hardyCTTable td img { width: auto; height: 40px; display: block; margin: 0 auto; object-fit: contain; border-radius: 5px; }
.hardyCTTable td:nth-child(n+2) { padding: 8px; }
.hardyCTBox2 p { font-size: 16px; line-height: 1.6; color: #333; margin: 10px 0; }
body.dark-mode .hardyCTBox2 p, body.dark-mode .hardyCTBox2 td { color: #f0f0f0; }
.hardyCTBox2 p strong { color: #007bff; font-weight: bold; }
body.dark-mode .hardyCTBox2 p strong { color: #4ba3ff; }
.hardyCTTableBox { margin-top: 20px; }
.ctHelperError a{text-decoration:none;color:#5c5cc6}body.dark-mode .ctHelperError a{color:#a5a5e8}.ctHelperError{color:red;font-weight:700}body.dark-mode .ctHelperError{color:#f79696}
.ctHelperSuccess { color: green; font-weight: bold; }
body.dark-mode .ctHelperSuccess { color: #6fff6f; }
.hardy_modal_content button, .hardyCTBox2 button { padding: 10px 20px; margin: 5px; border: none; border-radius: 5px; font-size: 14px; cursor: pointer; }
button#hardyCTConfirmDelete { background-color: #dc3545; color: white; }
body.dark-mode button#hardyCTConfirmDelete { background-color: #b02a37; }
button#hardyCTNoDelete { background-color: #6c757d; color: white; }
body.dark-mode button#hardyCTNoDelete { background-color: #555; }
button#hardyctHelperSave { background-color: #28a745; color: white; }
button#hardyctHelperdelete { background-color: #007bff; color: white; }
button#go_to_ct { background-color: #327732; color: white; }
body.dark-mode button#hardyctHelperdelete { background-color: #0056b3; }
.hardy_modal_content button:hover, .hardyCTBox2 button:hover { opacity: 0.9; }
.hardyCTtextBox { margin-top: 10px; padding: 10px; background-color: #fff5f5; border: 1px solid #f5c2c2; border-radius: 5px; color: #d9534f; }
body.dark-mode .hardyCTtextBox { background-color: #2a1d1d; border: 1px solid #a03a3a; color: #ff6f6f; }
.ctRecordLink { display: inline-block; margin: 0; background: transparent; text-decoration: none; color: #007bff; font-weight: bold; }
body.dark-mode .ctRecordLink { color: #4ba3ff; }
.ctRecordLink:hover { text-decoration: underline; }
.hardyNearbyItems, .hardyNearbyChests { min-width: 0; }
.hardyCTBox .nearby-items-chests .content { padding: 4px; max-height: 100px; }
.hardyCTBox .ctGuideRow {
    display: flex; align-items: center; gap: 6px; width: 100%; box-sizing: border-box;
    background: transparent; color: inherit; border: 1px solid transparent; border-radius: 6px;
    font: inherit; line-height: 1.3; text-align: left; padding: 4px; cursor: pointer;
}
.ctGuideRow strong { display: block; font-weight: bold; }
.hardyCTBox .ctGuideRow.ctFollowing { background: #0a977c19; border-color: #11846f; }
.hardyCTBox .ctGuideRow:hover, .hardyCTBox .ctGuideRow:focus-visible { background: #399af329; border-color: #388acc; }
.ctGuideArrow {
    display: block; flex: none; width: 22px; height: 22px; color: #56d4ff; pointer-events: none;
    transform: rotate(var(--ct-angle)); box-sizing: border-box;
}
.ctGuideArrow svg { display: block; width: 100%; height: 100%; }
.ctFollowing .ctGuideArrow, .ctGuideArrow.ctMapGuide { color: #ffe245; }
.ct-wrap.ctGuideHost, .map-overview.ctGuideHost { position: relative; }
.ctGuideArrow.ctMapGuide {
    position: absolute; z-index: 30; width: 30px; height: 30px;
    transform: translate(-50%, -50%) rotate(var(--ct-angle)) translateY(calc(-1 * var(--ct-radius)));
    filter: drop-shadow(0 0 2px white) drop-shadow(0 1px 2px #111);
}
.ctMapGuide.ctCompass { width: 38px; height: 38px; padding: 3px; border-radius: 50%; background: #132131df; }
.ctGuideArrow.ctArrived { border-radius: 50%; background: #52efb4; border: 3px solid #142032; box-shadow: inset 0 0 0 3px white; }
.ctGuideArrow.ctArrived svg { display: none; }
.ctMapGuide.ctArrived { background: transparent; border-color: #52efb4; box-shadow: 0 0 0 2px #142032; }
@media (max-width: 480px) {
    .ctGuideRow .ctCoordinates { display: none; }
    .hardyCTBox .nearby-items-chests label { font-size: 0.9em; }
    .hardyCTBox .ctGuideRow { gap: 4px; padding: 3px 1px; }
}
.hardyCTtextBox:empty { display:none; }
.hardy_modal { max-height: 90vh; overflow-y: auto; }
.hardyGameBoxContent { overflow-y: auto; }
.ctChest { display:flex; flex-wrap:wrap; gap:8px 16px; align-items:center; justify-content:space-between; color:#172431; }
body.dark-mode .ctChest { color:#f4f6fa; }
.ctChestSummary { display:grid; gap:3px; line-height:1.35; font-size:13px; }
.ctChestSummary strong { font-size:15px; }
.ctChestCode { display:inline-block; background:#153451; color:white; margin-left:8px; border-radius:5px; padding:3px 6px 3px 10px; font:bold 21px monospace; letter-spacing:4px; }
.ctChestHistory { display:grid; grid-template-columns:repeat(2,auto); gap:6px 12px; }
.ctChestHistory > span { display:flex; align-items:center; gap:4px; font-size:12px; }
.ctChestHistory [data-check] { width:24px; height:24px; text-align:center; font:bold 15px/24px monospace; background:#a62839; color:white; border-radius:5px; }
.ctChestHistory [data-check="1"] { color:#362800; background:#ffcf47; border-radius:50%; }
.ctChestHistory [data-check="2"] { background:#08794d; }
.ctChestRestore { display:flex; flex-wrap:wrap; gap:4px; }
.ctChestRestore input { width:44px; }
.ctChestRestore :is(input,select,button) { padding:4px; color:#172431; background:white; border:1px solid #8295a6; border-radius:4px; }
.ctChestRestore button { cursor:pointer; }
@media (prefers-reduced-motion: reduce) {
    .items-layer .ct-item[data-ct-highlight]::after, .ct-user[npctype]::before { animation: none !important; }
}`);
    }

    ////////

    class GarlandSolver {
        #problemGrid;
        #tempGrid;
        #possible_rotations_obj;
        constructor(grid) {
            try {
                // Validate grid is an object
                if (typeof grid !== 'object' || grid === null) {
                    throw new Error('Input must be a valid grid JSON object');
                }

                // Validate ends array
                if (!Array.isArray(grid.ends) || grid.ends.length !== 2) {
                    throw new Error('Grid must have exactly 2 ends');
                }

                // Validate each end
                grid.ends.forEach((end, index) => {
                    if (!Array.isArray(end.position) || end.position.length !== 2) {
                        throw new Error(`End ${index} position must be an array of [x,y] coordinates`);
                    }
                    if (!['l', 'r', 't', 'b'].includes(end.side)) {
                        throw new Error(`End ${index} side must be one of: l, r, t, b`);
                    }
                });

                // Validate tails structure
                if (!Array.isArray(grid.tails) || grid.tails.length !== 5) {
                    throw new Error('Grid must have 5 rows in tails array');
                }

                grid.tails.forEach((row, rowIndex) => {
                    if (!Array.isArray(row) || row.length !== 5) {
                        throw new Error(`Row ${rowIndex} must have exactly 5 columns`);
                    }

                    row.forEach((cell, colIndex) => {
                        if (cell !== null) {
                            // Validate cell structure
                            if (typeof cell !== 'object') {
                                throw new Error(`Cell at [${rowIndex},${colIndex}] must be an object or null`);
                            }

                            // Validate required cell properties
                            const requiredProps = ['imageName', 'rotation', 'connections'];
                            requiredProps.forEach(prop => {
                                if (!(prop in cell)) {
                                    throw new Error(`Cell at [${rowIndex},${colIndex}] missing required property: ${prop}`);
                                }
                            });

                            // Validate imageName
                            if (typeof cell.imageName !== 'string') {
                                throw new Error(`Cell at [${rowIndex},${colIndex}] imageName must be a string`);
                            }

                            // Validate connections
                            if (!Array.isArray(cell.connections)) {
                                throw new Error(`Cell at [${rowIndex},${colIndex}] connections must be an array`);
                            }

                            cell.connections.forEach(conn => {
                                if (!['l', 'r', 't', 'b'].includes(conn)) {
                                    throw new Error(`Cell at [${rowIndex},${colIndex}] has invalid connection direction: ${conn}`);
                                }
                            });
                        }
                    });
                });


                this.#problemGrid = grid;
                this.#possible_rotations_obj = {};
            } catch (error) {
                throw new Error(`Invalid grid structure: ${error.message}`);
            }
        }

        #getEnds(grid) {
            return { "end1_x": grid.ends[0].position[0], "end1_y": grid.ends[0].position[1], "end1_dir": grid.ends[0].side, "end2_x": grid.ends[1].position[0], "end2_y": grid.ends[1].position[1], "end2_dir": grid.ends[1].side }
        }
        #isEnd(ends, aa, bb) {
            if (ends.end1_x === aa && ends.end1_y === bb) return [ends.end1_dir, true];
            if (ends.end2_x === aa && ends.end2_y === bb) return [ends.end2_dir, true];
            return false;
        }
        #isNullOrOutOfBounds(grid, a, b) {
            if (a < 0 || a > 4 || b < 0 || b > 4) return true;
            return grid.tails[a][b] === null;
        }
        #removeDuplicates(array) {
            return array.filter((item, index, self) =>
                index === self.findIndex((t) =>
                    t.rot === item.rot && JSON.stringify(t.connections) === JSON.stringify(item.connections)
                )
            )
        }
        #getAdjacentCell(grid, a, b, direction) {
            switch (direction) {
                case "r":
                    if (this.#isNullOrOutOfBounds(grid, a, b + 1)) return null;
                    return grid.tails[a][b + 1];
                case "l":
                    if (this.#isNullOrOutOfBounds(grid, a, b - 1)) return null;
                    return grid.tails[a][b - 1];
                case "t":
                    if (this.#isNullOrOutOfBounds(grid, a - 1, b)) return null;
                    return grid.tails[a - 1][b];
                case "b":
                    if (this.#isNullOrOutOfBounds(grid, a + 1, b)) return null;
                    return grid.tails[a + 1][b];
            }
        }
        #getOppositeDir(direction) {
            const dir_obj = { "r": "l", "l": "r", "t": "b", "b": "t" };
            return dir_obj[direction];
        }
        #getAdjacentCords(a, b, direction) {
            switch (direction) {
                case "r":
                    return [a, b + 1];
                case "l":
                    return [a, b - 1];
                case "t":
                    return [a - 1, b];
                case "b":
                    return [a + 1, b];
            }
        }
        #isSolved(gridData) {
            let a = 0;
            let b = 0;
            const ends = this.#getEnds(gridData);
            for (let i = 0; i < 25; i++) {
                if (!this.#isNullOrOutOfBounds(gridData, a, b)) {
                    const cell = gridData.tails[a][b];
                    const connections = cell.connections;
                    for (const connection of connections) {
                        const adjacentCell = this.#getAdjacentCell(gridData, a, b, connection);
                        if (adjacentCell === null) {
                            if (ends.end1_x === a && ends.end1_y === b) {
                                if (!connections.includes(ends.end1_dir)) {
                                    return false;
                                }
                            } else if (ends.end2_x === a && ends.end2_y === b) {
                                if (!connections.includes(ends.end2_dir)) {
                                    return false;
                                }
                            } else {
                                return false;
                            }
                        } else {
                            const adjacentCellConnections = adjacentCell.connections;
                            if (!adjacentCellConnections.includes(this.#getOppositeDir(connection))) {
                                return false;
                            }
                        }
                    }
                }
                if (b === 4) {
                    b = 0;
                    a += 1;
                } else {
                    b += 1;
                }
            }
            ////
            return true;
        }

        //////
        #createPossibleOptions() {
            const gridData = this.#problemGrid;
            const ends = this.#getEnds(gridData);
            const matrix = gridData;
            this.#possible_rotations_obj = {};
            let a = 0;
            let b = 0;
            const addToPossibleRotations = (a, b, rot, connections) => {
                if (!this.#possible_rotations_obj[`${a}_${b}`]) {
                    this.#possible_rotations_obj[`${a}_${b}`] = [{ "rot": rot, "connections": connections }];
                } else {
                    this.#possible_rotations_obj[`${a}_${b}`].push({ "rot": rot, "connections": connections });
                }
            };

            ////the big boi loop
            for (let i = 0; i < 25; i++) {
                if (!this.#isNullOrOutOfBounds(gridData, a, b)) {
                    const img = matrix.tails[a][b].imageName;
                    if (!img.includes("cross")) {
                        if (img.includes("angle")) {
                            //top row. x=0
                            if (a === 0) {
                                if (!this.#isEnd(ends, a, b)) {
                                    // check left cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a, b - 1)) {
                                        addToPossibleRotations(a, b, 180, ["l", "b"]);
                                    }
                                    // check right cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a, b + 1)) {
                                        addToPossibleRotations(a, b, 90, ["r", "b"]);
                                    }
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === "t") {
                                        // check left cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a, b - 1)) {
                                            addToPossibleRotations(a, b, 270, ["l", "t"]);
                                        }
                                        // check right cell

                                        if (!this.#isNullOrOutOfBounds(gridData, a, b + 1)) {
                                            addToPossibleRotations(a, b, 0, ["r", "t"]);
                                        }
                                    } else if (endDir === "l") {
                                        addToPossibleRotations(a, b, 180, ["l", "b"]);
                                    } else if (endDir === "r") {
                                        addToPossibleRotations(a, b, 90, ["r", "b"]);
                                    }
                                }
                            } else if (a === 4) {
                                if (!this.#isEnd(ends, a, b)) {
                                    // check left cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a, b - 1)) {
                                        addToPossibleRotations(a, b, 270, ["l", "t"]);
                                    }
                                    // check right cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a, b + 1)) {
                                        addToPossibleRotations(a, b, 0, ["r", "t"]);
                                    }
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === "b") {
                                        // check left cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a, b - 1)) {
                                            addToPossibleRotations(a, b, 180, ["l", "b"]);
                                        }
                                        // check right cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a, b + 1)) {
                                            addToPossibleRotations(a, b, 90, ["r", "b"]);
                                        }
                                    } else if (endDir === "l") {
                                        addToPossibleRotations(a, b, 270, ["l", "t"]);
                                    } else if (endDir === "r") {
                                        addToPossibleRotations(a, b, 0, ["r", "t"]);
                                    }
                                }
                            }

                            //b = 0. first column
                            if (b === 0) {
                                if (!this.#isEnd(ends, a, b)) {
                                    // check top cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                        addToPossibleRotations(a, b, 0, ["r", "t"]);
                                    }
                                    // check bottom cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                        addToPossibleRotations(a, b, 90, ["r", "b"]);
                                    }
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === "l") {
                                        // check top cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                            addToPossibleRotations(a, b, 270, ["l", "t"]);
                                        }
                                        // check bottom cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                            addToPossibleRotations(a, b, 180, ["l", "b"]);
                                        }
                                    } else if (endDir === "t") {
                                        addToPossibleRotations(a, b, 0, ["r", "t"]);
                                    } else if (endDir === "b") {
                                        addToPossibleRotations(a, b, 90, ["r", "b"]);
                                    }
                                }
                            } else if (b === 4) {
                                if (!this.#isEnd(ends, a, b)) {
                                    // check top cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                        addToPossibleRotations(a, b, 270, ["l", "t"]);
                                    }
                                    // check bottom cell
                                    if (!this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                        addToPossibleRotations(a, b, 180, ["l", "b"]);
                                    }
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === 'r') {
                                        // check top cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                            addToPossibleRotations(a, b, 0, ["r", "t"]);
                                        }
                                        // check bottom cell
                                        if (!this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                            addToPossibleRotations(a, b, 90, ["r", "b"]);
                                        }
                                    } else if (endDir === "t") {
                                        addToPossibleRotations(a, b, 270, ["l", "t"]);
                                    } else if (endDir === "b") {
                                        addToPossibleRotations(a, b, 180, ["l", "b"]);
                                    }
                                }
                            }

                            if (a !== 0 && a !== 4 && b !== 0 && b !== 4) {
                                // check left and top cells
                                if (!this.#isNullOrOutOfBounds(gridData, a, b - 1) && !this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                    addToPossibleRotations(a, b, 270, ["l", "t"]);
                                }
                                // left and bottom cells
                                if (!this.#isNullOrOutOfBounds(gridData, a, b - 1) && !this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                    addToPossibleRotations(a, b, 180, ["l", "b"]);
                                }
                                // right and top cells
                                if (!this.#isNullOrOutOfBounds(gridData, a, b + 1) && !this.#isNullOrOutOfBounds(gridData, a - 1, b)) {
                                    addToPossibleRotations(a, b, 0, ["r", "t"]);
                                }
                                // right and bottom cells
                                if (!this.#isNullOrOutOfBounds(gridData, a, b + 1) && !this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                    addToPossibleRotations(a, b, 90, ["r", "b"]);
                                }
                            }

                        } else if (img.includes("straight")) {
                            if (a === 0 || a === 4) {
                                if (!this.#isEnd(ends, a, b)) {
                                    addToPossibleRotations(a, b, 0, ["l", "r"]);
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === "b" || endDir === "t") {
                                        addToPossibleRotations(a, b, 90, ["b", "t"]);
                                    } else {
                                        addToPossibleRotations(a, b, 0, ["l", "r"]);
                                    }
                                }
                            }
                            if (b === 0 || b === 4) {
                                if (!this.#isEnd(ends, a, b)) {
                                    addToPossibleRotations(a, b, 90, ["b", "t"]);
                                } else {
                                    const endDir = this.#isEnd(ends, a, b)[0];
                                    if (endDir === "l" || endDir === "r") {
                                        addToPossibleRotations(a, b, 0, ["l", "r"]);
                                    } else {
                                        addToPossibleRotations(a, b, 90, ["b", "t"]);
                                    }
                                }
                            }
                            if (a !== 0 && a !== 4 && b !== 0 && b !== 4) {
                                //check top and bottom cells
                                if (!this.#isNullOrOutOfBounds(gridData, a - 1, b) && !this.#isNullOrOutOfBounds(gridData, a + 1, b)) {
                                    addToPossibleRotations(a, b, 90, ["b", "t"]);
                                }
                                // check left and right cells
                                if (!this.#isNullOrOutOfBounds(gridData, a, b - 1) && !this.#isNullOrOutOfBounds(gridData, a, b + 1)) {
                                    addToPossibleRotations(a, b, 0, ["l", "r"]);
                                }
                            }
                        }
                    }
                }
                if (b === 4) {
                    b = 0;
                    a += 1;
                } else {
                    b += 1;
                }
            }
            ////
            for (const key in this.#possible_rotations_obj) {
                if (this.#possible_rotations_obj[key].length > 1) {
                    this.#possible_rotations_obj[key] = this.#removeDuplicates(this.#possible_rotations_obj[key]);
                }
            }

        }
        #createAdjacents() {
            for (const key in this.#possible_rotations_obj) {
                if (this.#possible_rotations_obj[key].length === 1) {
                    for (const possible_rot of this.#possible_rotations_obj[key]) {
                        const a = Number(key.split("_")[0]);
                        const b = Number(key.split("_")[1]);
                        possible_rot.adj = this.#createLimitationsForAdjacentCells(this.#problemGrid, a, b, possible_rot.connections);
                    }
                }
            }
        }
        #createLimitationsForAdjacentCells(grid, a, b, connections) {
            const obj = {};
            for (const direction of connections) {
                const array = this.#possibleOptionsForAdjacentCell(grid, a, b, direction);
                if (array !== null) {
                    obj[direction] = array;
                } else {
                    obj[direction] = [];
                }
            }
            return obj;
        }
        #getConnection(img, rotation) {
            let rot = rotation;
            if (rot >= 360) {
                while (rot >= 360) {
                    rot -= 360;
                }
            }
            const connections = [];
            if (img.includes("angle")) {
                if (rot === 0) {
                    connections.push("r");
                    connections.push("t");
                } else if (rot === 90) {
                    connections.push("b");
                    connections.push("r");
                } else if (rot === 180) {
                    connections.push("b");
                    connections.push("l");
                } else if (rot === 270) {
                    connections.push("t");
                    connections.push("l");
                }
            } else if (img.includes("cross")) {
                connections.push("t");
                connections.push("r");
                connections.push("b");
                connections.push("l");
            } else if (img.includes("straight")) {
                if (rot === 0 || rot === 180) {
                    connections.push("r");
                    connections.push("l");
                } else if (rot === 90 || rot === 270) {
                    connections.push("t");
                    connections.push("b");
                }
            }
            return connections;
        }
        #possibleOptionsForAdjacentCell(grid, a, b, direction) {
            const cell = this.#getAdjacentCell(grid, a, b, direction);
            if (cell === null) {
                return null;
            } else {
                const img = cell.imageName;
                const array = [];
                if (img.includes("angle")) {
                    const possibleAngles = [0, 90, 180, 270];
                    for (const angle of possibleAngles) {
                        if (this.#getConnection("angle", angle).includes(this.#getOppositeDir(direction))) {
                            array.push(angle);
                        }
                    }
                } else if (img.includes('straight')) {
                    const possibleAngles = [0, 90];
                    for (const angle of possibleAngles) {
                        if (this.#getConnection("angle", angle).includes(this.#getOppositeDir(direction))) {
                            array.push(angle);
                        }
                    }

                }
                return array;
            }
        }
        #reducePossibilities() {
            const newObj = {};
            for (const key in this.#possible_rotations_obj) {
                if (this.#possible_rotations_obj[key].length === 1) {
                    for (const possible_rot of this.#possible_rotations_obj[key]) {
                        const a = Number(key.split("_")[0]);
                        const b = Number(key.split("_")[1]);
                        for (const dir in possible_rot.adj) {
                            const adj = possible_rot.adj[dir];
                            if (adj.length > 0) {
                                const adjCell_cords = this.#getAdjacentCords(a, b, dir);
                                if (this.#possible_rotations_obj[`${adjCell_cords[0]}_${adjCell_cords[1]}`]) {
                                    const adjCell = this.#possible_rotations_obj[`${adjCell_cords[0]}_${adjCell_cords[1]}`];
                                    if (adjCell.length > 1) {
                                        for (const rot of adjCell) {
                                            if (adj.includes(rot.rot)) {
                                                const n = adjCell_cords[0];
                                                const p = adjCell_cords[1]
                                                if (!newObj[`${n}_${p}`]) {
                                                    newObj[`${n}_${p}`] = [{ "rot": rot.rot, "connections": rot.connections }]
                                                } else {
                                                    newObj[`${n}_${p}`].push({ "rot": rot.rot, "connections": rot.connections })
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            for (const key in newObj) {
                this.#possible_rotations_obj[key] = newObj[key];
            }
        }
        #createAdjsNreducePossibilities(numOfTimes = 3) {
            for (let i = 0; i < numOfTimes; i++) {
                this.#createAdjacents();
                this.#reducePossibilities();
            }
        }
        #generateCombinations() {
            const keys = Object.keys(this.#possible_rotations_obj);
            const currentCombination = {};

            if (!this.#findSolution(keys, 0, currentCombination)) {
                console.log("No solution found.");
                return null;
            } else {
                return this.#tempGrid;
            }
        }
        #findSolution(keys, index, currentCombination) {
            if (index === keys.length) {
                if (this.#isSolution(currentCombination)) {
                    return true;
                }
                return false;
            }

            const key = keys[index];
            const values = this.#possible_rotations_obj[key];

            for (const value of values) {
                currentCombination[key] = value;

                if (this.#findSolution(keys, index + 1, currentCombination)) {

                    return true;
                }
                delete currentCombination[key];
            }
            return false;
        }

        #isSolution(combination) {
            const testCombination = JSON.parse(JSON.stringify(this.#problemGrid));
            for (const key in combination) {
                const [a, b] = key.split("_").map(Number);
                const value = combination[key];
                this.#updateProperty(testCombination, a, b, { "rotation": value.rot, "connections": value.connections });
            }
            if (this.#isSolved(testCombination)) {
                this.#tempGrid = testCombination;
                return true;
            }
            return false;
        }
        #updateProperty(grid, a, b, obj) {
            const cell = grid.tails[a][b];
            for (const key in obj) {
                cell[key] = obj[key];
            }
        }
        async solve() {
            console.time("GarlandSolver");
            return new Promise((resolve, reject) => {
                try {
                    this.#createPossibleOptions();
                    this.#createAdjsNreducePossibilities(3);
                    const solution = this.#generateCombinations();
                    if (solution) {
                        console.timeEnd("GarlandSolver");
                        resolve(solution);
                    } else {
                        console.timeEnd("GarlandSolver");
                        reject("No solution found.");
                    }
                } catch (err) {
                    console.timeEnd("GarlandSolver");
                    reject(err);

                }
            });
        }
    }
    /////////////////
    class SourTable {
        // Private fields
        #table;
        #excludedColumns;
        #keysForAttributes;
        #customParseFunctions = {};
        #isEngaged = false;
        constructor(table, excludedColumns = [], keysForAttributes = {}) {
            // Validate inputs
            if (!(table instanceof HTMLElement) || table.tagName !== 'TABLE') {
                throw new Error("SourTable: Invalid table element. Must be a 'table' element.");
            }
            if (!Array.isArray(excludedColumns) || !excludedColumns.every(Number.isInteger)) {
                throw new Error("SourTable: excludedColumns must be an array of integers.");
            }
            if (excludedColumns.some(col => col < 0)) {
                throw new Error("SourTable: excludedColumns cannot contain negative numbers.");
            }
            if (typeof keysForAttributes !== "object" || keysForAttributes === null) {
                throw new Error("SourTable: keysForAttributes must be an object.");
            }

            // Validate keysForAttributes structure
            for (const key in keysForAttributes) {
                if (!key.startsWith('col_') || isNaN(parseInt(key.split('_')[1]))) {
                    throw new Error(`SourTable: Invalid key in keysForAttributes. Use 'col_N' format.`);
                }
                if (typeof keysForAttributes[key] !== 'string') {
                    throw new Error(`SourTable: Attribute names must be strings.`);
                }
            }

            // Assign to private fields
            this.#table = table;
            this.#excludedColumns = excludedColumns;
            this.#keysForAttributes = keysForAttributes;
        }

        // Public API
        initiate() {
            if (this.#table.classList.contains("sourtable-initiated")) {

                throw new Error("SourTable: This table has already been initialized. Disengage the previous instance of this table before initializing a new one.");
            }
            if (this.#isEngaged) {
                throw new Error("This SourTable instance is already engaged. Disengage it properly before initiating a new instance.");
            }
            this.#isEngaged = true;
            this.#resetIndicatorArrows();
            this.#addListeners();
            this.#addCSS();
            this.#table.classList.add("sourtable-initiated");

        }
        #removeListeners() {
            const headers = this.#table.querySelectorAll(".sourtable-header");
            headers.forEach(th => {
                // Remove using the bound handler reference
                th.removeEventListener("click", this.#boundSortClickHandler);
            });
        }
        disengage() {
            const headerRow = this.#getHeader();
            this.#removeListeners();
            const headers = headerRow.querySelectorAll("th.sourtable-header");

            for (const th of headers) {

                th.classList.remove("sourtable-header");
                if (th.hasAttribute("data-sourtable-order")) th.removeAttribute("data-sourtable-order");
                const arrowsDiv = th.querySelector(".sourtable-arrow-container");
                if (arrowsDiv) arrowsDiv.remove();
            }
            this.#table.classList.remove("sourtable-initiated");
            this.#isEngaged = false;
        }
        #addListeners() {
            const headers = this.#table.querySelectorAll(".sourtable-header");
            if (!headers.length) {
                throw new Error("SourTable: No sortable headers found. Did you call initiate() first?");
            }
            this.#removeListeners();
            headers.forEach(th => {
                th.addEventListener("click", this.#boundSortClickHandler);
            });
        }

        #boundSortClickHandler = (event) => {
            this.#sortClickHandler(event)
        }
        #sortClickHandler = (event) => {
            //console.log(event.target)

            const target = event.target.closest(".sourtable-header");
            if (!target) return;

            const colIndex = Number(target.getAttribute("data-sourtable-col-index").split("_")[1]);
            const order = target.getAttribute("data-sourtable-order") || "asc";
            const key = this.#keysForAttributes[`col_${colIndex}`] ? `attr=${this.#keysForAttributes[`col_${colIndex}`]}` : "";
            this.sort(colIndex, order, key)
        }

        sort(colIndex, order, key = "") {
            try {
                const array = [];
                let rows = this.#getBody();
                if (rows.length === 0) {
                    console.warn("No rows to sort.");
                    return;
                }

                const isKeyAttr = typeof key === 'string' && key !== '' && key.startsWith('attr=');
                let keyAttr = "";
                if (isKeyAttr) {
                    keyAttr = key.split('attr=')[1];
                    if (!keyAttr) {
                        throw new Error("Empty attribute key provided.");
                    }
                }

                let rowIndex = 0;
                for (const row of rows) {
                    const index = `index_${rowIndex}`;
                    row.setAttribute("data-sourtable-row-index", index);

                    const tdList = row.querySelectorAll("td");
                    if (colIndex >= tdList.length) {
                        throw new Error(`Column index ${colIndex} is out of bounds for row ${rowIndex}.`);
                    }

                    const relevantTd = tdList[colIndex];

                    if (isKeyAttr) {
                        const attrVal = relevantTd.getAttribute(keyAttr);
                        if (attrVal === null) {
                            throw new Error(`Attribute '${keyAttr}' not found in column ${colIndex}, row ${rowIndex}.`);
                        }

                        let parsed;
                        if (this.#customParseFunctions[`col_${colIndex}`]) {
                            try {
                                parsed = this.#customParseFunctions[`col_${colIndex}`](attrVal);
                            } catch (parseError) {
                                throw new Error(`Custom parse function for column ${colIndex} failed: ${parseError.message}`);
                            }
                        } else {
                            parsed = this.#parseText(attrVal);
                        }
                        array.push([index, parsed]);
                    } else {
                        const text = relevantTd.innerText;
                        let parsed;
                        if (this.#customParseFunctions[`col_${colIndex}`]) {
                            try {
                                parsed = this.#customParseFunctions[`col_${colIndex}`](text);
                            } catch (parseError) {
                                throw new Error(`Custom parse function for column ${colIndex} failed: ${parseError.message}`);
                            }
                        } else {
                            parsed = this.#parseText(text);
                        }
                        array.push([index, parsed]);
                    }
                    rowIndex += 1;
                }

                if (array.length === 0) {
                    console.warn("No sortable data collected.");
                    return;
                }

                const firstValue = array[0][1];
                const isString = typeof firstValue === "string";

                if (order === "asc") {
                    array.sort(function (a, b) {
                        return isString ? a[1].localeCompare(b[1]) : a[1] - b[1];
                    });
                } else {
                    array.sort(function (a, b) {
                        return isString ? b[1].localeCompare(a[1]) : b[1] - a[1];
                    });
                }

                const tbody = this.#table.querySelector("tbody") || this.#table;
                const last_element = tbody.querySelector(`tr[data-sourtable-row-index="${array[array.length - 1][0]}"]`);
                if (!last_element) {
                    throw new Error("Could not find last row element in DOM.");
                }
                tbody.appendChild(last_element);
                array.splice(-1);

                for (const [index] of array) {

                    const rowElement = tbody.querySelector(`tr[data-sourtable-row-index="${index}"]`);
                    if (!rowElement) {
                        console.warn(`Row with index ${index} not found in DOM.`);
                        continue;
                    }
                    tbody.insertBefore(rowElement, last_element);
                }


                const selector = order === "asc" ? "div.sourtable-arrow-up" : "div.sourtable-arrow-down";

                const target = this.#table.querySelector(`th[data-sourtable-col-index="index_${colIndex}"]`);
                if (!target) {
                    throw new Error(`Could not find header for column ${colIndex}.`);
                }
                this.#resetIndicatorArrows();
                target.querySelector(selector).classList.add("filled");
                const newOrder = order === "asc" ? "desc" : "asc";
                target.setAttribute("data-sourtable-order", newOrder);

            } catch (error) {
                console.error(`SourTable.sort failed: ${error.message}`);
                throw error;
            }
        }
        addCustomParseFunction(colIndex, parseFunction) {
            if (typeof parseFunction !== 'function') {
                throw new Error("parseFunction must be a function.");
            }
            this.#customParseFunctions[`col_${colIndex}`] = parseFunction;
        }

        static get version() {
            return "1.0.0";
        }

        // Private methods
        #getHeader() {
            const header = this.#table.querySelector("tr");
            if (!header) throw new Error("No header row found.");
            return header;
        }

        #getBody() {
            if (this.#table.querySelector("thead")) {
                return Array.from(this.#table.querySelectorAll("tbody tr"));
            } else {
                const rows = this.#table.querySelectorAll("tr");
                return rows.length > 1 ? Array.from(rows).slice(1) : [];
            }
        }

        #resetIndicatorArrows() {
            const headerRow = this.#getHeader();
            const headers = headerRow.querySelectorAll("th");

            headers.forEach((th, index) => {
                if (this.#excludedColumns.includes(index)) return;

                let arrowsDiv = th.querySelector(".sourtable-arrow-container");
                if (!arrowsDiv) {
                    th.classList.add("sourtable-header");
                    th.setAttribute("data-sourtable-col-index", `index_${index}`);
                    arrowsDiv = this.#createElement("div", { class: "sourtable-arrow-container" });
                    th.appendChild(arrowsDiv);
                }

                arrowsDiv.innerHTML = `<div class=sourtable-arrow-up><svg height=24 viewBox="0 0 24 24"width=24 xmlns=http://www.w3.org/2000/svg><path d="M18.2 13.3L12 7l-6.2 6.3c-.2.2-.3.5-.3.7s.1.5.3.7s.4.3.7.3h11c.3 0 .5-.1.7-.3s.3-.5.3-.7s-.1-.5-.3-.7"/></svg></div><div class=sourtable-arrow-down><svg height=24 viewBox="0 0 24 24"width=24 xmlns=http://www.w3.org/2000/svg><path d="M5.8 9.7L12 16l6.2-6.3c.2-.2.3-.5.3-.7s-.1-.5-.3-.7s-.4-.3-.7-.3h-11c-.3 0-.5.1-.7.3s-.3.4-.3.7s.1.5.3.7"/></svg></div>`;
                th.setAttribute("data-sourtable-order", "asc");
            });
        }




        #addCSS() {
            if (document.querySelector("style#sourtable-style")) return;

            const style = this.#createElement("style", { id: "sourtable-style" });
            style.textContent = `.sourtable-arrow-container{display:inline-flex;flex-direction:column;margin-left:.3em;vertical-align:middle;height:1em;width:.8em;justify-content:space-between}.sourtable-arrow-down,.sourtable-arrow-up{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}.sourtable-arrow-down svg,.sourtable-arrow-up svg{width:100%;height:100%;fill:currentColor;opacity:.3;max-height:.5em}.sourtable-arrow-down.filled svg,.sourtable-arrow-up.filled svg{opacity:1!important}.sourtable-header{cursor:pointer!important}`;
            document.head.appendChild(style);
        }

        #parseText(text) {
            if (typeof text !== 'string') return text;
            const stripped = text.replace(/[$,£]/g, "").replace(/\s/g, '');
            const float = parseFloat(stripped.endsWith(".") ? stripped.slice(0, -1) : stripped);
            return isNaN(float) ? text : float;
        }

        #createElement(nodeType, attributes = {}) {
            const element = document.createElement(nodeType);
            Object.entries(attributes).forEach(([key, value]) => {
                element.setAttribute(key, value);
            });
            return element;
        }
        isEngaged() {
            return this.#isEngaged;
        }
    }
    // Install the observer before the first map request, and wait for DOM access separately.
    const showFinds = location.href.includes("page=ctitemsFound");
    if (!showFinds) {
        createStorage();
        window.addEventListener("pagehide", saveTrail);
        observeFetch();
    }
    function mount() {
        // Discard the obsolete catalog without touching the user's finds.
        try { localStorage.removeItem("ctHelperItemInfo"); } catch { /* Storage is disabled. */ }
        addStyles();
        if (showFinds) return createItemsTable();
        highlighter_css();
        gamesHelper_css();
        whenAvailable("#christmastownroot", observeMap);
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
    else mount();
})();
