# Host a RekindleMUD world

Use a dedicated unprivileged Unix account. Install stable Rust, a C compiler,
Make, Node.js 22.18 or later, npm and Python 3.11 or later. Run these commands
in the public checkout. No AWS account or GitHub login is required.

## Build and run

```sh
make web
cargo build --locked --release
export REKINDLEMUD_DATA="$PWD/saves/server"
export REKINDLEMUD_REQUIRE_SAVE=1
mkdir -p -m 700 saves
export REKINDLEMUD_STAFF_SOCKET="$PWD/saves/staff.sock"
target/release/rekindlemud --init-save
target/release/rekindlemud
```

Initialize only once. On subsequent starts use the same environment and
run the binary without arguments. Keep the socket in a private directory.
The server refuses to start if the required save is missing.

Visit <http://127.0.0.1:4000> and create an account and character.
For remote play, point a DNS record at your host. Build with
`REKINDLEMUD_PUBLIC_ORIGIN=https://game.example.org make web` using your
own domain so link previews use absolute URLs. Allow inbound TCP 80
and 443 and use a reverse proxy that terminates HTTPS, preserves the Host
header and forwards WebSocket upgrades. For example, in a Caddyfile use

```caddyfile
game.example.org {
    reverse_proxy 127.0.0.1:4000
}
```

Replace the example domain. Check `/healthz` and enter the world over HTTPS.
Keep port 4000, the editor, the save directory and staff socket private.
Configure your service manager with the release directory as its working
directory and absolute paths for the data and socket. Stop with SIGTERM.

To package the game, run
`deploy/package.sh target/release/rekindlemud release.tar.gz`.
Extract it on a compatible host. Run `./rekindlemud` from that directory.
Keep the matching checkout for the operator tools. The package includes
the map, web client, license files and server dependency notices.

## Staff roles

Run as the server user with the same socket environment variable.
Use the account ID shown at character selection.

```sh
python3 tools/roles.py K7MX-4R92-PQ6W admin
python3 tools/roles.py K7MX-4R92-PQ6W gm
python3 tools/roles.py K7MX-4R92-PQ6W player --confirm K7MX-4R92-PQ6W
```

Each change signs the player out. Demotion to player permanently deletes
the GM character and its possessions. The audit history at `/admin` records
the local user ID and request ID. Review the history before retrying a
request if the result is unknown.

In **Administration → Accounts**, browse accounts in email order or
search by account ID or part of an email address.
Choose **Delete…**, verify the email, account ID, role and character count,
then confirm with **Delete account**. To delete your own account, use
**Delete my account** in Settings or character selection.

Deletion disconnects the player and removes all slots, including the GM
slot. The audit entry retains the actor and target IDs and the previous
role. Restoring an earlier backup can restore deleted accounts.

## Backup and restore

```sh
python3 tools/snapshot.py backup "$REKINDLEMUD_DATA" world-backup.sqlite3
```

Use a new filename each time. The snapshot includes accounts, password
hashes, characters and staff history. Keep backups private and off the
game host. Save the matching release and map. Stop the server before
restoring into a new directory.

```sh
python3 tools/snapshot.py restore "$PWD/saves/restored" world-backup.sqlite3
export REKINDLEMUD_DATA="$PWD/saves/restored"
target/release/rekindlemud
```

Restore clears sessions. Verify account roles and character progress before
reopening public access. Update the service environment to use the restored
directory. Keep the previous save until the restore passes verification.

### Save baseline

The [version 1 baseline](migrations/001_initial.sql) includes bank boxes,
training settings and individual equipment grades. Earlier releases with
schemas 1 through 5 used a different save format. Keep the old release
and its save together for rollback. Start a new world in a fresh directory
with `--init-save`. The server never resets characters automatically.

Run `--migrate-save` on a stopped copy to validate the current baseline.
It checks SQLite integrity, ownership, characters and bank contents.
There is no conversion from earlier skill lists or material grades.
