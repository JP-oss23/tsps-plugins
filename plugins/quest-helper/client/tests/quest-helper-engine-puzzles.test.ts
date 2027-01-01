import { strict as assert } from "node:assert";
import { selectStep, type Memory } from "../game/plugins/questhelper/engine/Evaluate";
import { present } from "../game/plugins/questhelper/engine/Present";

const guides = require("../game/plugins/questhelper/engine/guides.json");
type Row = Record<string, any>;
// Start at a real exported puzzle node so the test is independent of how a player reached it.
function puzzle(quest: string, type: string) {
  const guide = guides[quest];
  const ref = guide.nodes.findIndex((n: Row) => n.type.endsWith("." + type));
  assert.ok(ref >= 0, type);
  const graph = { ...guide, stages: [[0, {ref}]] };
  return (state: Row, memory: Memory = {}, events: Row[] = []) => {
    const snapshot = { inventory: [], widgets: [], varbits: {}, ...state };
    const id = selectStep(graph, 0, snapshot, memory, events);
    assert.notEqual(id, undefined);
    return present(graph, id!, {snapshot, events, questKey:quest}, memory)!.activeStep;
  };
}

const incantation = puzzle("demon_slayer", "IncantationStep");
const menu = { id: (219 << 16) | 1, dynamicChildren: [null, null, {text:"Aber"}] };
const state = {varbits:{2562:3,2563:1,2564:0,2565:2,2566:4}, widgets:[menu]};
const session = {};
assert.equal(incantation(state, session).dialogueChoices[0].text, "Purchai");
assert.equal(incantation(state, session).dialogueChoices[0].text, "Purchai");
assert.equal(incantation(state, session, [{type:"widgetLoaded",groupId:219}]).dialogueChoices[0].text, "Aber");
assert.equal(incantation(state).dialogueChoices[0].text, "Purchai");
assert.equal(incantation({}).text[1], "Incantation is currently unknown.");

const flight = puzzle("enlightened_journey", "TaverleyBalloonFlight");
const directions = [5,6,7,8,9].map(y => flight({varbits:{2884:1,2882:0,2883:y}}).text[0]);
assert.equal(new Set(directions).size, 5);

const dung = puzzle("my_arms_big_adventure", "AddDung");
assert.equal(dung({varbits:{2791:2}}).requirements[0].quantity, 1);
assert.equal(dung({varbits:{2791:0}}).requirements[0].quantity, 3);

const door = puzzle("secrets_of_the_north", "SolveDoorCode");
const code = {1113:3,1114:5,1115:9,1116:4,1117:7};
assert.equal(door({varcInts:code}).widgetHighlights[0].id, (809 << 16) | 5);
assert.equal(door({varcInts:{...code,1113:4}}).widgetHighlights[0].id, (809 << 16) | 3);
assert.equal(door({}).widgetHighlights.length, 0);

const chest = puzzle("fallen_from_grace", "ArrowChestPuzzleStep");
assert.equal(chest({varcInts:{1120:1,1119:1}}).widgetHighlights[0].id, (810 << 16) | 8);
assert.equal(chest({varcInts:{1120:1,1119:2}}).widgetHighlights[0].id, (810 << 16) | 14);

const tomb = puzzle("beneath_cursed_sands", "TombRiddle");
const urns = {13862:0,13861:0,13860:0,13859:0};
const reading = {};
const plaque = {id: (749 << 16) | 2, staticChildren: [
  {text:"The god of health arrived just before the god of isolation."},
  {text:"To the one that arrived first, he offered a necklace. The one that was offered some linen."},
]};
assert.match(tomb({varbits:urns,widgets:[plaque]},reading).text[0], /four emblems/);
assert.match(tomb({varbits:{13862:2,13861:4,13860:3,13859:1}},reading).text[0], /Pull the lever/);
assert.match(tomb({varbits:urns}).text[0], /read it/);

