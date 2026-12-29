# Companies for Summoning

By JP-oss23.

Summon a small group instead of one creature. They walk with you, fight, guard, gather and bring you things. Needs [`summoning-native`](../summoning-native).

## How to play

1. **Make a pouch** of a company at the Summoning obelisk. The first, chickens, is at Summoning 10. The window shows what each needs.
2. **Summon it.** Click **Summon** on the pouch. You can have more companies at once at higher levels, and a familiar beside them.
3. **Open the summoning tab** (click the Summoning orb at the minimap). Each company has a row. Tick who should listen.
4. **Give an order.** Click an icon, and then the target in the world: **Move** and a place, **Attack** and a monster, **Gather** and a tree or rock, **Bring** and a bank or a player. **Follow**, **Stay**, **Guard**, **Call** and **Dismiss** work at once.
5. **Make them better.** Click **Upgrade** on a pouch near an obelisk. There are ten levels.
6. **Lead from above.** Buy the **Orb of command** from Pikkupstix (5,000 coins) and click **Command**. Click a company in the row above the chatbox, then give orders as before. Press Esc to stop.

## Install

1. The server needs TSPS with the content hooks (Docs: `docs/custom-content.md` in TSPS).
2. Install the release ZIP through **Plugins** (first `summoning-native`, then this one) and restart the server.
3. Let the world require the **Summoning client plugin**, which aims orders and shows the view of the Orb of command. In `server/data/definitions/world.json`:

   ```json
   "clientProfile": { "required": ["summoning"] }
   ```

   Or pick it in the world's settings, under **Client → Required plugins**. Without it the tab, the list under the orb and the orders that need no target still work, and the others say what is missing.

From a checkout of this repository:

```sh
npm ci
python3 scripts/package-plugin.py summoning-companies
```

Upload `dist/summoning-companies-1.0.0.zip`.

## The companies

| Company | Level | Members | Trade | Their gift | Special move |
|---|---|---|---|---|---|
| Chickens | 10 | 4 | Laying eggs | Find feathers | **Feather storm** (8): Chickens confuse a target and everything next to it. |
| Goblins | 15 | 5 | Mines, 80% | Find coins on what they fight | **Loot run** (12): Goblins pick up all your loot nearby. |
| Monkeys | 20 | 4 | Picks, 100% | +2 hidden Thieving levels for you | **Monkey business** (12): Monkeys grab coins from everyone around a target. |
| Gnomes | 24 | 4 | Picks, 120% | Your run energy comes back faster | **Gnome brew** (12): Gnomes share a brew that gives you run energy and health. |
| Druids | 27 | 3 | Looking for herbs | +3 hidden Farming levels for you | **Grasping vines** (14): Druids tie a target and everything around it to the ground. |
| Humans | 30 | 4 | Gather everything | You get 40% of the experience, not 20% | **Rally** (20): Everything you have summoned hits harder for a while. |
| Skeletons | 34 | 4 | Mines, 90% | Fallen members get up again after a fight | **Grave chill** (18): Skeletons hit an area, and it defends itself worse. |
| Barbarians | 38 | 4 | Fishes, 120% | Hit harder as they get hurt | **War cry** (20): Barbarians hit much harder for a while. |
| Zombies | 42 | 5 | Chops, 90% | Their blows can poison | **Rotten breath** (20): Zombies poison a target and everything around it. |
| Dwarves | 45 | 4 | Mines, 160% | +3 hidden Mining levels for you | **Shield wall** (20): Dwarves take much less damage for a while. |
| Monks | 48 | 4 | Picks, 160% | Slowly heal you | **Healing circle** (22): Monks heal you and everyone in your companies. |
| Wizards | 52 | 3 | Conjuring runes | Also hit what stands next to the target | **Arcane storm** (25): Wizards call down magic on an area. |
| Pirates | 55 | 4 | Fishes, 140% | Find coins on what they fight | **Broadside** (25): Pirates fire three rounds of cannonballs at an area. |
| Fremenniks | 58 | 4 | Fishes, 160% | +3 hidden Fishing levels for you | **Axe storm** (25): Fremenniks throw their axes at an area, twice. |
| Elves | 60 | 3 | Chops, 160% | +3 hidden Woodcutting levels for you | **Volley** (25): Elves shoot arrows at a group of tiles. |
| TzHaar | 64 | 3 | Mines, 180% | A quarter of the damage goes back | **Magma burst** (28): TzHaar set the ground around a target on fire. |
| Trolls | 67 | 3 | Mines, 160% | Their blows can stun | **Rock slide** (28): Trolls throw rocks that stun an area. |
| Vampyres | 70 | 3 | Drawing blood | Heal themselves with half their damage | **Blood feast** (28): Vampyres drink from an area and share it with you. |
| Lizardmen | 73 | 4 | Fishes, 180% | Their blows can poison | **Acid rain** (28): Lizardmen cover an area in acid. |
| Orcs | 75 | 4 | Chops, 120% | Hit harder as they get hurt | **Frenzy** (25): Orcs attack faster for a while, but take more damage. |
| Werewolves | 78 | 4 | Hunting | Stronger for each that hits the same target | **Howl** (28): Werewolves howl, and nothing around the target dares to move. |
| Paladins | 80 | 3 | Chops, 150% | Your prayer points come back slowly | **Holy light** (30): Paladins burn an area with holy light, and your prayer comes back. |
| Demons | 83 | 2 | Mines, 200% | Their blows can set fire | **Hellfire** (30): Demons set everything around a target on fire. |
| Ents | 85 | 2 | Growing logs | Take 20% less damage | **Roots** (30): Ents hold enemies in place. |
| Dagannoths | 88 | 4 | Fishes, 200% | Also hit what stands next to the target | **Tidal wave** (30): Dagannoths wash over everything around a target. |
| Giants | 91 | 2 | Mines, 220% | Their blows can stun | **Earthquake** (35): Giants shake the ground: everything within five tiles is stunned. |
| Aviansies | 94 | 3 | Picks, 200% | Your run energy comes back faster | **Updraft** (35): Aviansies beat an area with their wings, twice. |

