# Summoning

By JP-oss23.

The whole Summoning skill of 2009: 78 familiars that fight, carry, gather and talk, 75 kinds of pets that grow up, the quest Wolf Whistle, special moves, potions, enchanted headgear and a skillcape.

## How to play

1. **Learn the skill.** Talk to **Pikkupstix** in his house in Taverley (admins: `::tele 2924 3443`) and do the quest **Wolf Whistle**.
2. **Get charms.** Kill monsters. They drop gold, green, crimson and blue charms.
3. **Buy the rest.** Pikkupstix sells spirit shards and empty pouches.
4. **Make a pouch.** Go down the trapdoor in his house and click **Infuse-pouch** on the **obelisk**. Pouches in colour are the ones you can make. Hold the mouse on one to see what it needs.
5. **Summon.** Click **Summon** on the pouch. The familiar comes out and follows you.
6. **Use it.** Click the **Summoning orb** at the minimap to open its tab. There you call it, cast its special move, take its items or dismiss it. Right-click the familiar for more, such as **Store** or **Talk-to**.
7. **Special moves.** Turn a pouch into scrolls in the obelisk's window (**Transform Scrolls**). Each cast takes one scroll.
8. **Refill your points** with **Renew-points** on any obelisk, or with a summoning potion.

Click **Summoning** in the skills tab for the list of everything you unlock.

## Install

1. The server needs TSPS with the content hooks (Docs: `docs/custom-content.md` in TSPS).
2. Install the release ZIP through **Plugins** and restart the server.
3. Mounts and Companies each request the Summoning client plugin automatically. Base Summoning works without it.

From a checkout of this repository:

```sh
npm ci
python3 scripts/package-plugin.py summoning-native
```

Upload `dist/summoning-native-1.0.0.zip`.

## Everything in it

1. **Wolf Whistle.** Talk to **Pikkupstix** in his house in Taverley (`::tele 2924 3443`), and follow the steps of 2009: look upstairs, bring two wolf bones (his assistant on White Wolf Mountain, `::tele 2855 3472`, has some), make a pouch and scrolls in the cellar, and chase the giant wolpertinger away. The quest teaches the skill: before it, obelisks and pouches don't work. Who already has Summoning experience can use everything, and can still do the quest.
2. **Charms.** 199 monsters drop gold, green, crimson and blue charms, with the chances of 2009.
3. **Pouches.** At the **obelisk** in Pikkupstix's cellar, down the trapdoor in his house (`::tele 2209 5346`), *Infuse-pouch* opens the window with all pouches. Those you can make are in colour. Hold the mouse on one to see what it needs and what you have, in green or red. **Pikkupstix**, upstairs from it, sells shards, pouches and the ingredients that don't exist in Old School.
4. **Scrolls.** The tab *Transform Scrolls* in the same window makes ten scrolls from a pouch. *Renew-points* fills your points. The small obelisks across the world do that too.
5. **Familiars.** *Summon* on a pouch costs points. The familiar follows you until its time is over; the same pouch again starts the time over. It is saved when you log out.
   - While it is out, its **tab** (the wolf in the bottom left corner, as in 2009) takes the place of the account tab, and clan chat moves to that place: head, special move bar, points, time, and buttons to call it, take its items and dismiss it. A click on the familiar (*Interact*) or on the Summoning orb opens it, and it stays open when you look at another tab in between.
   - The **orb** at the minimap has your points, with the number's colours of 2009: green, yellow under 75%, orange under 50% and red under 25%. It is bright while something is out. Right-click it to call, cast, take items or dismiss.
   - *Talk-to* (right-click it, or click its head in the tab) talks to it, and some do more: the spirit graahk, kyatt, larupia and lava titan teleport you, the unicorn heals, the beaver and others do their job. Using items on some works too (logs on the pyrelord, a bowl on the geyser titan).
   - **Fighters** attack what you fight, monsters and players, in multicombat areas. In the Wilderness other players can attack and kill a familiar.
   - **Beasts of burden** (3 to 30 items) have their own window: *Store* on the familiar. Using an item on them works too. They drop everything when they go.
   - **Skilling familiars** find things now and then (*Withdraw*), and some add hidden levels to Mining, Woodcutting, Fishing, Hunter, Thieving, Firemaking or Farming rolls.
6. **Special moves.** *Cast* on a scroll, or the button in the tab, costs special move points (60 at most, 15 back every 30 seconds). The button of a move that needs a target is used on that target, as a spell is: a monster, a player, a tree or an item.
7. **Points.** Summoning costs points at once, and over its whole time a familiar takes about as many as its level, one by one. At zero it stays with you until its time is over, but you can't summon the next one. They don't come back by themselves: use an obelisk or a summoning potion.
8. **Summoning potions.** A dose gives 7 points and 25% of your level, and 15 special move points. Farm **spirit weed** (Farming 36, in any herb patch), clean it (Herblore 35), and mix it with a vial of water and a cockatrice egg (Herblore 40). About 1 in 12 herbs and herb seeds that monsters drop is spirit weed.
9. **Bogrog**, in his hut in Gu'Tanoth (`::tele 2523 3061`), sells pouches and shards. *Swap* gives 70% of the shards back for a pouch or its scrolls.

