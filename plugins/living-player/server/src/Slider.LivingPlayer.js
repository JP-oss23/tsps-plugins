"use strict";
/**
 * A sliding puzzle of 5 by 5 (Monkey Madness I's reinitialisation panel, a clue's puzzle box), solved as a person does: the top rows a
 * piece at a time, the last two of a row together, then the two rows left a column at a time. No server state: the board is the
 * inventory the client was sent to draw.
 */
const SIDE = 5, CELLS = SIDE * SIDE;
const near = cell => [cell % SIDE ? cell - 1 : -1, cell % SIDE < SIDE - 1 ? cell + 1 : -1, cell - SIDE, cell + SIDE].filter(c => c >= 0 && c < CELLS);
/** The pieces settled together, in order; each group stays put once it is home. */
const GROUPS = [...[0, 1, 2].flatMap(r => [[r * SIDE], [r * SIDE + 1], [r * SIDE + 2], [r * SIDE + 3, r * SIDE + 4]]), [15, 20], [16, 21], [17, 18, 19, 22, 23]];

/** The cells to click, in order, that bring `board` home (`board[cell]`: the piece there, 0 to 23, null for the gap); null when it cannot be. */
function solve(board) {
    const cells = [...board], clicks = [], locked = new Set();
    for (const group of GROUPS) {
        // The shortest way for the gap and this group's pieces; the others are pushed about freely.
        const start = [cells.indexOf(null), ...group.map(p => cells.indexOf(p))], from = new Map([[start.join(), null]]), queue = [start];
        const home = s => group.every((p, i) => s[i + 1] === p);
        let end = home(start) ? start : null;
        for (let n = 0; n < queue.length && !end; n++) {
            const s = queue[n];
            for (const cell of near(s[0])) {
                if (locked.has(cell)) continue;
                const next = [cell, ...s.slice(1).map(p => p === cell ? s[0] : p)], key = next.join();
                if (from.has(key)) continue;
                from.set(key, s);
                queue.push(next);
                if (home(next)) { end = next; break; }
            }
        }
        if (!end) return null;
        const way = [];
        for (let s = end; from.get(s.join()); s = from.get(s.join())) way.unshift(s[0]);
        for (const cell of way) { const gap = cells.indexOf(null); cells[gap] = cells[cell]; cells[cell] = null; clicks.push(cell); }
        group.forEach(p => locked.add(p));
    }
    return clicks;
}

/** The board as pieces 0 to 23 from the items drawn (`{ slot, id }`): their ids run in the picture's order. Null when it is no whole board. */
function boardOf(items = []) {
    const ids = [...new Set(items.map(i => i.id))].sort((a, b) => a - b);
    if (items.length !== CELLS - 1 || ids.length !== CELLS - 1) return null;
    const board = Array(CELLS).fill(null);
    for (const i of items) board[i.slot] = ids.indexOf(i.id);
    return board;
}

const BOARDS = ["reinitialisation_inv", "trail_puzzleinv"];
/**
 * Solves the sliding puzzle that is open, one piece a tick, checking that each one moved; a board that is not as expected is worked out
 * again. `{ moves, done }`, or null when none is open.
 */
async function play({ sdk, most = 400 }) {
    const pieces = () => (sdk.client.read.getInterfaces?.() ?? []).filter(i => i.type !== 1).flatMap(i => sdk.client.read.interfaceComponents?.(i.groupId) ?? []).find(c => c.name === "pieces");
    const read = () => { for (const name of BOARDS) { const id = sdk.data.cache.inv?.(name); const items = id == null ? [] : sdk.client.read.getWidgetItems?.(id) ?? []; const board = boardOf(items); if (board) return { board, items }; } return null; };
    if (!pieces() || !read()) return null;
    let moves = 0, stuck = 0;
    while (moves < most && stuck < 3) {
        const open = pieces(), seen = open && read();
        if (!seen) break;
        const clicks = solve(seen.board);
        if (!clicks?.length) return { moves, done: Boolean(clicks) };
        let board = seen.board;
        for (const cell of clicks) {
            const piece = board[cell], gap = board.indexOf(null), id = seen.items.find(i => seen.board[i.slot] === piece)?.id;
            sdk.client.write.clickComponentWithOption(open.uid, 1, cell, id ?? -1);
            const want = [...board]; want[gap] = piece; want[cell] = null;
            let now = null;
            for (let t = 0; t < 4; t++) { await sdk.client.actions.waitForTicks(1); if (!pieces()) return { moves: moves + 1, done: true }; now = read()?.board; if (now && now.join() === want.join()) break; }
            if (now?.join() !== want.join()) { stuck++; break; }
            moves++; stuck = 0; board = want;
        }
    }
    return { moves, done: !pieces() };
}

module.exports = { solve, boardOf, play, CELLS, near };
