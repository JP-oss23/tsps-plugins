# Choices

What was decided where the sources differ or Old School needs something else.

## The entrance

In 2008 the way in was in level 7 Wilderness, and from 1 February 2011 in the Gamers' Grotto. Old School has neither, but its dungeon under Ferox Enclave has a cave made like the lobby of Fist of Guthix that nobody could reach. That cave is the lobby here, as the owner of this plugin asked. Two passageways connect it with the corridor of the dungeon.

The arena and waiting room lie on unused squares of Old School's map, from `1152,5248`.

## The sources differ

| Subject | Found | Here |
| --- | --- | --- |
| A tie | W11: both lose rating and get 1 token | The same |
| Both gather 5,000 | W11, trivia: both lose 2 rating and get 3 tokens | Counts as any tie |
| Losing | W11: 1 token "for good effort"; Darkan: only from 1,000 charge | From 1,000, so that standing still pays nothing |
| Players needed | 16 or 8 in the real waiting room | The same; admins can lower it with `::fog players` |

## Estimates

No source had these numbers:

- The chance of 15% of the druidic robes.
- How long druidic robes, coifs and shields last: 700 uses for each stage.
- Defence of the adamant shield (35), and how much partly worn things lose (about a third).

## Left out

- The staff of light's 50% chance to save runes together with battle robes, as Old School's staff of light is another item.
- Nettles with the gloves.
- Ratings in quick chat, and the high scores table. The scoreboard shows your own rating.

## Summoning

The plugin doesn't need Summoning. With it, you may bring a familiar, pouches and scrolls, as in 2008 (the rules about familiars are in the list of changes). Two things follow from the server and that plugin:

- Familiars of the Summoning plugin fight only in multicombat, and the arena is an area for one against one. So they come along, but don't attack there.
- Like you, a familiar can't be used against anyone but your opponent, and not while you hold the stone.

## Nothing in the server was changed

Where the server had no hook, the plugin does it itself:

- It registers its map squares with the server, as squares in unused places are not picked up.
- It gives worn items their type and weapon window as the server's own objects; the plugin cache leaves them as names, and someone who wears such an item could not log in.

## Licence

Darkan's code is AGPL-3.0. Nothing was copied from it: this plugin is written from scratch for another language and server. It was read for how the game behaves and for its numbers. Whoever publishes this should know that.