The windows are laid out as in 2009, with Old School's frames, buttons, fonts and colours.

Summoning is in the skills tab, as a ninth row beside the total level.

10. **Pets.** Puppies, kittens, birds, lizards, monkeys and more follow you, talk, get hungry and grow up. Feed them, or they run away. Buy a puppy from the **pet shop owner** in Taverley, catch some with box traps (Hunter), and hatch eggs in the **incubator** in the shop. A pet and a familiar can't be out together.
11. **Enchanted headgear.** Pikkupstix enchants 18 kinds of helms and hats. They hold scrolls, and a familiar casts with those first.
12. **Skillcape.** At level 99 Pikkupstix sells the cape, with its emote.
13. **Skill guide.** Click Summoning in the skills tab.

Half of your Summoning level counts for your combat level as Prayer does, so the highest combat level becomes 138, as in 2009. In the Wilderness it counts only while a familiar is with you.

## What differs from 2009

- **Taverley.** Pikkupstix's house and the pet shop stand where they stood, from the map of June 2010. The path to them was drawn anew to fit Old School's village. For all this a piece of fence, a few trees and some plants had to go.
- In **Wolf Whistle** the camera's places and the timing of the two scenes upstairs are this plugin's own.
- **Estimates.** How often you get a raven egg (1 in 20 nests), a vulture egg (5%), a baby dragon egg (0.25%), a giant crab (0.5%), an ex-ex-parrot (0.2%), a chameleon egg (1 in 50 geckos) and a phoenix eggling (1 in 5,000 ticks with a phoenix) is not known, or came from a place that Old School doesn't have.
- The incubator holds one egg per player, whichever incubator you use, and a helm holds one kind of scroll at a time.
- Spirit weed in a patch looks like toadflax.
- Textures of 2009 don't exist in Old School's cache, so models have their plain colours.
- Heads in the tab are bigger than in 2009, so that each fills its box.
- Hidden levels for Firemaking and stalls are a second chance on a failed roll, about 1 in 100 for each level.

## Where it comes from

- **Models, animations, graphics and images:** from the game's cache of 2009 (revision 530), and the two houses from that of June 2010, both through [OpenRS2](https://archive.openrs2.org). They belong to Jagex, as the game's own cache does. This plugin's licence doesn't cover them, and there is no separate permission to redistribute them.
- **Wolf Whistle:** the steps and the lines of the quest were read from [2009scape](https://gitlab.com/2009scape), which has the text of the game of 2009. 2009scape is AGPL. None of its code is in here, but the lines are the same.
- **Numbers** (levels, experience, times and chances): also read from 2009scape, as facts about the game.
- **The lines of familiars, pets, Pikkupstix, Bogrog and the pet shop owners, and the texts for enchanting and the incubator:** from [void](https://github.com/GregHib/void), BSD 3-Clause. Its notice is in [LICENSE](LICENSE).
- **The code** is this plugin's own, under the licence in [LICENSE](LICENSE).

## Familiars of another plugin

Another plugin can add familiars without changing this one, as [`summoning-mounts`](../summoning-mounts) and [`summoning-companies`](../summoning-companies) do. Listen with `api.onCustomEvent`:

| Event | When | What you can do |
|---|---|---|
| `summoning:familiars` `{ rows }` | Once, at `cache:ready` | Add rows as in `src/summoning/familiars.json`. The windows, the guide and the shops take them along. Names are `"<your plugin's id>:<thing>"` |
| `summoning:services` `{ services }` | After `cache:ready` | Use the selected operations for familiars, items, layouts and companion messages. |
| `summoning:tabs` `{ groups }` | A player logs in | Add the numbers of your own interfaces, which then open in the summoning tab |
| `summoning:special` `{ player, familiar, target }` | A special move is cast | Do it and set `done`, or say why not and set `refused` |
| `summoning:familiar-option` `{ player, npc, familiar, clickType }` | A click on your own familiar | Do it and set `handled` |
| `summoning:familiar-tick` `{ player, familiar }` | Every tick | |
| `summoning:familiar-dying` `{ player, familiar }` | It is killed while it is away | Let it fall or die there and set `handled`. Bring it back and call `Familiars.die(familiar.npc)` when that is over |
| `summoning:familiar-gone` `{ player, familiar }` | It leaves for good while it is away | Clean up |
| `summoning:orb` `{ player, action, handled }` | A click on the orb at the minimap, or one of its options: `details`, `call`, `cast`, `take` or `dismiss` | Do something else and set `handled` |
| `summoning:companion-ready` `{ player }`, `summoning:companion-gone` `{ player }` | The Summoning client plugin of this player starts or stops | Send it what it needs with `Companion.send`, or end what can't go on without it |
| `summoning:companion-order` `{ player, parts }` | That client plugin asks something | Check it and do it |

What needs the client plugin asks `Companion.refusal(player)` first: it gives the message for who doesn't have it, or null. It is loaded after the login and can fail to download. This plugin itself works without it.