The percentage is how fast they work; 100% is a human. Picking: flax, fruit, vegetables and other things you pick from a plant or a bush. A company without a trade makes something itself, about one thing every minute or less.

## Pouch levels

A pouch has a level from I to X. There are two ways to a better one, and both cost the same in the end:

- **Make a level directly.** At an obelisk, right-click the pouch in the window and pick *Choose level*. The window opens with "A new pouch" on the left; pick the level you want on the right.
- **Upgrade one you have.** Click *Upgrade* on a pouch while an obelisk of Summoning is near (any one, also the small ones), or use it on the obelisk. Pick any higher level. The left arrows go through the pouches you carry.

The window shows what it costs and what it brings. Bank notes count as the items they stand for, because the high levels take more than you can carry.

| Step to level | Costs, on top of the pouch before it | Example: goblins, aviansies |
|---|---|---|
| 2 | 4 charms, 2 of its ingredient, twice the shards | 96 and 396 shards |
| 3 | 8 charms, 4 of its ingredient | 192 and 792 shards |
| 4 | 15 charms, 7 of its ingredient | 384 and 1584 shards |
| 5 | 30 charms, 10 of its ingredient | 672 and 2772 shards |
| 6 | 45 charms, 13 of its ingredient | 960 and 3960 shards |
| 7 | 60 charms, 16 of its ingredient | 1344 and 5544 shards |
| 8 | 80 charms, 19 of its ingredient | 1824 and 7524 shards |
| 9 | 100 charms, 22 of its ingredient | 2400 and 9900 shards |
| 10 | 130 charms, 25 of its ingredient | 3120 and 12870 shards |

Each level also needs a slightly higher Summoning level, up to 99. A better company has more health, hits harder, carries more, works faster and stays longer. It has one member more from 3, two from 5 and three from 8. The special move grows with it.

**You can see the level.** It is a number on the picture of the pouch, and in its name, such as *Goblins pouch (3)*. When they are out, the tab says it. Each level makes them 2.5% bigger, and more and more members get stronger gear or a stronger form: goblins become armed guards, lesser demons become black demons, giants end as Bryophyta's kin. Which looks a kind has is `looks` in `src/familiars.json`.

## How it works

- **How many.** One familiar, and up to seven companies: the first from level 10, then one more at 50, 60, 70, 80, 90 and 99. They share your Summoning points.
- **How long.** They leave when their time is up. Members fall one by one, and the company is gone with the last one.
- **Walking.** They walk in rows behind you, at your pace, and go round a corner after you. When you stop they look at you. When you fly on a mount or sail, they follow on the ground below you. They never stand on water, but do cross bridges and piers that you can walk to: where you are over it, they wait on the shore until there is land near you, and you can't summon them at sea.
- **Fighting.** They and your familiar have health, and die in a fight as any monster. Monsters fight back: they go for a member that hits them, and the sturdy ones (dwarves, paladins, trolls, ents, giants) draw them away from you best.
- **Log out** and they come back when you log in, with the same members, time and items. They follow you again.
- **Far away.** Who follows you and gets stuck, or is more than 14 tiles behind, is put next to you, as a familiar. With any other order (*Stay*, *Guard*, *Move*, *Gather*, *Attack*) they stay where they are, however far you go: they keep standing, fighting and working there until their time is up. *Call* always brings them. Only *Bring* needs you, or who gets it, within 50 tiles. Do you go in or out of a dungeon that is only yours, then they come along.

## Orders

**The summoning tab** has a row for each summon: its pouch, its name and level, its health (green), its special move points (blue), what it does, and a tick. An order is for everyone with a tick.

- Click a row to pick that company alone. Click ticks to add or leave out others, or *Select all*; when all are ticked it says *Select none*.
- Keep the mouse on a row to see its level, how many members it has, what it can gather and what its special move takes.
- Your familiar's row opens its own page, with its special move and buttons such as *Fly*. *List* brings you back.

