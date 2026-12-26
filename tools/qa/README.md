# QA Bot

Qabot plays Kestrel Vale through the local server at `127.0.0.1:4000`. It uses a
normal player account. Actions spend materials, change the world and persist
between sessions. [Playtest notes](playtest.md) cover the first run.

## Run

Start the server with `make play` if it is down. In a second terminal, run
`npm run qa:bot -- --create` once per local save. Use `npm run qa:bot` to
resume. The random password stays in the ignored file `.local/qa-bot.json`.
Only one client can play this character at a time.

The console is a Node REPL. It prints game messages as they arrive. Try these
commands individually.

```js
look()
sites('tree')
sites('tanyard')
recipes('Leatherworking')
b.actors('deer')
b.journal.slice(-5)
await hunt()
.exit
```

- `look()` shows position, vitals, trained skills, equipment, supplies and
  nearby actors.
- `sites()` searches the map. Animal results are hunting grounds. `b.actors()`
  filters current actors to the 1440×900 gameplay view and floor.
- `recipes()` shows current and required skill and input counts. Check material
  lots in `b.state.lots` when species matters.
- `await hunt()` equips or builds a spear, hunts a deer, skins it and re-equips
  the spear. Start outdoors with the starter tools. It can consume logs and
  wear equipment. Run the same scenario directly with `node tools/qa/hunt.ts`.
- A bear growl triggers retaliation unless the character has a cairn.
  Set `b.defend = false` to disable it. Use `await b.recover()` after death,
  then re-equip recovered items from the pack.
- At an open bank doorway, use `await b.station(sites('teller')[0])` to
  populate `b.bank`. Use `await b.transfer({op:'deposit', item:'logs', count:1})`
  to deposit a log.
- `b.send({ type: 'stop' })` cancels the current game action. Use `.exit`
  to disconnect.

## Script

[The hunt](hunt.ts) is a complete example. Scripts can use the same typed
actions as the web client. Await actions sequentially. State updates in place,
so capture counts before sending an action. A rejected request throws. A
completed craft returns the quantity produced, including zero on failure.

For example, from outside the tannery with a deer hide in the pack, run the
following in the console.

```js
await b.door(sites('tanyard')[0])
const rack = await b.station(sites('tannery')[0])
await b.craft('leather', rack, 'hide#deer')
look()
```

Use `b.act(action, (state, message) => boolean, timeoutMs)` for other actions.
The server sends errors without request IDs. If you use `b.send()` directly,
wait for the reply before starting another action.
A timeout ends the wait. Inspect the character before retrying because the
server may still be processing the action.

This tests server gameplay and client state decoding. Use a browser for click
targets, layout, rendering, audio and other presentation checks.
