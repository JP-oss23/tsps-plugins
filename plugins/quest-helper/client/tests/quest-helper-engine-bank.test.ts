import { strict as assert } from "node:assert";
import { evaluate } from "../game/plugins/questhelper/engine/Guide";
import { present } from "../game/plugins/questhelper/engine/Present";

const snapshot = { inventory: [], equipment: [], bank: [], varbits: {}, varps: {}, widgets: [], npcs: [], objects: [] };
const request = { questKey: "cooks_assistant", snapshot };
const closed = evaluate(request, {});
assert.equal(closed?.status, "active");
assert.ok(!("bankTab" in closed!), "closed bank should not compute or send a tab");
const open = evaluate({...request, bankTab:true}, {});
assert.ok(open && "bankTab" in open && open.bankTab);
assert.deepEqual(open.bankTab.missingItems, [995,1931,1925,1944,1933,1927]);
assert.deepEqual(open.bankTab.sections.map(s => s.name),
  ["Recommended items", "Starting off", "Getting the Flour", "Getting the Milk", "Finishing up"]);
assert.deepEqual(open.bankTab.sections[0].items[0], {
  quantity:3, text:"Coins", displayId:995, itemIds:[995], details:"Necessary if you do not have a pot / bucket", met:false,
});

const item = (id:number, name:string) => ({kind:"condition", type:"requirements.item.ItemRequirement", id, name, quantity:1});
const ref = (ref:number) => ({ref});
const nodes = [
  {type:"steps.NpcStep", kind:"step", text:["Hello"]},
  {...item(1,"Any tool"), type:"requirements.item.ItemRequirements", logicType:"OR", itemRequirements:[ref(2),ref(3)]},
  item(1, "Hammer"), {...item(2,"Axe"), alternateItems:[3]},
  {...item(4,"Runes"),quantity:5}, item(5,"Food"),
  {...item(6,"Invisible"), conditionToHide:ref(7)},
  {kind:"condition",type:"requirements.ManualRequirement",shouldPass:true},
  {header:"Hidden", hideCondition:ref(7), requirements:[ref(2)]},
  {header:"Equipment", requirements:[ref(1),ref(4),ref(6)], recommended:[ref(5)]},
  {...item(7, "Tools"), type:"requirements.item.ItemRequirements", logicType:"AND", itemRequirements:[ref(2),ref(3)]},
];
const graph = {nodes, panels:[ref(8),ref(9)], items:[ref(10)], stages:[]};
const inventory = [{id:4,quantity:2}];
const bank = [{id:3,quantity:1},{id:4,quantity:2}];
const tab = present(graph,0,{snapshot:{...snapshot, inventory, bank}, bankTab:true})?.bankTab;
assert.ok(tab);
assert.deepEqual(tab.sections.map(s => s.name), ["Equipment"]);
assert.deepEqual(tab.sections[0].items[0], {quantity:1,text:"Axe",displayId:3,itemIds:[3],met:false});
assert.deepEqual(tab.sections[0].recommendedItems.map(i => i.displayId), [5]);
assert.deepEqual(tab.missingItems, [4], "GE excludes items already banked and panel-only recommendations");
const fallback = present({...graph, panels:[ref(8)]},0,{snapshot, bankTab:true})?.bankTab;
assert.equal(fallback?.sections[0].name, "Required items");
assert.deepEqual(fallback?.missingItems, [1,2]);
const empty = present({...graph, panels:[]},0,{snapshot, bankTab:true})?.bankTab;
assert.deepEqual(empty, {sections:[], missingItems:[]});
console.log("Quest Helper local bank and Grand Exchange tests passed");
