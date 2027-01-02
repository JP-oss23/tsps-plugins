# Working on Living Player

For anyone, person or coding agent, who wants to improve Living Player. The [README](README.md) is for people who run it. Quests and refinement are a community effort: pick one thing, prove it on your own test server, send a small pull request.

## Goals

**1:1 with a player.** Whatever a player can do in the game, a character can do, with the same controls and the same knowledge, and no more than that. The other goals serve this one.

| # | Goal | We are there when |
| --- | --- | --- |
| 1 | More quests | A character finishes every quest start to finish from Quest Helper's steps, gathering what it needs itself. Now 171 of 204 |
| 2 | Every skill, 1 to 99 | An account that starts with only the starter set gets there by its own choices |
| 3 | A better interface for the people who use it | An owner can see at a glance what each character does, why, and what is wrong, and can change it without commands. A player who meets one can tell what it is up to |
| 4 | A character, not a script | With chat off you can tell two characters with equal accounts apart by what they do |
| 5 | Recovery | A death, a full bag, a missing tool, a closed door or a restart costs time, never the character |
| 6 | Light | 500 characters on one server at full game speed, in under 150 ms of work a tick (a tick is 600 ms) |
| 7 | The rest of the game | Bosses, raids, minigames, clue scrolls, sailing, trading and talking with players, one at a time. Open an issue before you start on one |

Not a goal: passing for real people, playing on servers other than TSPS, or anything that gives a character an edge a player does not have.

## Limits to work within

| Limit | Now | Why it is there |
| --- | --- | --- |
| Work a tick | 182 ms in the first hour and 245 in the fifth and sixth for 200 characters, on 4 processor threads | Past 600 ms the game slows for everybody. A change that costs more than a few ms at 200 needs a reason |
| Server memory | 3.4 to 4.3 GB for 200 characters over six hours, with the server held to 3 GB of its own data | What each character keeps is multiplied by hundreds. Keep facts once, shared, and only its own story in its notes |
| Quest Helper | 128 guides at once and 768 MB as it comes | One Java program serves everybody. Its memory still grows while it runs, about 125 MB an hour with 200 characters once its heap is full. Nearly all of that is Java classes, not heap: finding out what keeps making them is a good task |
| Tries | A few at one thing, then it is left for a while | A character that repeats a refused click looks broken and costs route planning |
| One step | It must stop at a safe point when its time is up | The plan may log a character out, and settings must take hold |
| A line of source | Under 1,000 characters | The Hub takes longer ones for minified code and refuses the plugin |

## Pick something

