# TSPS Studio

Puts what you make in TSPS Studio on your server: weapons, armour, items, creatures, bosses, objects, animations, graphics, arenas, boss fights, cutscenes, spells and whole worlds. It all goes beside what the server already has. The OSRS map and everything in it stay as they are.

## Install

1. **Make the file.** In TSPS Studio, open what you made, go to its last step, **Finish**, and press **Make the file**. For a world, open **Worlds** and press **Make it for a server**. You get one zip, for example `ember-blade.zip`, with everything it needs inside.
2. **Put the zip in `server/data/studio`** on your server. Make that folder if it is not there. You do not have to unpack the zip, and you can put in as many as you like.
3. **Install this plugin** from the **Plugins** panel and restart the server.
4. **Look in the server's log** for a line about each file:

   ```
   [tsps-studio] Ember blade (ember-blade.zip): 1 item.
   ```

To update something, replace its zip and restart. To take it out, delete the zip and restart.

## Using it in the game

| What | How to get at it |
| --- | --- |
| Anything | Type `::studio` as an administrator. It lists everything and the number it has on this server. |
| Weapons, armour, items | Spawn them by that number, or let a creature of yours drop or sell them. |
| Creatures and bosses | They stand where you put them in the Studio. |
| Objects | Place them by that number in the map editor. |
| Arenas | An administrator types the arena's command, which `::studio` shows, to go in and out. |
| Boss fights | Players use the door you chose in the Studio, or type the fight's command. `::studio` shows it. |
| Cutscenes | They play in their boss fight. An administrator can type a cutscene's command to see it. |
| Spells | An administrator types `::spell <name>`. A boss casts its own. |
| A world | Everybody can type `::world` to go there and to come back. Whoever came from a house, an arena, a boat or the Wilderness comes back at the server's start. |
| A world's map | Press the world map button while you are there, or type `::worldmap`. |
| A world's ships | Speak to the shipwright at a harbour. Boats work there as at any of the game's ports. |
| The caves under a world | Take a portal in one of the nine towns that have one. |

## Where a world lies

On map columns 52 to 99 of rows 166 to 199, which are empty in the game's own map. That is as far as game clients draw. Two squares at the outer edge of the sea belong to the game already, and the game keeps them.

The caves under it lie on columns 82 to 93, on rows 138 to 147 and 152 to 161.

## The Emberdeep

The caves under a world are a wilderness: **players can attack each other everywhere in them**, except in Lantern Hold in the middle.

- The portals lead in and never out, and nothing teleports out. The portal says so before a player steps through.
- The ways out are rifts. Three are always open, each for ten minutes, and each leads to one town. Stepping through takes about ten seconds, and a hit stops it.
- Creatures and gathering there give living embers. Whoever dies drops them all. Carried out through a rift they become emberstones, which players keep and trade.
- Eight lairs lie one level further down.

If you do not want this on your server, turn off **The caves under a world**.

## Ships

Every harbour of a world is a port for the game's Sailing, beside the game's own ports. Players need the Pandemonium quest and the Sailing level of the port, as everywhere.

- The client's list of boats shows the name of one of the game's ports for a boat that lies in your world. Messages have the right name.
- There are no port tasks there: those go between the game's own ports.
- No sea leads from the game's map to the world. A boat gets there when it is summoned, or recovered by a shipwright.

## Changing a world in the map editor

You can change the land and the objects of a world, and what you save stays: your squares are used in place of the world's, also after you update the world.

- Log in first and press **Ctrl+E**. From the welcome screen the editor does not know the world's own objects yet.
- You can add people and creatures. The world's own do not show in the editor's list, so you cannot move or remove them there yet.

## Settings

Open the **Plugins** panel, find **TspsStudio** and open **Plugin settings**. Press **Save and restart** after a change. Everything is on to begin with. What you turn off keeps its numbers, so you can turn it on again later.

