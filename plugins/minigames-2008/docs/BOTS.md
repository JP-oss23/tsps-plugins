# Bots

Each game can be played with bots, as teammates and as opponents. They use the server's own Player SDK and Bots plugins. They see and click what a player can, and nothing in the games treats them differently.

| Game | Activity and plan | Script | Bots for one player |
| --- | --- | --- | --- |
| The Great Orb Project | `great-orb-project` | `great_orb_project` | Three in each team, you counted |
| Fist of Guthix | `fist-of-guthix` | `fist_of_guthix` | Eight in the waiting room, you counted: half with a sword, half with a bow |
| Stealing Creation | `stealing-creation` | `stealing_creation` | Five in each team, you counted |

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

- The setting `MinigamesOf2008:bots` turns the question off.
- Administrators can change the numbers, or run a plan, in `::bots`. Changes stay: the plugin only saves plans that the server doesn't have yet.
- `BOT_PLANS_RUN` and `DISABLE_PLAYER_BOTS` work as for other plans.

## What they do

- **Great Orb Project**: join a team, follow the portal, stand behind the altar and attract their orbs. By turns (one in five) they repel the orbs of the others and make barriers.
- **Fist of Guthix**: as the hunted take the stone, gather charge near the middle, move away from the hunter, and use bandages and the tele-orb when they are weak. They don't use the houses. As the hunter they chase and attack.
- **Stealing Creation**: gather clay, make a set of better tools for each class, bring what they make to the base. Some are fighters, who arm themselves and attack.

How well they play was decided by this plugin; it follows no source.

The files are in `server/src/bots/`. The server has no event for a plugin that brings plans, so `Bots.js` saves them with `bots:control` at startup.