Search the open issues and pull requests of [tsps-plugins](https://github.com/RSPSApp/tsps-plugins) first, and say on the issue that you have it.

1. **A quest nobody finishes.** They are the `UNFINISHED` set in `src/Settings.LivingPlayer.js`. Best first contribution: one quest, one cause.
2. **A place where characters get stuck.** Run ten for an hour and read why they gave things up.
3. **A training method** the game has and no character chooses.
4. **Speed and memory.** Measure before and after, with the same characters in the same places.
5. **The interface.** The Living Player Panel is a client plugin, in [tsps-client-plugins](https://github.com/RSPSApp/tsps-client-plugins); the server's half is `src/Window.LivingPlayer.js`. Wanted: sorting and filtering the list, who is stuck and since when, quest and skill progress over time, one character's own switches, and showing where it is on the map.

### Gaps we know of

Check that a gap is still there before you start; TSPS moves fast.

| Gap | Where it probably belongs |
| --- | --- |
| Stealth past several watchers at once (Ratcatchers' mansion, twelve guards) | `Sneaking`, which knows one |
| A quest step that asks for a spell on a target ("cast shadow burst on the totem") | `Helper`, `QuestFights` |
| Quests Quest Helper has no guide for: Mudfoot's Big Adventure, The Frozen Door, The Birds and the Wasps | A play of their own |
| Fights at sea (The Red Reef) and building at a shipyard (Pandemonium, and so most of Sailing) | The SDK first: nothing lists the shipyard's choices |
| Long walks may cross the Wilderness | The SDK: `walkTo` takes no `avoid`, the planner does |
| Many boss lairs have no way in on the route map | The SDK's route data |
| Asking whether a monster can be attacked works for players only | The SDK: `canAttack` |
| Sharing storage in a group ironman team | Living Player: the SDK has the actions |
| Agility laps and buying what a method needs give up too easily | `Agility`, `Exchange`, `Supplies` |
| Dangerous places on the way end a quest trip instead of being prepared for | `Danger`, `QuestWays` |

## Rules that do not bend

1. **See what a player sees, click what a player clicks.** Only `sdk.client.*` and `sdk.data.*`. Never `sdk.plan`, `sdk.admin`, `sdk.server`, a server object, a file or the network from a character. Giving itself items, moving itself or resetting a fight is never a fix.
2. **Facts come from TSPS or a named source.** Tiles, ids, levels and routes: ask the SDK. What the SDK lacks: the OSRS Wiki, with the page named beside it. Never a guess, and never a private table of what TSPS already knows.
3. **The route planner decides what can be reached.** Do not add distance limits or "unreachable" lists.
4. **Fix it where it is broken.** If a real player on TSPS would be stuck too, it is a TSPS bug: fix it in [TSPS](https://github.com/RSPSApp/tsps). If the SDK lacks something any bot could use, add it to the SDK there. No workaround here for either.
5. **Check that a click worked**, try again, then do something else. Read the refusal in chat; do not repeat a refused click forever.
6. **One decision maker, one action at a time** for each character. No parallel clicks, no timers.
7. **General before special.** A fix for one quest should first be tried as a rule for every quest step of that kind.
8. **Never lose what the character owns or remembers.** Saved memory from the last release must still load.
9. **Off means off.** Every setting in the README holds everywhere, also in fallbacks. No character starts by itself, and only administrators control them.
10. **The Bots plugin deploys, the script plays.** Who logs in, when and with what is the saved bot plan's, through `bots:control`. The script changes no experience, setup or schedule.
11. **Generated files are not edited by hand:** the data modules in `src/data` that say they are generated. Change the generator in `dev/scripts/`. Every data file has its source in `dev/data/sources.json`.

## Where things are

`src/LivingPlayer.plugin.js` only registers the script, the settings and the handlers. `Play` runs a character from login to logout, `Live` takes it one step at a time, and the `Do` modules play the steps. Everything else in `src/` is a part with one job, described in its first lines.

| You want to change | Look in |
| --- | --- |
| How one kind of step is played | `DoTrade`, `DoGather`, `DoMake`, `DoBuild`, `DoFight`, `DoQuest`, `DoSafety`; `Reaching` and `Nearest` (getting to the thing), `Options` (its click), `Timing` (the waits) |
| What a character decides to do next | `Choices`, `Registry`, `Objectives`, `Progression`, `Goals`, `Agenda` |
| Who it is and what it remembers | `Persona`, `Account`, `Memory`, `Journal`, `Places` |
| How a quest step is read and played | `Words` (what the text asks for), `Helper` (the step), `QuestTalk`, `QuestThings`, `QuestWays`, `QuestFights`, `QuestPuzzles`, `Sneaking`; `QuestCore` is what they share |
| Skills | `Gathering`, `Production`, `Interaction`, and one file for each skill that needs its own |
| Fighting and staying alive | `Fighting`, `Duel`, `Styles`, `Gear`, `Danger`, `Food` |
| Items and money | `Inventory`, `Possessions`, `Supplies`, `Banks`, `Exchange`, `Selling` |
| Why something was refused | `Refusal` |
| Owner commands, settings, client panel | `Town`, `Settings`, `Window` |
| Calls to the SDK | `Sdk`, which hides differences between TSPS versions |

Facts (quests, monsters, gear, prices, training) are in `src/data`, which `Facts` there puts together. It is pure data and functions and never touches the game. `dev/` holds what is not part of the download: the tests, the tools that make the data, and the data they read.

In TSPS, read these before you write a line: `AGENTS.md` ("Bots act as players do"), `server/plugins/player-sdk/API.md` (every call there is), `server/docs/agents/bot-scripts.md`, and `server/docs/agents/quest-helper-testing.md` for quests.

## The loop

Use a test server of your own, with nobody's real accounts on it. You need Node 22 and git. For older TSPS revisions, follow that revision’s Quest Helper setup instructions.

1. **Set up.** Clone this repository and TSPS side by side, with TSPS at the commit named in `dev/tsps-baseline.json` (`dev/tests/reproducibility` checks it). In TSPS: `yarn install`, `yarn --cwd server build`, and `AGENT_MCP=1` in its `.env`, which lets an agent run and watch characters. Here:

   ```sh
   npm ci
   python3 scripts/package-plugin.py living-player
   ```

   Install the ZIP from `dist/` as the README says.
2. **See it fail.** Run one character on one thing, from the TSPS folder:

   ```sh
   scripts/agents/mcp bot_plan '{"op":"run","script":"living_player","count":1,"location":{"x":3222,"y":3218,"z":0},"params":{"activity":"questing","wish":"quests/cooks-assistant"}}'
   ```

   `wish` is the quest's name in small letters with dashes. Switch on **Try unfinished quests** for one on that list. Leave `wish` out and set `activity` to a skill for a training problem. An account `setup` may give levels, items and finished quests to get to the step faster; the character itself never may.
3. **Find the cause.** The MCP's `observe` shows what the character sees, and `execution_status` its recent log lines: each step it decided and what came of it. Read them while it runs: they go when it ends. Never call `execute_code` on it, which replaces what it is doing. Then do the step yourself in a client. You can do it: Living Player is wrong. You cannot either: TSPS or Quest Helper is.
4. **Write the test first.** Extend the nearest file in `dev/tests/living-player/`. Use what the game really sent, and check both the right result and the thing that must not happen. Watch it fail for the right reason.
5. **Fix it**, as small as you can.
6. **Test and build.**

   ```sh
   cd plugins/living-player/server/dev
   export TSPS_CHECKOUT=/path/to/tsps                  # only if it is not beside this repository
   node --test tests/living-player/<file>.test.cjs     # while you work
   node --test "tests/reproducibility/*.test.cjs"      # when you changed what is generated from TSPS, or moved the pin
   cd ../../../..
   TSPS_ROOT=/path/to/tsps yarn plugin:test living-player   # all of dev/tests/living-player, before you send it
   node scripts/check-bundles.mjs                      # the Hub's own check
   ```

   Then package and install again as in step 1. `sdk-rules.test.cjs` fails on anything a player could not do; never loosen it to pass.
7. **See it work** with the same command as in step 2, from the start of the quest or activity and not only from the step you repaired. Then let ten characters choose for themselves for an hour (`::living add 10`) and check that nothing else got worse.
8. **When a quest is finished** start to finish, take it off `UNFINISHED` and correct the numbers in the README.

## The pull request

- One cause. Several quests only if the same fix repairs them.
- To release it, raise the version in `plugin.json` (the one above `server/`) and run `yarn plugin:catalogue`. Leave that to the maintainers unless they ask.
- Say what the character did before, why, and what it does now.
- Keep three kinds of proof apart: tests that passed, a run with levels or items given, and a run with nothing given. Say which you did not do.
- Say where facts came from. Leave out player names, chat logs, tokens, addresses and paths on your computer.
- Update the README if an owner would notice the change.
- Report a run that failed as failed. A gap written down is worth more than a claim nobody can repeat.

Facts taken from the OSRS Wiki are by its contributors, under CC BY-NC-SA 3.0, for non-commercial use only: keep the credit, and do not add data that may not be shared.
