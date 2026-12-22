use crate::{store, world::Edit};
use anyhow::{Result, ensure};
use rusqlite::{Connection, params};
use serde::Deserialize;
use serde_json::{Value, json};

const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

pub fn encode(id: i64) -> String {
    let mut value = String::with_capacity(14);
    for i in (0..12).rev() {
        if i == 7 || i == 3 {
            value.push('-')
        }
        value.push(ALPHABET[((id >> (i * 5)) & 31) as usize] as char);
    }
    value
}

pub fn decode(value: &str) -> Result<i64> {
    let mut id = 0;
    ensure!(value.len() == 14, "Invalid account ID");
    for byte in value.bytes().filter(|b| *b != b'-') {
        let Some(digit) = ALPHABET.iter().position(|b| *b == byte) else {
            anyhow::bail!("Invalid account ID")
        };
        id = (id << 5) | digit as i64;
    }
    ensure!(id > 0 && encode(id) == value, "Invalid account ID");
    Ok(id)
}

pub fn accounts(db: &Connection, search: &str, after: &str, actor: i64) -> Result<Value> {
    let mut query = db.prepare(
        "SELECT a.id,a.email,a.role,(SELECT count(*) FROM characters WHERE owner=a.id)
         FROM accounts a
         WHERE a.email>?3 AND (?2='' OR a.id=?1 OR instr(a.email,lower(?2))>0)
         ORDER BY a.email LIMIT 21",
    )?;
    let mut matches = query
        .query_map(
            params![decode(&search.to_ascii_uppercase()).ok(), search, after],
            |row| {
                let id = row.get(0)?;
                Ok(json!({
                    "accountId": encode(id),
                    "email": row.get::<_, String>(1)?,
                    "role": row.get::<_, String>(2)?,
                    "characters": row.get::<_, usize>(3)?,
                    "self": id == actor,
                }))
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let more = matches.len() > 20;
    matches.truncate(20);
    Ok(json!({"accounts": matches, "more": more}))
}

pub fn record_edit(db: &Connection, edit: Edit) -> Result<()> {
    let identity = |id: i64| -> Result<String> {
        Ok(
            db.query_row("SELECT owner,name FROM characters WHERE id=?", [id], |r| {
                Ok(format!(
                    "{} · {} #{}",
                    encode(r.get(0)?),
                    r.get::<_, String>(1)?,
                    id
                ))
            })?,
        )
    };
    db.execute(
        "INSERT INTO audit(actor,target,action,previous,result) VALUES(?,?,?,?,?)",
        params![
            identity(edit.actor)?,
            identity(edit.target)?,
            format!("Set {}", edit.field),
            edit.previous,
            edit.value
        ],
    )?;
    Ok(())
}

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Filters {
    search: String,
    action: String,
    date: String,
    before: Option<i64>,
}

pub fn history(db: &Connection, filters: Filters) -> Result<Value> {
    let mut query = db.prepare(
        "SELECT id,time,actor,target,action,previous,result,outcome,run FROM audit
         WHERE id < ?1 AND (?2='' OR instr(lower(actor),lower(?2))>0 OR instr(lower(target),lower(?2))>0)
         AND (?3='' OR action=?3) AND (?4='' OR date(time,'unixepoch')=?4)
         ORDER BY id DESC LIMIT 51",
    )?;
    let mut events = query
        .query_map(
            params![
                filters.before.unwrap_or(i64::MAX),
                filters.search.trim(),
                filters.action,
                filters.date
            ],
            |r| {
                Ok(json!({
                    "id": r.get::<_, i64>(0)?,
                    "time": r.get::<_, i64>(1)?,
                    "actor": r.get::<_, String>(2)?,
                    "target": r.get::<_, String>(3)?,
                    "action": r.get::<_, String>(4)?,
                    "previous": r.get::<_, String>(5)?,
                    "result": r.get::<_, String>(6)?,
                    "outcome": r.get::<_, String>(7)?,
                    "run": r.get::<_, Option<String>>(8)?
                }))
            },
        )?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    let more = events.len() > 50;
    events.truncate(50);
    let actions = db
        .prepare("SELECT DISTINCT action FROM audit ORDER BY action")?
        .query_map([], |row| row.get::<_, String>(0))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({"events":events,"more":more,"actions":actions}))
}

#[cfg(unix)]
mod control {
    use super::*;
    use crate::{game::Game, store::Store};
    use rusqlite::OptionalExtension;
    use std::{
        env, fs,
        os::unix::fs::{FileTypeExt, PermissionsExt},
        path::PathBuf,
        time::Duration,
    };
    use tokio::{
        io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader},
        net::{UnixListener, UnixStream},
        time::timeout,
    };

    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Change {
        account: String,
        role: String,
        confirm: String,
        actor: String,
        run: String,
    }

    async fn change(store: &Store, game: &Game, change: Change, uid: u32) -> Result<&'static str> {
        let id = decode(&change.account)?;
        ensure!(
            matches!(change.role.as_str(), "player" | "gm" | "admin"),
            "Invalid role"
        );
        let actor = if change.actor == "local" {
            ensure!(
                change.run.len() == 32 && change.run.bytes().all(|b| b.is_ascii_hexdigit()),
                "Invalid local request ID"
            );
            format!("Local UID {uid}")
        } else {
            for number in [&change.actor, &change.run] {
                ensure!(
                    !number.is_empty()
                        && number.len() <= 20
                        && number.bytes().all(|b| b.is_ascii_digit()),
                    "Invalid workflow identity"
                );
            }
            format!("GitHub #{}", change.actor)
        };
        let _block = game.logins.write().await;
        let previous = store
            .request(move |db| {
                let prior = db
                    .query_row(
                        "SELECT actor,target,result FROM audit WHERE run=?",
                        [&change.run],
                        |r| {
                            Ok((
                                r.get::<_, String>(0)?,
                                r.get::<_, String>(1)?,
                                r.get::<_, String>(2)?,
                            ))
                        },
                    )
                    .optional()?;
                if let Some((author, target, role)) = prior {
                    ensure!(
                        author == actor && target == change.account && role == change.role,
                        "Workflow run already used"
                    );
                    return Ok(None);
                }
                let role = db
                    .query_row("SELECT role FROM accounts WHERE id=?", [id], |r| {
                        r.get::<_, String>(0)
                    })
                    .optional()?
                    .ok_or_else(|| anyhow::anyhow!("Account not found"))?;
                ensure!(role != change.role, "Account already has that role");
                let gm = db
                    .query_row(
                        "SELECT id,name FROM characters WHERE owner=? AND slot=?",
                        params![id, store::GM_SLOT],
                        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
                    )
                    .optional()?;
                if change.role == "player" {
                    ensure!(
                        change.confirm == change.account,
                        "Repeat the account ID to confirm demotion"
                    )
                }
                db.execute(
                    "UPDATE accounts SET session=NULL, expires=0 WHERE id=?",
                    [id],
                )?;
                Ok(Some((role, gm, actor, change)))
            })
            .await?;
        let Some((role, gm, actor, change)) = previous else {
            return Ok("Already committed");
        };
        game.retire(id).await?;
        store
            .request(move |db| {
                let tx = db.unchecked_transaction()?;
                let count = tx.execute(
                    "UPDATE accounts SET role=? WHERE id=? AND role=? AND session IS NULL",
                    params![change.role, id, role],
                )?;
                ensure!(count == 1, "Account changed");
                if change.role == "player"
                    && let Some((character, name)) = gm
                {
                    let deleted = tx.execute(
                        "DELETE FROM characters WHERE id=? AND owner=? AND slot=?",
                        params![character, id, store::GM_SLOT],
                    )?;
                    ensure!(deleted == 1, "GM character changed");
                    tx.execute(
                        "INSERT INTO audit(actor,target,action,previous,result)
                         VALUES(?,?,'Delete GM',?,'Deleted')",
                        params![actor, change.account, format!("{name} #{character}")],
                    )?;
                }
                tx.execute(
                    "INSERT INTO audit(actor,target,action,previous,result,run)
                     VALUES(?,?,'Change role',?,?,?)",
                    params![actor, change.account, role, change.role, change.run],
                )?;
                tx.commit()?;
                store::request_sync();
                Ok("Committed")
            })
            .await
    }

    async fn receive(stream: &mut UnixStream) -> Result<Change> {
        let mut data = Vec::new();
        let mut input = BufReader::new(stream.take(1024));
        timeout(Duration::from_secs(3), input.read_until(b'\n', &mut data)).await??;
        ensure!(data.last() == Some(&b'\n'), "Incomplete request");
        Ok(serde_json::from_slice(&data)?)
    }

    pub fn start(store: Store, game: Game) -> Result<Option<tokio::task::JoinHandle<()>>> {
        let Some(path) = env::var_os("REKINDLEMUD_STAFF_SOCKET").map(PathBuf::from) else {
            return Ok(None);
        };
        if let Ok(info) = fs::symlink_metadata(&path) {
            ensure!(info.file_type().is_socket(), "Invalid staff socket path");
            match std::os::unix::net::UnixStream::connect(&path) {
                Err(e) if e.kind() == std::io::ErrorKind::ConnectionRefused => {
                    fs::remove_file(&path)?
                }
                _ => anyhow::bail!("Staff socket already in use"),
            }
        }
        let socket = UnixListener::bind(&path)?;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o600))?;
        Ok(Some(tokio::spawn(async move {
            while let Ok((mut stream, _)) = socket.accept().await {
                let result = match receive(&mut stream).await {
                    Ok(request) => match stream.peer_cred() {
                        Ok(peer) => change(&store, &game, request, peer.uid()).await,
                        Err(error) => Err(error.into()),
                    },
                    Err(error) => Err(error),
                };
                let reply = match result {
                    Ok(status) => format!("OK {status}\n"),
                    Err(error) => format!("ERROR {error}\n"),
                };
                let _ = stream.write_all(reply.as_bytes()).await;
            }
        })))
    }
}

#[cfg(unix)]
pub use control::start;

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn account_ids() {
        for id in [1, 31, 32, 1 << 52, (1 << 60) - 1] {
            assert_eq!(decode(&encode(id)).unwrap(), id)
        }
        for invalid in ["0000-0000-0000", "AAAA-AAAA-AAAA-", "0000-0000-000O", "1"] {
            assert!(decode(invalid).is_err())
        }
    }
}
