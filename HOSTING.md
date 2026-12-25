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

### Save upgrade for banking

Banking requires schema 4. Stop the server and upgrade a restored
copy before deploying the new binary. Keep the previous release and
original save together for rollback. Run from the source root.

```sh
export REKINDLEMUD_DATA="$PWD/saves/restored"
sqlite3 -bail "$REKINDLEMUD_DATA/world.sqlite3" 'PRAGMA user_version'
```

Start at the step matching the reported version and continue in order.
For version 4, skip directly to validation.

#### Manual leather armor save upgrade

For version 1, prepare the existing durability data on the copy first.
Version 1 has no material or wear history. Its vests start as intact
deer leather with 35 durability.

```sh
sqlite3 -bail "$REKINDLEMUD_DATA/world.sqlite3" <<'SQL'
BEGIN IMMEDIATE;
.read migrations/002_durability.sql
PRAGMA user_version=2;
COMMIT;
SQL
```

For version 2, run the following in one session. The temporary table
holds equipped vests while the equipment slots change. Leather bundles
split by treatment in both inventory and graves. Cuirasses retain their
material, item identifier suffix and current and maximum durability.

```sh
sqlite3 -bail "$REKINDLEMUD_DATA/world.sqlite3" <<'SQL'
PRAGMA foreign_keys=ON;
BEGIN IMMEDIATE;
.read tools/leather-save.sql
.read migrations/003_equipment.sql
INSERT INTO equipment SELECT * FROM previous_vests;
DROP TABLE previous_vests;
PRAGMA user_version=3;
COMMIT;
SQL
```

For version 3, including saves just converted above, assign
[Flawless quality](docs/craftsmanship.md) (100%) to unscored hides,
leather and armor. This preserves base protection, wear, quantities
and equipment IDs. The script leaves existing scores unchanged.
The server does not assign missing scores at startup.

```sh
sqlite3 -bail "$REKINDLEMUD_DATA/world.sqlite3" <<'SQL'
BEGIN IMMEDIATE;
.read tools/craftsmanship-save.sql
COMMIT;
SQL
```

#### Validation and bank migration

```sh
target/release/rekindlemud --migrate-save
sqlite3 -bail "$REKINDLEMUD_DATA/world.sqlite3" 'PRAGMA user_version'
```

The command upgrades version 3 to 4 and validates all characters, banks
and database integrity in one transaction. At version 4 it only validates.
Verify the reported version is 4. Existing accounts start with empty boxes
and zero bank balances. Existing coins stay in each character’s purse.
Compare purse balances and counts per character and location against the
snapshot, including both leather treatments and all worn, packed and
buried cuirasses.
On any error, keep the original save offline and retry on a fresh copy.
Switch the server to the verified directory only after these checks pass.