const repair = puzzle("troubled_tortugans", "RepairTown");
const broken = {18327:0,18328:0,18329:0,18330:0,18331:0,18332:0};
assert.match(repair({varbits:broken}).text[0], /Gather sea shells/);
assert.match(repair({varbits:broken, inventory:[{id:31395,quantity:6}]}).text[0], /Tortugan scutes/);
const full = Array.from({length:28},()=>({id:1,quantity:1}));
assert.notEqual(repair({varbits:broken,inventory:full}).text[0],
  repair({varbits:{...broken,18327:2},inventory:full}).text[0]);

const valves = puzzle("hazeel_cult", "HazeelValves");
const near = {localPlayer:{x:2562,y:3247,plane:0}};
const quest = {};
assert.match(valves(near,quest).text[0], /Clocktower/);
assert.match(valves({...near,widgets:[{id:15007747,text:"You turn the valve to the right."}]},quest).text[0], /Carnillean/);
assert.match(valves(near).text[0], /Clocktower/);

const pipes = puzzle("elemental_workshop_ii", "ConnectPipes");
const inlets = [17170474,17170469].map((id,i)=>({id,bounds:{x:i*20,y:i*10,width:10,height:8}}));
assert.equal(pipes({}).overlays.length,0);
assert.deepEqual(pipes({widgets:inlets}).overlays,[{kind:"line",x:5,y:4,x2:25,y2:14}]);

const fragments = puzzle("the_slug_menace", "PuzzleStep");
const selected = {12155:1,12157:0,12159:0};
assert.equal(fragments({varbits:selected,varps:{}}).widgetHighlights[0].id,(462<<16)|8);
assert.equal(fragments({varbits:selected,varps:{878:1}}).widgetHighlights[0].id,(462<<16)|3);
assert.deepEqual(fragments({varbits:selected,varps:{878:1,879:1}}).widgetHighlights.map((w:Row)=>w.child),[3,3]);

const rock = puzzle("between_a_rock", "PuzzleStep");
const schematic = [11,6,8].map((id,i)=>({id:(113<<16)|id,originalX:215,originalY:170,animationId:1856+4*i}));
assert.equal(rock({widgets:schematic,varps:{}}).widgetHighlights[0].id,(114<<16)|24);
assert.equal(rock({widgets:schematic,varps:{261:1}}).widgetHighlights[0].id,(114<<16)|32);

const flags = puzzle("ghosts_ahoy","DyeShipSteps");
const flagSession = {};
const ship = {localPlayer:{x:3619,y:3543,plane:2}};
const mast = (text:string) => flags({...ship,widgets:[{id:15007747,text}]},flagSession);
assert.match(mast("The top half of the flag is coloured purple.").text[0],/Mast/);
mast("The bottom half of the flag is coloured yellow.");
const firstDye = mast("The skull emblem is coloured red.");
assert.match(firstDye.text[0],/purple/);
assert.ok(firstDye.inventoryHighlights.includes(1773));
assert.equal(flags({...ship,widgets:[{id:12648450,text:"You dye the top of the flag purple."}]},flagSession).dialogueChoices[0].text,"Bottom half");
assert.match(flags(ship).text[0],/Mast/);

const egg = puzzle("scrambled","EggSolver");
const bounds = {x:10,y:20,width:50,height:50};
const pieces = (rotationY?: number) => egg({widgets:[{id:60424192,bounds},
  {id:60424199,dynamicChildren:[null,{bounds,rotationY,modelId:57106}]}]}).overlays;
assert.equal(pieces().length,1);
assert.equal(pieces(1536)[1].text,"click to rotate 2 times");
assert.deepEqual(pieces(0)[2],{kind:"rect",x:204,y:141,width:50,height:50});

const energy = puzzle("temple_of_the_eye","RuneEnergyStep");
const attempt = {};
const touch = (message:string) => energy({},attempt,[{type:"chatMessage",typeId:0,message}]);
touch("The earth energy reacts strangely to your touch.");
touch("The fire energy reacts strangely to your touch.");
assert.deepEqual(touch("The law energy does not respond to your touch.").targets[0].ids,[43768]);
assert.deepEqual(touch("The earth energy reacts strangely to your touch.").mapPoint,{x:3040,y:4830,plane:0});
assert.equal(energy({}).targets[0].ids.length,6);