| Setting | What it does |
| --- | --- |
| Items | Weapons, armour and other items. Off: none are loaded, and nothing drops or sells them. Best while no player owns any. |
| Creatures | Creatures, bosses and people. Off: none are loaded, and nobody stands in a world. |
| Objects | Off: only the objects that a world or an arena needs are loaded. |
| Animations | Off: only the animations that something else needs are loaded. |
| Graphics | Off: only the graphics that a creature's attacks need are loaded. |
| Arenas | Off: only the arenas that a boss fight or a cutscene needs are loaded. |
| Boss fights | Off: no boss fights, and no commands or doors into them. The bosses themselves are creatures. |
| Cutscenes | Off: only the cutscenes in a boss fight play. |
| Spells | Off: only the spells that a boss fight casts are loaded. |
| Worlds | Off: no world is loaded. To let players leave first, turn off World open to players instead. |
| Changes to the game's own things | Off: what the Studio changed about the game's own creatures, objects and items is as it was. |
| Hair and clothes | Off: no new hair or clothes. They need a TSPS that takes them. |
| Files to leave out | Names of files in `server/data/studio` that are not loaded, with commas between them. For example: `ember-blade, cinder-king`. |
| World | Which world to load when there is more than one, by its id. A server has one world of this kind at a time, because they all lie on the same map squares. |
| The caves under a world | Off: there is no way in, and whoever logged out there is taken up at login. |
| Ships | Off: a world's harbours are not ports, and nobody sells boats there. |
| World map | Off: the map button shows the game's own world, also to players in yours. |
| World open to players | Off closes `::world`. Whoever is still in the world is taken back when they next log in. |

## Numbers

Everything in the game has a number. When something on your server already uses one that a file came with, the thing in the file gets a free one. It keeps that one from then on, also when you add more files later: `server/data/saves/studio-<name>-numbers.json` remembers it. Keep those files in your backups, because players' items and squares saved in the map editor hold these numbers.

A server has about 1,400 object numbers to give away. The last 200 stay free for the game's own seasonal events. Pieces of a world's scenery that nobody can click share numbers. If they still run out, the objects seen least are left out and the log says how many.

## Before you remove a world

Turn **World open to players** off and leave the plugin on for a while, so that players who logged out in the world are taken back.

## What to know

- A world made before this version has no pictures for its map. Make it again in the Studio to get them.
- Fog in a cutscene is not shown, and nobody can leave a cutscene while it plays.
- Players have no spellbook button for a spell from the Studio.
- New hair and body clothes need a TSPS that takes them. Without it they are left out, and the log says so.
- A new look or name for one of the game's own things needs a TSPS that takes definitions below number 50000. Today's does not: the thing stays as it was, stats changed along with it are left out too, and the log says so. Changing only stats or examine text works.

## Is a file from somebody else safe?

A file holds only data: numbers, names, shapes and pictures. The plugin never runs anything from it, reads nothing outside it, and only passes on map pictures that are pictures. It cannot take over a command that your server already has. A file can still put things on your server that you do not want, such as a creature that is too strong, so look at it on a test server first.

## When something does not load

The server starts without it, and the log says why on a line that begins with `[tsps-studio]`.

| Message | What to do |
| --- | --- |
| `nothing to load yet` | Put a zip from the Studio in `server/data/studio`. |
| `it is cut short` or `it is not whole` | Copy the zip again. |
| `is the same pack` | You have it twice, for example as a zip and as a folder. Delete one. |
| `there are 2 worlds` | Name one in the **World** setting. |
| `is in use on this server` | Nothing to do. The file wanted a command that you already have, so its own became `::studio-<name>`. |
| `players hold it as item …` | Something else on your server has the number of an item that players may own, so the item is left out. Give the other thing another number, and the item comes back. |
| `it has format …` | Update the plugin, or export it again from a newer Studio. |

## For developers

`src/` is the source; `TspsStudio.plugin.js` is built from it with `node scripts/check-bundles.mjs --write tsps-studio`. The Studio writes `src/Creature.js`, `src/Room.js`, `src/Change.js`, `src/Rules.js` and `src/rules/` (`npm run world -- loader <folder>`), so change those there. Run the tests with `node --test plugins/tsps-studio/test/*.test.cjs`.
