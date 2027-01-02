# Bots

Each game can be played with bots, as teammates and as opponents. They use the server's own Player SDK and Bots plugins. They see and click what a player can, and nothing in the games treats them differently.

| Game | Activity and plan | Script | Bots for one player |
| --- | --- | --- | --- |
| The Great Orb Project | `great-orb-project` | `great_orb_project` | Three in each team, you counted |
| Fist of Guthix | `fist-of-guthix` | `fist_of_guthix` | Twelve in the waiting room, you counted |
| Stealing Creation | `stealing-creation` | `stealing_creation` | Six in each team, you counted |

## Allow them

A world says which bots may log in with the setting `Bots:allowedActivities`. The list that comes with the server **doesn't have these three**. Until they are in it nobody is asked about bots, and the server log says so at startup. Put this in `server/data/definitions/world.local.json` (it replaces the list, so keep what you want to keep):

```json
{
  "pluginConfig": {
    "Bots:allowedActivities": ["bounty-hunter", "last-man-standing", "castle-wars", "soul-wars", "pest-control", "great-orb-project", "fist-of-guthix", "stealing-creation"]
  }
}
```

## Use them

Go to the guild, the waiting room or a pen. The bots come in by the same ways as you. The game asks once: *Yes, add bots* or *No, players only*. The bots leave when no player is there.

- The setting `GopFogScMinigames:bots` turns the question off.
- Administrators can change the numbers, or run a plan, in `::bots`. Changes stay: the plugin only saves plans that the server doesn't have yet.
- `BOT_PLANS_RUN` and `DISABLE_PLAYER_BOTS` work as for other plans.

## Who they are

No two in a team are alike. Each has gear, levels and ways of their own, and the server gives every bot its own face, hair and clothes.

**Fist of Guthix.** All about equally strong, as anyone may meet anyone. *Bold* ones stay in the middle, hit with their special attack at once and heal late. *Careful* ones run early, pray against the hunter's weapon and keep the special attack for a quarry that is hurt.

| Name | Fights with | Wears | Temper |
| --- | --- | --- | --- |
| Whip | Abyssal whip, rune defender | Neitiznot, fighter torso, dragon | Bold |
| Ranger | Magic shortbow | Black dragonhide, Robin Hood hat | Careful |
| Druid | Fire Wave | Druidic mage robes of this game, Guthix cape | Careful |
| Dharok | Greataxe | Dharok's | Bold |
| Scimmy | Dragon scimitar | Rune, berserker shield of this game | Steady |
| Bolty | Rune crossbow | Dragonhide, spikeshield of this game | Steady |
| Ahrim | Water Wave | Ahrim's, Saradomin cape | Careful |
| Viking | Dragon battleaxe | Berserker helm, fighter torso | Bold |
| Verac | Flail | Verac's | Steady |
| Granite | Granite maul | Granite | Bold |
| Karil | Karil's crossbow | Karil's | Careful |
| Battlemage | Earth Wave, ancient staff | Battle robes of this game | Steady |

**The Great Orb Project.** Level 52 to 99 Runecraft, and a robe of another kind in each team. The **Apprentice** nearly only pulls orbs, the **Keeper** keeps the others' orbs away half of the time, the **Crafter** in the robes of this game does a bit of both. An administrator can add the **Master**, with the cape of level 99, and the **Ghost**.

**Stealing Creation.** Nobody brings anything, so here the levels differ. The **Miner**, **Trapper**, **Lumber** and **Angler** are masters of one skill and go first for its clay. The **Blade** makes a scimitar and plate, the **Archer** a bow, arrows and leather, and they go hunting for the other team.

To change them, see `server/src/bots/Characters.js`, or edit the rows of a plan in `::bots`.

## What they do

- While they wait they spread out and stroll a little.
- **Great Orb Project**: join a team, follow the portal that the hint arrow is on (that of an earlier game can still be open), stand behind the altar and attract their orbs, by turns repel the orbs of the others and make barriers.
- **Fist of Guthix**: as the hunted take the stone, gather charge near the middle, move away from the hunter, and use bandages and the tele-orb when they are weak. They don't use the houses. As the hunter they chase and attack with a prayer, spells and special attacks.
- **Stealing Creation**: gather clay, make a set of better tools for each class, bring what they make to the base. Fighters arm themselves first.
- Now and then one says "gl" before a match or "gg" after it.

How well they play was decided by this plugin; it follows no source.

The files are in `server/src/bots/`. The server has no event for a plugin that brings plans, so `Bots.js` saves them with `bots:control` at startup. A plan finds only the server's own items by name, so a bot's setup lists this plugin's items in an attribute, and the plugin puts them on.
