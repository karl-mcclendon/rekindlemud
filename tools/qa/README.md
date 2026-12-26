# QA Bot

Qabot plays on the local server at `127.0.0.1:4000` as a normal player.
Actions consume supplies, affect the world and persist across sessions.
See the [first run](playtest.md), [bear hunt](bear-hunt.md) and
[command console playtest](field-test.md).

## Run

Start the game with `make play` if needed. In another terminal, run
`npm run qa:bot -- --create` once per local save. Use `npm run qa:bot` to
resume. The generated password stays in the ignored file `.local/qa-bot.json`.
Only one client can play this character at a time.

For accelerated progression, run `npm run qa:bot -- --gains 10`. The deer
script accepts `node tools/qa/hunt.ts --gains 10` too. Choose an integer
from 1 to 10. Each action gets that many normal training rolls, including
the usual stat chances, locks, caps and difficulty checks. Gathering yields,
craft outcomes and combat damage still use one attempt per action.

The multiplier applies only to the current connection. Earned skill and
stat points persist. Reconnect without the flag for normal progression.
Only Qabot on its QA player account can request this on a loopback-bound
debug server using local saves. Release builds reject the request.

Enter one command at a time. Use `help` for the list and `quit` to disconnect.

```text
observe
inspect inventory
find wolf
hunt wolf
craft leather all wolf
recipes leatherworking
find trader
sell meat 2
buy pickaxe
gather ore 2
screenshot inventory
```

- `observe` includes vitals, skills, gear, supplies and actors on the current
  floor within the 1440×900 camera. `find` searches known map sites. Animal
  locations are hunting grounds. Animals can move or be absent.
- During travel, use `inspect travel` to see the goal and next step. Use
  `stop` or Ctrl+C to interrupt, or `retreat` to run to spawn.
- `hunt` selects the strongest available weapon, attacks, switches to a blade,
  skins and restores the weapon. `equip leather_gorget wolf` selects a specific
  material. `recover` retrieves a cairn after death.
- Safety starts enabled. Qabot checks estimated damage and stamina, uses a
  bandage or cooked meat at 60% health in combat, and retreats at 30 HP,
  below 8 stamina or on an unexpected bear warning. Estimates assume no
  armor mitigation. Death is still possible. `safety off` disables these
  checks for the session until `safety on`.
- `craft` checks skill and inputs, travels to a station when needed and
  attempts one recipe. `all` commits the available batch. Specify a species
  when several materials qualify. A partial batch reports items made,
  attempts and failures. Zero output is a failure.
- `screenshot`, `screenshot map` and `screenshot inventory` require installed
  Google Chrome. They render a snapshot of the bot's world and player state
  in the local game client without a second login. They do not exercise
  live mouse input, animation timing or audio.

## Automation

Pipe one command per line to execute sequentially. Every line runs even if
a previous command failed. Use TypeScript for conditional steps.

```sh
printf '%s\n' 'find tannery' 'inspect skills' | node tools/qa/console.ts --json
```

JSON mode writes one result per command to stdout and the recording path to
stderr. Results include status (`success`, `failure`, `interrupted` or
`timeout`), elapsed milliseconds, details and changes. The ignored directory
`.local/qa/<timestamp>/` contains screenshots and `session.jsonl` with server
ticks, actions, state changes, system messages and results. Inspect after
interruptions and timeouts. Completed steps may already have spent materials.

[The deer hunt](hunt.ts) prepares a spear and runs a hunt. Run it with
`node tools/qa/hunt.ts`. Scripts can call `await session.run('hunt deer')`
or use the typed player actions in [bot.ts](bot.ts). The console's safety
checks and recording are installed by creating a session. Await game actions
sequentially because server errors lack request IDs. For direct bank access,
open the bank door and use the teller before transferring an item.

```ts
await bot.station(bot.sites('teller')[0])
await bot.transfer({ op: 'deposit', item: 'logs', count: 1 })
```