const statues = puzzle("a_kingdom_divided","StatuePuzzle");
const panel = {id:15007747,text:"Shayzien, Arceuus, Hosidius, Lovakengj, Piscarilius."};
const town = {localPlayer:{x:1770,y:3680,plane:0},widgets:[panel]};
const empty = {12306:0,12307:0,12308:0,12309:0};
assert.match(statues({...town,varbits:empty}).text[0],/Shayzien/);
assert.match(statues({...town,varbits:{...empty,12306:3}}).text[0],/Arceuus/);
assert.match(statues({...town,varbits:{...empty,12306:1}}).text[0],/wrong order/);
const rose = puzzle("a_kingdom_divided","StonePuzzleStep");
const stones = {};
const clues = ["E3","R4","O0","S5"].map(value => rose({
  localPlayer:{x:1670,y:3577,plane:0}, widgets:[{id:15007747,text:"A stone reads '"+value+"'"}],
},stones));
assert.equal(clues[3].text[1],"Enter code: 4053");

const numbers = puzzle("lunar_diplomacy","NumberChallenge");
assert.match(numbers({varbits:{2417:4,2421:0}}).text[0],/two/);
assert.match(numbers({varbits:{2417:4,2421:1}}).text[0],/zero/);
const mimic = puzzle("lunar_diplomacy","MimicChallenge");
assert.match(mimic({varbits:{2419:0,2420:3}}).text[0],/Talk/);
assert.match(mimic({varbits:{2419:1,2420:3}}).text[0],/dance/);
const dice = puzzle("lunar_diplomacy","ChanceChallenge");
assert.match(dice({varbits:{2411:12,2399:0,2400:0,2401:0,2402:0,2403:0,2404:0}}).text[0],/centre east/);
const lunar = puzzle("lunar_diplomacy","BringLunarItems");
const handed = {2436:0,2437:0,2438:0,2439:0,2440:0,2441:0,2442:0,2443:0};
assert.equal(lunar({varbits:handed}).requirements.length,9);
assert.equal(lunar({varbits:{...handed,2437:1}}).requirements.length,8);
const clouds = puzzle("lunar_diplomacy","MemoryChallenge");
const trail = {};
const walk = (y:number) => clouds({varbits:{2412:255,2413:0,2414:0,2415:0},localPlayer:{x:1731,y,plane:2}},trail)
  .targets.filter((t:Row) => t.marked).length;
assert.equal(walk(5106),0);
assert.equal(walk(5108),1);
assert.equal(walk(5106),2);
assert.equal(walk(5108),2);

const flow = puzzle("sins_of_the_father","ValveStep");
const valveState = {};
const south = {localPlayer:{x:3621,y:3360,plane:0}};
assert.match(flow(south,valveState).text[0],/Old Note/);
const valveHint = flow({...south,widgets:[{id:40960007,text:"18 gallons"}]},valveState);
assert.match(valveHint.text[0],/south valve to 1/);
assert.equal(valveHint.choiceRules[0].groupId,187);
assert.match(flow({...south,widgets:[{id:15007747,text:"You set the valve to 1."}]},valveState).text[0],/north valve to 2/);
const grid = puzzle("sins_of_the_father","DoorPuzzleStep");
const sums = [19,26].flatMap(offset=>[1,2,3,4,5].map((n,i)=>({id:(665<<16)|(offset+i),text:String(n)})));
assert.deepEqual(grid({widgets:[{id:43581472},...sums]}).widgetHighlights.map((w:Row)=>w.child),[0,6,12,18,24]);
assert.equal(grid({widgets:[{id:43581472}]}).widgetHighlights.length,0);

const altar = puzzle("the_forsaken_tower","AltarPuzzle");
const tower = {localPlayer:{x:1380,y:3823,plane:2},config:{solvePuzzles:true}};
const move = (west:number,centre:number,east:number) => altar({...tower,varbits:{7847:west,7848:centre,7849:east}}).text[0];
assert.match(move(15,0,0),/west/i);
assert.match(move(14,0,0),/east/i);
assert.match(move(0,14,0),/centr/i);
assert.match(move(0,0,15),/restart/i);

