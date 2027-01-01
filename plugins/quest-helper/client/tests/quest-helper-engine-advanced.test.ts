import { strict as assert } from "node:assert";
import { selectStep } from "../game/plugins/questhelper/engine/Evaluate";
import { present } from "../game/plugins/questhelper/engine/Present";
import { requiredPuzzleVarbits } from "../game/plugins/questhelper/engine/Puzzles";

const guides = require("../game/plugins/questhelper/engine/guides.json");
type Row = Record<string, any>;

// Exercise active step selection and presentation together on actual exported nodes.
function fixture(key: string, suffix: string) {
  const g = guides[key];
  const ref = g.nodes.findIndex((n: Row) => n.type.endsWith("." + suffix));
  assert.ok(ref >= 0);
  const graph = { ...g, root: { ref } };
  const n = graph.nodes[ref];
  const zero = Object.fromEntries(requiredPuzzleVarbits(n).map((id) => [id, 0]));
  return {
    n,
    graph,
    run(state: Row, memory: Row = {}, events: Row[] = []) {
      const snapshot = {
        inventory: [],
        widgets: [],
        objects: [],
        varps: {},
        ...state,
        varbits: { ...zero, ...state.varbits },
      };
      const id = selectStep(graph, 0, snapshot, memory, events);
      assert.notEqual(id, undefined, suffix);
      return { id, step: present(graph, id!, { snapshot, questKey: key }, memory)!.activeStep };
    },
  };
}

const weight = fixture("while_guthix_sleeps", "WeightStep");
assert.equal(weight.run({ varbits: { 10936: 7, 10937: 2 }, weight: 9 }).id, weight.n.openDoor.ref);
const herbs = fixture("while_guthix_sleeps", "HerblorePuzzle");
assert.match(herbs.run({ varbits: { 10863: 1 } }).step.text[0], /agility potion ingredients/);
assert.equal(herbs.run({ varbits: { 10863: 1, 10924: 3 } }).id, herbs.n.steps[0].ref);

const eyes = fixture("the_eyes_of_glouphrie", "PuzzleStep");
assert.equal(eyes.run({ varbits: { 2510: 3 } }).id, eyes.n.getPieces.ref);
assert.equal(eyes.run({ varbits: { 2510: 3, 2539: 3 } }).id, eyes.n.clickAnswer1.ref);
assert.equal(
  eyes.run({
    varbits: { 2510: 3 },
    inventory: [{ id: 9605, quantity: 1 }],
    varps: { 856: 9605 },
    widgets: [{ id: 12124160 }],
  }).id,
  eyes.n.clickDiscHole.ref,
);

const machine = fixture("the_path_of_glouphrie", "YewnocksPuzzle");
const discs = {
  inventory: [
    { id: 9601, quantity: 1 },
    { id: 9597, quantity: 2 },
  ],
  varps: { 3997: 9597, 3998: 9597, 3999: 9601 },
  widgets: [{ id: 848 << 16 }],
};
assert.equal(machine.run(discs).id, machine.n.machineInsertDisc.ref);
assert.equal(
  machine.run({ ...discs, varps: { ...discs.varps, 3994: 9601, 3995: 9597, 3996: 9597 } }).id,
  machine.n.machineSubmit.ref,
);
assert.equal(machine.run({ ...discs, varps: { ...discs.varps, 3994: 9597 } }).id, machine.n.machineReset.ref);

const map = fixture("dragon_slayer_ii", "MapPuzzle");
const positions = map.n.currentPositionsVarbits.filter((id: number) => id >= 0);
const solved = Object.fromEntries(positions.map((id: number, i: number) => [id, i + 1]));
assert.deepEqual(
  map.run({ varbits: { ...solved, 6156: 2, 6168: 1 } }).step.widgetHighlights.map((w: Row) => w.child),
  [0, 1],
);
assert.deepEqual(
  map.run({ varbits: { ...solved, 6166: 1 } }).step.widgetHighlights.map((w: Row) => w.child),
  [0],
);

const golem = fixture("desert_treasure_ii", "GolemPuzzleStep");
const charges = Object.fromEntries(golem.n.goalPositions.map((v: number, i: number) => [15172 - i, v]));
assert.equal(golem.run({ varbits: charges }).step.widgetHighlights[0].id, 54919172);
const maze = fixture("desert_treasure_ii", "MemoryPuzzle");
assert.equal(maze.run({ varbits: { 15217: 1, 15213: 2 } }).id, maze.n.neStep.ref);

const dungeon = fixture("monkey_madness_ii", "AgilityDungeonSteps");
const start = dungeon.run({ localPlayer: { x: 2509, y: 9169, plane: 1 } });
assert.equal(start.id, dungeon.n.traverseDungeonFirstSection.ref);
assert.ok(start.step.targets.some((t: Row) => t.marked));

const chest = fixture("the_heart_of_darkness", "LockedChestPuzzle");
const book = [..."LAWE"].map((letter, i) => ({ id: (392 << 16) + 43 + i, text: "<col=FAF9F6>" + letter }));
const session = {};
assert.equal(chest.run({ widgets: book }, session).id, chest.graph.nodes[chest.n.openChest.ref].solvingStep.ref);
assert.equal(chest.run({}, session).id, chest.graph.nodes[chest.n.openChest.ref].solvingStep.ref);
assert.equal(chest.run({}).id, chest.graph.nodes[chest.n.readBook.ref].solvingStep.ref);

const arrows = fixture("the_heart_of_darkness", "ArrowChestPuzzleStep");
const scroll = ["Makt", "Takam", "Uitt", "Silam"].map((word, i) => ({
  id: (808 << 16) + 8 + i,
  text: "<col=faf9f6>" + word,
}));
const poem = {};
assert.deepEqual(arrows.run({ widgets: scroll, varcInts: { 1120: 0, 1119: 0 } }, poem).step.text, [
  "The solution to this puzzle is Up Right Down Left.",
]);
assert.equal(arrows.run({ varcInts: { 1120: 1, 1119: 0 } }, poem).step.widgetHighlights[0].id, (810 << 16) | 9);
assert.equal(arrows.run({ varcInts: { 1120: 2, 1119: 1 } }, poem).step.widgetHighlights[0].id, (810 << 16) | 14);
assert.equal(arrows.run({ varcInts: { 1120: 1, 1119: 0 } }).step.widgetHighlights.length, 0);

const crypt = fixture("dragon_slayer_ii", "CryptPuzzle");
const plaque = {
  id: 49020930,
  staticChildren: [
    { text: "Arkney sat at the north of the table" },
    { text: "opposite the one with the axe" },
    { text: "The one with a crossbow asked the" },
  ],
};
const busts = {};
assert.equal(crypt.run({ widgets: [plaque] }, busts).id, crypt.n.takeRobertBust.ref);
assert.equal(crypt.run({ varbits: { 6152: 4 } }, busts).id, crypt.n.takeTristanBust.ref);
assert.equal(crypt.run({}).id, crypt.n.inspectTomb.ref);