**The icons** wait for a click in the world: a boot (*Move*), swords (*Attack*), a pickaxe (*Gather*), a backpack (*Bring*) and the wolf of a special move (*Special*). The one you picked has a white border, as a spell. The text in the corner says what your click will do, such as `Summon attack -> Goblin`; with nothing after the arrow the order can't be given there. Click the icon again, or press Esc, to stop. **The buttons** under them work at once: paws (*Follow*), a hand (*Stay*), a shield (*Guard*), a whistle (*Call*) and a crossed-out wolf (*Dismiss*). Keep the mouse on any of them to read what it does.

There are two quicker ways to pick a company. Click any of its members. Or click the **Summoning orb** at the minimap: a list opens with everything that is out, its health and what it does. Click the orb again, or walk, to close it. The right-click options of the orb are for who is ticked.

| Order | Click on | What they do |
|---|---|---|
| Move | The ground | Go there and stay |
| Follow | – | Walk with you, and help when you fight. In a fight it calls them back first |
| Stay | – | Stay where they are. They fight back, but don't join your fights: only who follows you does, or who you order to attack |
| Guard | – | Stay, and go at monsters that come within 5 tiles |
| Call | – | Stand next to you at once, from anywhere, also out of a fight. They follow you then |
| Attack | A monster | Fight it |
| Gather | A tree, a rock, a fishing spot, a crop | Gather there, and go on with the same kind nearby. Each member takes its own place |
| Bring | Yourself, another player, a bank booth, chest or banker | Bring what they carry, now and from now on. Right-click *Bring now*: to who had it last |
| Special | A monster, or the ground | Each does its special move, if it has the points and you have its scroll. Your familiar too, unless its move needs an item or an object: use its own page for that |
| Dismiss | – | Leave. What they still carry falls on the ground |

**Full?** When they can't carry more they bring it by themselves and go back to work: to you, or to who you chose with *Bring*. Is your inventory or the bank full? Then they give what fits, wait next to it with the rest, and say so. They go on as soon as there is room.

**Another player** only gets something with *Accept Aid* on, and only things that can be traded.

**The whistle** (*Call* on your familiar, or `::familiar`) calls your companies too.

**The Orb of command.** Pikkupstix sells it for 5,000 coins when you can summon your first company. It is a small ball of dark glass in a thin gold ring. *Command* shows your companies from above, on land, on a boat, or on a flying mount. You hold the orb in your hands while you do nothing else.

- **Without an icon your clicks are your own:** you walk, attack, chop and talk as always, and on a mount you fly there. The view goes with you, or stays where you moved it.
- **With an icon of the tab, the next click is for your companies:** *Move* and a place, *Attack* and a monster. The icon gets a white border until you click. Esc or the icon again takes it back.
- An order gives the same cross as a click of your own: yellow for a place, red for something to attack, gather or bring. Also outside this view.
- **The row above the chatbox** has a button for each of yours. Click one: only that one listens now, and when it is out of view the view goes there. Click it again to put it in the middle. The ball brings you back to yourself.
- **More at once.** Click the small box in the corner of a button, or click with Shift or Ctrl, to add one or leave it out. *All* picks everyone. The gold ones listen.
- Under the feet of yours are thin corners: gold for who listens, pale blue for the others.
- Click a company in the land itself: the same as its button.
- **The minimap** goes with the view, with a dot for each of yours in the same two colours. A dot at the edge is for one further away. Click the minimap and the view goes there; you don't walk. An order that waits goes on waiting, so *Attack*, minimap, monster works.
- *Attack*, *Gather* and *Bring* wait until you click something they are for. Any other click does nothing then.
- Right-click anything for what they can do there: attack, special move, gather, bring, move, guard.
- **Mist.** You can look anywhere in the world. A light mist lies over the land where nobody of yours is: you see the land, but no monsters or players. Send a company into it, and the mist goes away around it as it walks.
- They find their own way, also across the country. When there is none, they go as near as they can and say so.
- The arrow keys move the view: it starts slowly, goes faster while you hold them, and glides to a stop. Esc ends it. You can walk and fight on, and a hit doesn't end it.

## Good to know

- A click on a member picks its company, and nothing else. When there is a monster, a tree or an item behind it, your click is for that; right-click the member then.
- In the multicombat areas of the Wilderness players can attack them, and they can attack players, by the same rules as you: *Attack* is only in their menu there. Everywhere else, no player can touch them.
- Outside multicombat areas only one member fights at a time.
- They gather slower than you do, and you get 20% of the experience. You need the level yourself. They stop when you log out.
- Trees and rocks don't run out when they gather from them.

## Where it comes from

The people, their movements and the graphics are Old School's own. The icons, the pose with the orb and most heads in the tab are made for this plugin from Old School's models. Old School's models and images belong to Jagex, and this plugin's licence doesn't cover them. Companies never were in the game: all numbers are this plugin's own.