const jug = puzzle("the_forsaken_tower","JugPuzzle");
const liquids = {};
const mix = (text:string) => jug({
  localPlayer:{x:1380,y:3823,plane:0},config:{solvePuzzles:true},varbits:{7798:0},
  inventory:[22763,22764,590].map(id=>({id,quantity:1})),widgets:[{id:12648450,text}],
},liquids).text[0];
mix("The 8-gallon jug is empty.");
assert.match(mix("The 5-gallon jug is empty."),/Fill the 5-gallon/);
assert.match(mix("You fill up your 5-gallon jug"),/Use the 5-gallon/);
assert.match(mix("You add 3 gallons of coolant to your 8-gallon jug. It now contains 8 gallons of coolant. Your 5-gallon jug is left with 2 gallons of coolant."),/empty it/);

const note = puzzle("the_forsaken_tower","PotionPuzzle");
const refinement = {localPlayer:{x:1380,y:3823,plane:1},config:{solvePuzzles:true},varbits:{7799:2}};
assert.match(note({...refinement,widgets:[{id:19070986,text:"Water is next to Cleansing fluid."}]}).text[0],/Fluid 3/);
assert.match(note({...refinement,widgets:[{id:19070987,text:"Cleansing fluid is directly right of water."}]}).text[0],/Fluid 5/);
const electricity = puzzle("the_forsaken_tower","PowerPuzzle");
const cells = Object.fromEntries(Array.from({length:36},(_,i)=>[7811+i,0]));
const turn = (value:number) => electricity({varbits:{...cells,7815:value}}).widgetHighlights.some((w:Row)=>w.child===4);
assert.equal(turn(2),false);
assert.equal(turn(1),true);

const boss = puzzle("mage_arena_ii","MageArenaBossStep");
const device = {localPlayer:{x:3185,y:3791,plane:0},varbits:{6062:105,6063:0,6064:0,6065:0}};
const readingEvent = {type:"chatMessage",typeId:0,message:"The enchanted symbol is visibly shaking."};
const tracking = {};
assert.equal(boss(device,tracking,[{type:"dialogueChoice",text:"Guthix"},readingEvent]).mapPoint,undefined);
const located = boss(device,tracking,[{type:"dialogueChoice",text:"Saradomin"},readingEvent]);
assert.deepEqual(located.mapPoint,{x:3185,y:3791,plane:0});
assert.match(located.text[0],/Protect from Magic/);
assert.equal(boss({...device,varbits:{...device.varbits,6062:106}},tracking).mapPoint,undefined);
assert.deepEqual(boss({...device,varbits:{...device.varbits,6064:1,6065:1}},{},[readingEvent]).mapPoint,located.mapPoint);

const castle = puzzle("the_blood_moon_rises","CastleDrakanRoomStep");
const room = (id:number) => castle({varbits:{15489:0,15499:id,15534:53}}).text[0];
assert.match(room(43),/back through the door/);
assert.match(room(42),/solve its mixture puzzle/);
assert.match(room(99),/lost track/);
const clock = puzzle("the_blood_moon_rises","DrakanClockSolver");
const hands = (big:number,small:number) => clock({
  varbits:{15514:big,15513:small},widgets:[10,11,14,15].map(i=>({id:(963<<16)|i,bounds})),
});
assert.equal(hands(9,9).overlays[0].text,"2");
assert.equal(hands(5,9).widgetHighlights[0].id,(963<<16)|11);
assert.equal(hands(11,10).widgetHighlights[0].id,(963<<16)|15);
assert.equal(hands(11,9).widgetHighlights.length,0);
const books = puzzle("the_blood_moon_rises","GildedBookPuzzle");
const shelf = (order:number[]) => books({
  varbits:Object.fromEntries(order.map((value,i)=>[15550+i,value])),
  widgets:[{id:63045637,dynamicChildren:order.map((_,i)=>({bounds:{...bounds,x:10*i}}))}],
});
assert.deepEqual(shelf([1,4,3,2,5,6,7,8]).widgetHighlights.map((w:Row)=>w.child),[3,1]);
assert.equal(shelf([1,2,3,4,5,6,7,8]).text[0],"Close the widget");
console.log("Quest Helper puzzle state, dynamic requirements and lock widgets passed");
