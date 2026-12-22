# Local multiplayer tests

Run from the repository root with the same tools as `make build`.
The first run compiles an optimized test binary. The runner serves the
existing client from `dist/` and builds it if absent. Run `make web` after
changing client code.

```sh
make bots SCENARIO=mixed PLAYERS=500 MODE=websocket DURATION=180
make bots SCENARIO=dirty-save SAVE_BASELINE=main
make bots SCENARIO=dirty-save BASELINE=main
make bots SCENARIO=health MODE=websocket DURATION=15
make bots SCENARIO=crowd
```

Open the printed loopback URL in a WebGPU browser, register a temporary
account and create a character. Each run has a fresh database and its own
port. The simulation uses a separate cookie from the development server.
It never reads the development save directory or requests a backup.
The run ends automatically. Ctrl+C stops it early and invalidates the result.

## Scenarios

| Preset | Default load | Check |
| --- | --- | --- |
| [idle](idle.json) | 500 for 5 s | Stay connected without gameplay input. Use `DURATION=60` to include WebSocket heartbeats. |
| [mixed](mixed.json) | 50 for 90 s | Miners, lumberjacks and fighters collect and sell. Wanderers travel. Idle bots stay connected. |
| [crowd](crowd.json) | 500 for 30 s | Walk between the closest available town tiles around spawn. Report load without a release threshold. |
| [equip](equip.json) | 500 for 5 s | Move one backpack axe to each empty hand. Count changes by server tick. |
| [health](health.json) | 500 for 12 s | Check every natural three-second pulse for a one-point gain per bot and a committed save. |
| [dirty-save](dirty-save.json) | 500 for 5 s | Change coins, ore and Mining on one tick. Check the exact batch and read every character before logout and after reopening SQLite. |
| [reconnect](reconnect.json) | 50 for 10 s | Equip and move, disconnect in groups of 12, rejoin, verify identity and progress, then stow the axe. |

The default `in-process` mode uses the game input and output channels.
Only this mode supports `dirty-save` and guarantees a synchronized equip.
`websocket` uses authenticated loopback sockets. Only this mode supports
`reconnect`. Rejoin time starts at disconnect and includes a two-tick wait.
Setup creates synthetic accounts and sessions before connecting. Measurements
exclude registration, initial joins, teardown, browser rendering, TLS and
the production proxy. Client and server CPU share the same machine.

## Configuration

Copy any preset and pass its path with `SCENARIO=path/to/test.json`.
`PLAYERS`, `MODE`, `SEED` and `DURATION` (seconds) override the file.
The seed controls starting positions, appearances and role assignments.
Resource rolls, crowding and delivery order can vary.

In a mixed scenario, `mix` specifies relative weights. `behavior` controls
the decision interval in ticks, quantity to collect before selling,
starting skill in tenths and starting coins. Workers start with the
appropriate tool. Allow time for travel and competition. At least one
bot per active role must move and at least one per worker role must both
collect and sell. Check the role totals for attempts, skill failures,
depletions, rejected actions, blocked time in ticks and confirmed sales.

Mixed and crowd runs measure the starting distribution of other players
within sight at the default 1440×900 viewport. Role totals also count
actor entries, exits and movement updates received during measurement.
These include actors in the movement buffer.

## Results and thresholds

Each run saves settings, build, host, map hash, per-tick samples and
aggregate metrics under `.local/bots/runs/`. A tick is 50 ms. Scheduled
ticks contain the scenario event. Other ticks are incidental. Bytes count
application payloads before transport. Empty pings count as messages.
Queue time ends when SQLite starts the batch. Commit time includes the
game tick up to enqueue, queue delay and the SQLite transaction.

`SAVE_BASELINE=name` explicitly replaces a local baseline after a successful
unattended run. `BASELINE=name` requires matching host, map, mode and workload.
Code revisions and limits may differ. A human entering the world excludes
that run from comparison and baseline updates.

For example, set the following limits in a copy of the health preset and
run it with a matching baseline.

```json
{
  "limits": {
    "tick_ms.p95": { "warn_percent": 10, "fail": 50 },
    "scheduled.missed": { "fail": 0 }
  }
}
```

Use `warn` and `fail` for absolute upper bounds or `warn_percent` and
`fail_percent` for relative increases. Warnings preserve a successful exit.
Failed checks, missing required measurements and exceeded failure limits
return a nonzero status. Available distributions are `tick_ms`, `messages`,
`bytes`, `queue_ms`, `sqlite_ms`, `commit_ms` and `rejoin_ms`. Choose
`median`, `p95`, `p99` or `max`. Use `missed` for the count of late ticks.
Prefix tick and save metrics with `scheduled.` or `incidental.` to narrow
the sample set. `start_delay_ms` measures how late a tick started.
`late_ms` measures time beyond its scheduled deadline. A late start can
cause a miss even when the tick itself takes less than 50 ms.

`make test` includes a deliberately omitted write. `make bots-qa` checks
baseline handling and joins both modes as player 501 using the existing
browser test dependencies.
