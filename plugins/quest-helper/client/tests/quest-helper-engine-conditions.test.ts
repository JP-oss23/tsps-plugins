import { strict as assert } from "node:assert";
import { adjustedQuantity, eventText, type Memory, checkRequirement, selectStep, requiredConditionVarbits, cyrisusEquipment } from "../game/plugins/questhelper/engine/Evaluate";

import { puzzleView } from "../game/plugins/questhelper/engine/Puzzles";
import { arravPath } from "../game/plugins/questhelper/engine/Arrav";
import { towerHint } from "../game/plugins/questhelper/engine/TowerOfLife";

type Row = Record<string, any>;
function check(node: Row, snapshot: Row, ...others: Row[]) {
  return checkRequirement({ stages: [], nodes: [node, ...others] }, 0, snapshot);
}

const equipped = { inventory: [{ id: 5, slot: 0, quantity: 2 }], equipment: [{ id: 6, slot: 5, quantity: 1 }] };
const charged = { type: "requirements.item.TeleportItemRequirement", id: 5, alternateItems: [6], charges: { 6: 3 }, isChargedItem: true, quantity: 5 };
assert.equal(check(charged, equipped), true);
assert.equal(check({ ...charged, mustBeUnequipped: true }, equipped), false);
assert.equal(check({ type: "requirements.item.NoItemRequirement", slots: ["EMPTY_HANDS"] }, equipped), false);
assert.equal(check({ type: "requirements.item.NoItemRequirement", slots: ["RING"] }, equipped), true);
assert.equal(check({ type: "requirements.item.NoItemRequirement", slots: ["ANY_INVENTORY"] }, equipped), false);

const skills = { AGILITY: { real: 65, boosted: 70 }, PRAYER: { real: 88, boosted: 0 } };
const skill = { type: "requirements.player.SkillRequirement", skill: "AGILITY", requiredLevel: 70 };
assert.equal(check(skill, { skills }), false);
assert.equal(check({ ...skill, canBeBoosted: true }, { skills }), true);
assert.equal(check({ type: "requirements.player.PrayerPointRequirement", level: 1 }, { skills }), false);
const prayer = { type: "requirements.player.PrayerRequirement", prayer: "PROTECT_FROM_MAGIC", varbitID: 42 };
assert.equal(check(prayer, { varbits: { 42: 1 } }), true);
assert.equal(check(prayer, { varbits: {} }), undefined);
const ship = { type: "requirements.player.ShipInPortRequirement", portId: 40, dockVarbits: [101, 102] };
assert.deepEqual(requiredConditionVarbits(ship), [101, 102]);
assert.equal(check(ship, { varbits: {101: 0, 102: 40} }), true);
assert.equal(check(ship, { varbits: {101: 0} }), undefined);
const quest = { type: "requirements.quest.QuestRequirement", questId: 56, requiredState: "IN_PROGRESS" };
assert.equal(check(quest, { questStates: {56: "FINISHED"} }), true);
assert.equal(check({ ...quest, minimumVarValue: 2, varPlayerID: 13 }, { varps: {} }), false);
assert.equal(check({ type: "requirements.var.VarplayerRequirement", varPlayerID: 3, operation: "EQUAL", values: [0] }, {varps:{}}), true);

const scene = { localPlayer: {index: 12}, npcs: [{id: 52, transformedId: 62, name: "Guard", interactingIndex: 65548}] };
assert.equal(check({type:"requirements.npc.NpcInteractingRequirement",npcIDs:[52]}, scene), true);
assert.equal(check({type:"requirements.npc.FollowerRequirement",followers:[52]}, {...scene,localPlayer:{index:13}}), false);
assert.equal(check({type:"requirements.npc.NpcRequirement",npcID:62,npcName:"Guard"}, scene), true);
const square = {perimeter:[[0,0],[0,8],[8,8],[8,0]]};
assert.equal(check({type:"requirements.zone.ZoneRequirement",zones:[{ref:1}],checkInZone:true}, {localPlayer:{x:3,y:4}},square), true);
assert.equal(check({type:"requirements.zone.ZoneRequirement",zones:[{ref:1}],checkInZone:true}, {localPlayer:{x:9,y:4}},square), false);
const widget = {groupId:10,childId:1,childChildId:7};
const widgets = [{id:655361, dynamicChildren:[{index:7,modelId:20,spriteId:21}],staticChildren:[{text:"First"},{text:"Second"}]}];
assert.equal(check({...widget,type:"requirements.widget.WidgetModelRequirement",id:20},{widgets}),true);
assert.equal(check({...widget,type:"requirements.widget.WidgetSpriteRequirement",id:21},{widgets}),true);
const text = {...widget,type:"requirements.widget.WidgetTextRequirement",childChildId:-1,checkChildren:true,min:0,max:1,text:["Second"]};
assert.equal(check(text,{widgets}),false);
assert.equal(check({...text,max:2},{widgets}),true);

