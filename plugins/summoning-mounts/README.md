# Mounts for Summoning

By JP-oss23.

Four familiars that you can fly on. Needs [`summoning-native`](../summoning-native).

## How to play

1. **Make the pouch** at the Summoning obelisk, as any other familiar's (table below). You need Summoning 86 for the eagle.
2. **Summon it.** Click **Summon** on the pouch.
3. **Take off.** Stand outside and press **Fly** (the arrow up) in the familiar's tab, or right-click the familiar. You climb on and it rises.
4. **Fly.** Click where you want to go, also over water. A white arrow shows the way.
5. **Fight.** Attack with a bow, a thrown weapon or a spell. Your mount joins in. For its special move press **Cast** in the tab and click the target.
6. **Land.** Press **Land** (the arrow down). It puts you down at the nearest place with room.

## The mounts

| Familiar | Summoning | Pouch: a crimson charm, a pouch and | Normal attack | Scroll and special move |
|---|---|---|---|---|
| Spirit eagle | 86 | 190 shards, gryphon feather | Pushes air with its wings, up to 19 | **Boulder drop** (20 points, only in the air): a rock appears in its claws and falls on one target for 40 to 90 |
| Spirit dragon | 90 | 200 shards, red dragonhide | Dragonfire, up to 20 | **Wall of fire** (15 points, only in the air): a breath draws a line of nine tiles with the target in the middle, 30 to 60 each. The tiles burn for 9 ticks: who stands in them or walks through takes 10 to 22, and again every other tick |
| Spirit frost dragon | 94 | 205 shards, frost dragon bones | Ice, up to 21 | **Wall of ice** (15 points, only in the air): the same line, 25 to 55 each. Who touches it in the next 5 ticks takes 10 to 22. Whoever it hits can't move for 8 ticks |
| Spirit King Black Dragon | 98 | 220 shards, black dragonhide | Dragonfire, up to 24 | **Three breaths** (15 points, on land too): one from each head, 15 to 40 each |

Each stays for an hour.

## Install

1. The server needs TSPS with the content hooks (Docs: `docs/custom-content.md` in TSPS).
2. Install the release ZIP through **Plugins** (first `summoning-native`, then this one) and restart the server.
3. Let the world require the **Summoning client plugin**, which draws the flight, the rider and the shots. In `server/data/definitions/world.json`:

   ```json
   "clientProfile": { "required": ["summoning"] }
   ```

   Or pick it in the world's settings, under **Client → Required plugins**. Nobody can take off before their client says that it is there: they get a message that says what is missing. When it stops during a flight, they are put on the ground.

From a checkout of this repository:

```sh
npm ci
python3 scripts/package-plugin.py summoning-mounts
```

Upload `dist/summoning-mounts-1.0.0.zip`.

## Flying

1. **Take off.** Press *Fly* (the arrow up) in the familiar's tab, or right-click the familiar. You need open sky. It comes beside you, you climb on its back, and it rises.
2. **Fly.** Click where you want to go, also over water. A white arrow shows the way, as on a boat.
3. **Fight.** Bows, crossbows, thrown weapons and spells work from its back, and the familiar joins in. It turns to what you attack, also for its special move, and flies closer when that is too far away.
4. **Special move.** *Cast* in the tab, then click the target.
5. **Land.** Press *Land* (the arrow down) in the tab. It comes down on the nearest place with room for it and for you, you climb off beside it, and it follows you as before.

When its time is over, it puts you on the ground first. When you log out, you are on the ground at the last place where it could land.

## Dying in the air

Whoever hits you up there can hit your mount too: about half of the hits on you land on it. Both have their own health.

- **You die:** you slip out of the saddle, fall beside it and die on the ground. What you lose lies there. The mount comes down after you.
- **Your mount dies:** you fall together. It dies where it lands, and the fall costs you 40% to 70% of your highest hitpoints at once. With enough left you live.

## Good to know

- What needs the ground has to wait until you land: burying, dropping, digging, planting, lighting a fire, laying a trap, talking to people and using objects. Eating, drinking and changing gear work in the air.
- It flies over the Wilderness too. The ground below you counts there: its level, who may attack you, multicombat, the limit on teleports, and what you lose when you die. Players reach you with bows and spells only, and who freezes you keeps you in place.
- It doesn't fly over the edge of the world, or in caves and instances.
- From the air you can't attack players with weapons or spells. The special moves do work on players where you may fight them.
- In the air its normal attack works everywhere, also outside multicombat areas. On the ground it works in multicombat areas, as that of every familiar. A wall reaches every monster that stands in it or walks through it, everywhere, but not one that fights another player outside a multicombat area. Players other than the target are only hurt in multicombat areas.
- A wall doesn't lie on water, and it only works on the ground: it can't be cast on somebody who flies, and doesn't hurt who flies over it. The same goes for the boulder. The three breaths of the King Black Dragon do work on who flies.
- A mount looks at who its rider fights, also where it may not join in: another player outside multicombat areas.
- Someone else can see a dragon a moment later than it takes off.

## Where it comes from

The dragons, their attacks and the fire and ice on the ground are Old School's own. The breath is made after that of the Archive Guardian. The poses of the rider, the eagle's movements, its look in the air, the rock and the pictures on the pouches and scrolls are made for this plugin from Old School's models. Old School's models and images belong to Jagex, and this plugin's licence doesn't cover them. These familiars never were in the game: their levels and numbers follow those of the familiars of 2009 around them.
