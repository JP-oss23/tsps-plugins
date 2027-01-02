"use strict";

// Small companies that are summoned with a pouch, next to a familiar. Their pouches and scrolls are rows in
// familiars.json, and the Summoning plugin makes and shows those. Everything after the pouch is in companies/.

const { summoning } = require("./Game.js").summoning("Data");
const Details = require("./Game.js").summoning("Details");
const Companies = require("./companies/Companies.Companies.js");
const Work = require("./companies/Work.Companies.js");
const Specials = require("./companies/Specials.Companies.js");
const Orders = require("./companies/Orders.Companies.js");
const Orb = require("./companies/Orb.Companies.js");
const Tab = require("./companies/Tab.Companies.js");
const Upgrade = require("./companies/Upgrade.Companies.js");
const List = require("./companies/List.Companies.js");

/** The skills that a company can give hidden levels for. */
const BOOSTS = ["FARMING", "FISHING", "MINING", "THIEVING", "WOODCUTTING"];

module.exports = {
  start(api) {
    const skill = summoning(api.core), levelOf = (player) => player.getSkillManager().getMaxLevel(skill);
    const gain = (player, experience) => player.getSkillManager().addExperiences(skill, experience);
    Companies.start(api);
    Work.start(api);
    api.onCustomEvent("combat:attack-owned", (event) => {
      const answer = Companies.refusal(event.player, event.npc);
      if (answer === true) event.allow = true;
      else if (answer) event.message ??= answer;
    });
    const boosted = new Map(BOOSTS.map((name) => [api.core.Skill[name], name]));
    api.onCustomEvent("skills:roll-boost", (roll) => { if (boosted.has(roll.skill)) roll.boost += Companies.boostOf(roll.player, boosted.get(roll.skill)); });
    Specials.start(api);
    Orders.start(api, gain);
    Orb.start(api, levelOf);
    Tab.start(api);
    Upgrade.start(api, levelOf, gain);

    const openPage = (player, familiar) => {
      Tab.openPage(player, familiar);
      Details.openTab(player);
    };
    // The whistle of Summoning is for the companies too.
    api.onCustomEvent("summoning:call", (call) => {
      if (!Companies.of(call.player).length) return;
      call.handled = true;
      Companies.call(call.player);
    });
    api.onCustomEvent("summoning:company-summon", (call) => {
      call.handled = Companies.summon(call.player, call.row, levelOf(call.player), Upgrade.levelOf(call.row, call.item));
    });
    api.onCustomEvent("summoning:company-cast", ({ player, row }) => {
      const company = Companies.of(player).find((one) => one.row === row);
      if (company) Specials.cast(player, company, gain);
      else player.sendMessage(`You need a company of ${row.name.toLowerCase()} for that scroll.`);
    });

    api.onNpcInteraction((event) => {
      const owned = Companies.memberOf(event.npc);
      if (!owned) return;
      event.handled = true;
      const { player } = event, { company } = owned;
      if (owned.player !== player) return player.sendMessage("This is not your company.");
      if (event.clickType === 3) Companies.order(company, Companies.FOLLOW);
      else if (event.clickType === 4) Specials.cast(player, company, gain);
      else if (event.clickType === 5) Orders.only(player, company, () => Orders.ORDERS.dismiss(player));
      else {
        Orders.tickOnly(player, Orders.keyOf(company));
        openPage(player, null);
      }
    });

    List.start(api, openPage);
    // The options of the Summoning orb are for who is ticked in the tab, and a click on it shows who is out.
    const orb = { details: List.press, call: Orders.ORDERS.call, cast: Orders.ORDERS.special, dismiss: Orders.ORDERS.dismiss };
    api.onCustomEvent("summoning:orb", (event) => {
      if (event.handled || !orb[event.action] || !Companies.of(event.player).length) return;
      event.handled = true;
      orb[event.action](event.player);
    });

    const command = (player, parts) => {
      if (parts[1] === "orb") Orb.close(player);
      else if (parts[1] === "look") Orb.look(player, ...parts.slice(2, 5).map(Number));
      else Orders.command(player, parts, openPage);
    };
    // What the client plugin asks. Everything in it is checked there, as with a command.
    api.onCustomEvent("summoning:companion-order", ({ player, parts }) => command(player, ["company", ...parts]));
    api.registerCommand("company", ({ player, parts }) => {
      command(player, parts);
      return true;
    }, undefined, "Gives an order to the summons that are ticked: follow, hold, guard, call, bring, special, dismiss, select all");
  },
};