const graph = {stages:[[0,{ref:0}]] as [number, {ref:number}][],nodes:[
  {kind:"step",type:"steps.PuzzleWrapperStep",steps:[[null,{ref:1}],[{ref:3},{ref:2}]]},
  {kind:"step",type:"steps.NpcStep"}, {kind:"step",type:"steps.ObjectStep"},
  {type:"requirements.ConfigRequirement",configKey:"solvePuzzles",configDefault:true},
]};
assert.equal(selectStep(graph,0,{}),2);
assert.equal(selectStep(graph,0,{config:{solvePuzzles:false}}),1);
const dialog = {...graph,nodes:[...graph.nodes.slice(0,3),{type:"requirements.npc.DialogRequirement",text:["hello"],talkerName:"{playerName}",mustBeActive:true,chatModalId:22}]};
const state = {localPlayer:{name:"Ada"},widgets:[{id:22}]};
const memory = {};
assert.equal(selectStep(dialog,0,state,memory,[{type:"chatMessage",typeId:114,message:"Ada|hello"}]),2);
assert.equal(selectStep(dialog,0,{...state,widgets:[]},memory),1);
const dream = {skills:{ATTACK:{real:75},STRENGTH:{real:75},RANGED:{real:99},MAGIC:{real:99}}};
assert.deepEqual(cyrisusEquipment(dream),[1149,4712,4714,2577,4151]);
assert.equal(check({type:"helpers.quests.dreammentor.CyrisusBankConditional"}, {...dream,varbits:{3627:15,3628:2,3629:27,3630:30,3631:19}}),true);
const wool = {
  variant: "SHEEP_SHEARER", root: {ref: 0}, stages: [],
  bindings: {totalBallsNeeded: {ref: 1}, totalWoolNeeded: {ref: 2}, skipIfFullInventory: {ref: 3}},
  nodes: [graph.nodes[1], {quantity: 20}, {quantity: 20}, {type: "requirements.ManualRequirement", shouldPass: false}],
};
const session: Memory = {};
selectStep(wool, 19, {inventory: Array(28).fill({id: 1, quantity: 1})}, session);
assert.equal(adjustedQuantity(wool.nodes[1], session), 2);
assert.equal(adjustedQuantity(wool.nodes[2], {}), 20);
assert.equal(checkRequirement(wool, 3, {}, session), true);
selectStep(wool, 19, {inventory: []}, session);
assert.equal(checkRequirement(wool, 3, {}, session), false);

const moon = {
  variant: "THE_FINAL_DAWN", root: {ref: 0}, stages: [],
  bindings: {placeRoots: {ref: 0}, inMoonPuzzleRoom: {ref: 1}, kindling: {ref: 2},
    northPlatformSolutionKnown: {ref: 3}, southPlatformSolutionKnown: {ref: 4}},
  nodes: [graph.nodes[1], {type: "requirements.ManualRequirement", shouldPass: true}, {quantity: -1}, {}, {}],
};
const moonSession: Memory = {};
const lit = {id: 56710, x: 1296, y: 9457, plane: 1};
const platform = {id: 56707, x: 1296, y: 9455, plane: 1};
selectStep(moon, 0, {varbits: {16677: 1}, objects: [lit]}, moonSession);
selectStep(moon, 0, {varbits: {16677: 1}, objects: [platform, lit, {...lit, x: 1289}]}, moonSession);
assert.deepEqual(eventText(moon, {}, 0, moonSession), ["Place 3 roots in the moon statue."]);
assert.equal(adjustedQuantity(moon.nodes[2], moonSession), 3);
selectStep(moon, 0, {varbits: {16677: 2}, objects: [platform]}, moonSession);
assert.equal(adjustedQuantity(moon.nodes[2], moonSession), -1);
const guides = require("../game/plugins/questhelper/engine/guides.json");
function trial(guide: Row, type: string, snapshot: Row, memory: Memory = {}, events: Row[] = []) {
  const ref = guide.nodes.findIndex((n: Row) => n.type.endsWith("." + type));
  assert.ok(ref >= 0, type);
  const testGraph = {nodes: guide.nodes, root: {ref}, stages: []};
  const selected = selectStep(testGraph, 0, snapshot, memory, events);
  assert.ok(selected != null);
  return puzzleView(testGraph, memory.path!, {snapshot}, memory, () => undefined);
}
const digSession: Memory = {};
const dig = (mask: number, events: Row[] = []) => trial(guides.the_enchanted_key, "EnchantedKeyDigStep",
  {varbits: {1391: mask}, localPlayer: {x: 2715, y: 3610}}, digSession, events);
const firstDig = dig(0, [{type: "chatMessage", typeId: 0, message: "The key is steaming."}]);
assert.deepEqual(firstDig.overrides.get(firstDig.step.definedPoint.ref)?.worldPoint, [2715,3610,0]);
assert.equal(dig(1).step.definedPoint, undefined, "collecting treasure resets the search");
assert.equal(dig(2046).overrides.size, 1);
const statue = trial(guides.recruitment_drive, "LadyTableStep", {varbits:{667:2}});
assert.deepEqual(statue.step.text, ["Click the Silver Halberd once it appears."]);
assert.deepEqual(statue.overrides.get(statue.step.definedPoint.ref)?.worldPoint, [2452,4979,0]);
const door = trial(guides.ictlharins_little_helper, "DoorPuzzleStep", {varbits:
  Object.fromEntries(Array.from({length:20}, (_, i) => [420 + i, 0]))});
assert.deepEqual(door.highlights, []);
assert.equal(towerHint("toweroflife.PressureMachine", {3351:0,3356:1}, () => undefined), (510 << 16) | 136);
assert.equal(towerHint("toweroflife.PipeMachine", {3343:1}, () => ({modelId:22547,originalX:170,originalY:69})), (511 << 16) | 17);
const cage: Row = {5: {hidden:false}, 7:{modelId:1}, 38:{hidden:false}, 56:{text:"2"}};
assert.equal(towerHint("toweroflife.Cage", {}, id => cage[id & 65535]), (509 << 16) | 32);
const pillars: Memory = {};
const shrine = (widgets: Row[], events: Row[] = []) => trial(guides.song_of_the_elves, "BaxtorianPuzzle",
  {widgets}, pillars, events).step;
assert.deepEqual(shrine([]).text, ["Inspect the marked pillar."]);
const solution = shrine([{id:15007747, text:"I am the 1st."}]);
assert.equal(guides.song_of_the_elves.nodes[solution.requirements[0].ref].name, "Nature rune");
const smoke = {type:"graphicsObjectCreated", id:86, x:2600, y:9909, plane:0};
const placed = [{id:12648450, text:"You place the Nature rune on the pillar."}];
assert.deepEqual(shrine(placed, [{...smoke, x:2605}]).text, solution.text);
assert.deepEqual(shrine(placed, [smoke]).text, ["Inspect the marked pillar."]);

const lock: Memory = {};
const solveDoor = (widgets: Row[]) => trial(guides.curse_of_arrav, "MetalDoorSolver", {widgets}, lock).step.text[0];
assert.equal(solveDoor([]), "Read the Code key in your inventory.");
assert.equal(solveDoor([{id:15007747, text:"It reads IFCB."}]), "Open the metal doors and solve the puzzle.");
const lockWidget = (child: number, modelId = -1) => ({id:(903<<16)|child, text:"-", modelId});
const lockSlots = [21,26,27,28,29].map(id => lockWidget(id));
assert.equal(solveDoor([...lockSlots,lockWidget(25,50542)]), "Click the Down button.");
assert.equal(solveDoor([...lockSlots,lockWidget(25,50567)]), "Click the Enter button.");
const floor = Array.from({length:144}, (_, i) => ({
  x: 3737 + Math.floor(i/12), y: 4709 + i%12, plane:0, id:i%12 === 4 ? 50294 : 50295 + Math.floor(i/12)%2,
}));
const route = arravPath({objects:floor, localPlayer:{plane:0}});
assert.deepEqual(route?.[0], [3748,4713,0]);
assert.deepEqual(route?.[11], [3737,4713,0]);
assert.equal(arravPath({objects:floor.slice(1), localPlayer:{plane:0}}),undefined);
console.log("Quest Helper engine conditions passed");
