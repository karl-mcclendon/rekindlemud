mod banks;
mod characters;
mod schema;

use crate::{
    metrics::Metrics,
    worker,
    world::{Character, Edit, Tile},
};
use anyhow::{Context, Result, anyhow, ensure};
pub use characters::create as create_character;
use rusqlite::{Connection, OpenFlags, OptionalExtension, params};
use std::{
    fs::{self, File},
    path::Path,
    sync::{
        Arc,
        mpsc::{self, Sender},
    },
    time::Instant,
};
use tokio::sync::oneshot;

type Operation = Box<dyn FnOnce(&Connection) + Send>;

enum Job {
    Request(Operation),
    Save(
        Vec<Character>,
        Vec<(i64, Tile)>,
        Vec<Edit>,
        Box<dyn FnOnce() + Send>,
    ),
    Sync,
    Stop,
}

#[derive(Clone)]
pub struct Store(Sender<Job>);

pub const GM_SLOT: usize = 4;
pub fn slots(role: &str) -> usize {
    GM_SLOT + usize::from(matches!(role, "gm" | "admin"))
}

pub struct Account {
    pub id: i64,
    pub email: String,
    pub expires: i64,
    pub role: String,
    pub characters: Vec<Option<Character>>,
}

pub type Digest = [u8; 32];

#[derive(PartialEq, Eq)]
pub enum SaveMode {
    Local,
    Required,
    Initialize,
    Migrate,
}

fn database(dir: &Path, mode: SaveMode) -> Result<(File, Connection)> {
    let path = dir.join("world.sqlite3");
    if matches!(mode, SaveMode::Required | SaveMode::Migrate) {
        ensure!(path.is_file(), "Missing save database {}", path.display());
    } else {
        let mut folder = fs::DirBuilder::new();
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut folder, 0o700);
        folder
            .recursive(true)
            .create(dir)
            .context("Cannot create save directory")?;
    }
    let lock = File::options()
        .create(true)
        .truncate(false)
        .write(true)
        .open(dir.join(".lock"))?;
    lock.try_lock()
        .context("Save directory is already in use by another server")?;
    if mode == SaveMode::Initialize {
        for suffix in ["wal", "shm", "journal"] {
            let sidecar = dir.join(format!("world.sqlite3-{suffix}"));
            ensure!(!sidecar.try_exists()?, "Found {}", sidecar.display());
        }
    }
    if matches!(mode, SaveMode::Local | SaveMode::Initialize) {
        let mut options = File::options();
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        options
            .write(true)
            .create(true)
            .create_new(mode == SaveMode::Initialize)
            .truncate(false)
            .open(&path)
            .with_context(|| format!("Cannot create save database {}", path.display()))?;
    }
    let db = Connection::open_with_flags(
        &path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )?;
    db.execute_batch("PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL;")?;
    schema::open(&db, mode)?;
    db.execute_batch("PRAGMA journal_mode = WAL;")?;
    Ok((lock, db))
}

pub fn initialize(dir: &Path) -> Result<()> {
    database(dir, SaveMode::Initialize)?;
    Ok(())
}

pub fn migrate(dir: &Path) -> Result<()> {
    database(dir, SaveMode::Migrate)?;
    Ok(())
}

pub fn health(db: &Connection) -> Result<()> {
    schema::check(db)
}

fn save_characters(
    db: &mut Connection,
    changes: Vec<Character>,
    positions: Vec<(i64, Tile)>,
    edits: Vec<Edit>,
) -> Result<()> {
    let transaction = db.transaction()?;
    for character in changes {
        characters::save(&transaction, &character)?;
    }
    for (id, tile) in positions {
        let updated = transaction
            .prepare_cached("UPDATE characters SET x=?,z=?,floor=? WHERE id=?")?
            .execute(params![tile.x, tile.z, tile.floor, id])?;
        ensure!(updated == 1, "Missing character {id}");
    }
    for edit in edits {
        crate::staff::record_edit(&transaction, edit)?;
    }
    transaction.commit()?;
    Ok(())
}

impl Store {
    pub fn open(
        dir: &Path,
        mode: SaveMode,
        metrics: Arc<Metrics>,
    ) -> Result<(Self, oneshot::Receiver<Result<()>>)> {
        Self::open_with_sync(dir, mode, metrics, request_sync)
    }

    pub(crate) fn open_with_sync(
        dir: &Path,
        mode: SaveMode,
        metrics: Arc<Metrics>,
        mut sync: impl FnMut() -> bool + Send + 'static,
    ) -> Result<(Self, oneshot::Receiver<Result<()>>)> {
        let (lock, mut db) = database(dir, mode)?;
        let (jobs, inbox) = mpsc::channel();
        let done = worker("storage", move || {
            let _lock = lock;
            let mut pending_sync = false;
            for job in inbox {
                match job {
                    Job::Request(request) => request(&db),
                    Job::Save(changes, positions, edits, notify) => {
                        if !changes.is_empty() || !positions.is_empty() {
                            let start = Instant::now();
                            let result = save_characters(&mut db, changes, positions, edits);
                            metrics.save(start.elapsed(), result.is_err());
                            result?;
                            #[cfg(test)]
                            crate::game::bots::committed(start);
                            pending_sync = true;
                        }
                        notify();
                    }
                    Job::Sync => pending_sync = pending_sync && !sync(),
                    Job::Stop => break,
                }
            }
            Ok(())
        })?;
        Ok((Self(jobs), done))
    }

    pub async fn request<T: Send + 'static>(
        &self,
        run: impl FnOnce(&Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let (tx, rx) = oneshot::channel();
        self.0
            .send(Job::Request(Box::new(move |db| {
                let _ = tx.send(run(db));
            })))
            .map_err(|_| anyhow!("Storage stopped"))?;
        rx.await?
    }

    pub fn save(
        &self,
        changes: Vec<Character>,
        positions: Vec<(i64, Tile)>,
        edits: Vec<Edit>,
        notify: impl FnOnce() + Send + 'static,
    ) -> Result<()> {
        #[cfg(test)]
        crate::game::bots::queued(&changes, &positions);
        self.0
            .send(Job::Save(changes, positions, edits, Box::new(notify)))
            .map_err(|_| anyhow!("Storage stopped"))?;
        Ok(())
    }

    pub fn stop(&self) {
        let _ = self.0.send(Job::Stop);
    }

    pub fn sync(&self) -> Result<()> {
        self.0
            .send(Job::Sync)
            .map_err(|_| anyhow!("Storage stopped"))
    }
}

pub(crate) fn request_sync() -> bool {
    if let Some(path) = std::env::var_os("REKINDLEMUD_SYNC_REQUEST")
        && let Err(error) = File::options()
            .create(true)
            .write(true)
            .truncate(false)
            .open(path)
    {
        eprintln!("Cannot request save replication: {error}");
        return false;
    }
    true
}

pub fn register(
    db: &Connection,
    email: String,
    hash: String,
    session: Digest,
    expires: i64,
) -> Result<Option<Account>> {
    use rand_core::{OsRng, RngCore};
    register_with_id(db, email, hash, session, expires, || {
        (OsRng.next_u64() >> 4) as i64
    })
}

fn register_with_id(
    db: &Connection,
    email: String,
    hash: String,
    session: Digest,
    expires: i64,
    mut candidate: impl FnMut() -> i64,
) -> Result<Option<Account>> {
    let id = loop {
        let id = candidate();
        if id == 0 {
            continue;
        }
        let changed = db.execute(
            "INSERT INTO accounts (id,email,password,session,expires)
             VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING ON CONFLICT(email) DO NOTHING",
            params![id, email, hash, session, expires],
        )?;
        if changed == 1 {
            break id;
        }
        if db
            .prepare("SELECT 1 FROM accounts WHERE email=?")?
            .exists([&email])?
        {
            return Ok(None);
        }
    };
    request_sync();
    Ok(Some(Account {
        id,
        role: "player".into(),
        email,
        expires,
        characters: vec![None; GM_SLOT],
    }))
}

pub fn credentials(db: &Connection, email: String) -> Result<Option<(i64, String)>> {
    Ok(db
        .query_row(
            "SELECT id, password FROM accounts WHERE email = ?",
            [email],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?)
}

pub fn login(db: &Connection, id: i64, session: Digest, expires: i64) -> Result<Option<Account>> {
    db.execute(
        "UPDATE accounts SET session = ?, expires = ? WHERE id = ?",
        params![session, expires, id],
    )?;
    account(db, session)
}

pub fn matches_account(db: &Connection, target: i64, email: &str) -> Result<bool> {
    Ok(db
        .prepare("SELECT 1 FROM accounts WHERE id=? AND email=?")?
        .exists(params![target, email])?)
}

pub fn delete_account(db: &Connection, actor: i64, target: i64, email: &str) -> Result<bool> {
    let tx = db.unchecked_transaction()?;
    let role = tx
        .query_row(
            "DELETE FROM accounts WHERE id=? AND email=? RETURNING role",
            params![target, email],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    let Some(role) = role else {
        return Ok(false);
    };
    tx.execute(
        "INSERT INTO audit(actor,target,action,previous,result)
         VALUES(?,?,'Delete account',?,'Deleted')",
        params![
            crate::staff::encode(actor),
            crate::staff::encode(target),
            role
        ],
    )?;
    tx.commit()?;
    request_sync();
    Ok(true)
}

pub fn logout(db: &Connection, session: Digest) -> Result<Option<i64>> {
    Ok(db
        .query_row(
            "UPDATE accounts SET session = NULL, expires = 0 WHERE session = ? RETURNING id",
            [session],
            |row| row.get(0),
        )
        .optional()?)
}

pub fn account(db: &Connection, session: Digest) -> Result<Option<Account>> {
    let Some(mut account) = db
        .query_row(
            "SELECT id, email, expires, role FROM accounts WHERE session = ? AND expires > unixepoch()",
            [session],
            |row| {
                Ok(Account {
                    id: row.get(0)?,
                    email: row.get(1)?,
                    expires: row.get(2)?,
                    role: row.get(3)?,
                    characters: vec![None; slots(&row.get::<_,String>(3)?)],
                })
            },
        )
        .optional()?
    else {
        return Ok(None);
    };
    let bank = Arc::new(banks::load(db, account.id)?);
    let mut query = db.prepare("SELECT id, slot FROM characters WHERE owner = ?")?;
    let mut rows = query.query([account.id])?;
    while let Some(row) = rows.next()? {
        let slot = row.get::<_, usize>(1)?;
        let entry = account
            .characters
            .get_mut(slot)
            .context("Invalid character slot")?;
        let mut character = characters::load(db, row.get(0)?)?;
        character.bank = bank.clone();
        *entry = Some(character);
    }
    Ok(Some(account))
}

pub fn delete_character(
    db: &Connection,
    owner: i64,
    slot: usize,
    id: i64,
    name: &str,
) -> Result<bool> {
    let deleted = db.execute(
        "DELETE FROM characters WHERE owner = ? AND slot = ? AND id = ? AND name_key = ?",
        params![owner, slot, id, name.to_lowercase()],
    )? == 1;
    if deleted {
        request_sync();
    }
    Ok(deleted)
}

#[cfg(test)]
pub fn load_players(db: &Connection, count: usize) -> Result<Vec<Character>> {
    (1..=count as i64)
        .map(|id| characters::load(db, id))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{now, world::Look};
    use tempfile::tempdir;

    #[test]
    fn initialize_never_overwrites_an_existing_save_or_journal() -> Result<()> {
        for name in [
            "world.sqlite3",
            "world.sqlite3-wal",
            "world.sqlite3-shm",
            "world.sqlite3-journal",
        ] {
            let dir = tempdir()?;
            let path = dir.path().join(name);
            fs::write(&path, b"original")?;
            assert!(initialize(dir.path()).is_err());
            assert_eq!(fs::read(&path)?, b"original");
            if name != "world.sqlite3" {
                assert!(!dir.path().join("world.sqlite3").exists());
            }
        }
        Ok(())
    }

    #[test]
    fn required_save_never_creates_or_repairs_a_database() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("world.sqlite3");
        assert!(database(dir.path(), SaveMode::Required).is_err());
        assert!(!path.exists());
        for data in [b"".as_slice(), b"corrupt"] {
            fs::write(&path, data)?;
            assert!(database(dir.path(), SaveMode::Required).is_err());
            assert_eq!(fs::read(&path)?, data);
        }
        let dir = tempdir()?;
        let path = dir.path().join("world.sqlite3");
        let db = Connection::open(&path)?;
        db.execute_batch("CREATE TABLE accounts(id INTEGER);")?;
        assert!(database(dir.path(), SaveMode::Required).is_err());
        assert!(health(&db).is_err());
        db.execute_batch("CREATE TABLE characters(owner INTEGER);")?;
        assert!(database(dir.path(), SaveMode::Required).is_err());
        Ok(())
    }

    fn populated(dir: &Path) -> Result<(Connection, Character)> {
        initialize(dir)?;
        let db = Connection::open(dir.join("world.sqlite3"))?;
        db.execute_batch("PRAGMA foreign_keys = ON")?;
        let owner = register(
            &db,
            "ash@example.org".into(),
            "hash".into(),
            [1; 32],
            now() + 60,
        )?
        .unwrap();
        let ash = create_character(&db, owner.id, 0, "Ash".into(), Look::default())?.unwrap();
        Ok((db, ash))
    }

    #[test]
    fn bank_survives_failed_saves_switches_and_character_deletion() -> Result<()> {
        use crate::world::{Grave, Inventory, Lot, Material, Transfer, items::Species};
        let dir = tempdir()?;
        let (mut db, mut first) = populated(dir.path())?;
        let owner = account(&db, [1; 32])?.unwrap().id;
        let mut second = create_character(&db, owner, 1, "Birch".into(), Look::default())?.unwrap();
        first.coins = 100;
        let leather = |size| Material::skin(Species::Deer, size, 1000).tan(500, false);
        let batches = [
            Lot::stack("leather", 4, Some(leather(35))),
            Lot::stack("leather", 1, Some(leather(38))),
        ];
        let saved = batches.iter().flat_map(Lot::saved_batches).collect();
        assert!(first.inventory.restore_saved("leather", 5, saved));
        let key = first.inventory.lots["leather"][0].key.clone();
        let mut axe = first.inventory.lots["axes"][0].clone();
        axe.condition.as_mut().unwrap().current = 13;
        first.inventory.lots.get_mut("axes").unwrap()[0] = axe.clone();
        save_characters(&mut db, vec![first.clone()], vec![], vec![])?;
        for (item, count, to) in [(key.clone(), 2, 0), (key, 3, 4), (axe.key.clone(), 1, 24)] {
            first
                .transfer(Transfer::Deposit {
                    item,
                    count,
                    to: Some(to),
                })
                .unwrap();
        }
        first
            .transfer(Transfer::Coins {
                deposit: true,
                count: 80,
            })
            .unwrap();
        db.execute_batch("CREATE TEMP TRIGGER fail_save BEFORE DELETE ON inventory BEGIN SELECT RAISE(ABORT,'interrupted'); END;")?;
        assert!(save_characters(&mut db, vec![first.clone()], vec![], vec![]).is_err());
        db.execute_batch("DROP TRIGGER fail_save")?;
        assert_eq!(banks::load(&db, owner)?.revision, 0);
        assert_eq!(characters::load(&db, first.id)?.coins, 100);
        second.bank = first.bank.clone();
        second
            .transfer(Transfer::Withdraw { from: 4, count: 1 })
            .unwrap();
        second
            .transfer(Transfer::Withdraw { from: 24, count: 1 })
            .unwrap();
        first.grave = Some(Box::new(Grave {
            tile: Tile::new(1, 2),
            coins: 20,
            items: Inventory::default(),
        }));
        first.coins = 0;
        save_characters(&mut db, vec![second.clone(), first.clone()], vec![], vec![])?;
        drop(db);
        let db = Connection::open(dir.path().join("world.sqlite3"))?;
        let roster = account(&db, [1; 32])?.unwrap().characters;
        assert_eq!(roster[0].as_ref().unwrap().grave, first.grave);
        assert_eq!(roster[1].as_ref(), Some(&second));
        assert_eq!(roster[0].as_ref().unwrap().bank, second.bank);
        assert_eq!(second.inventory.lots["axes"][1], axe);
        let stack = second.bank.slots[4].as_ref().unwrap();
        assert_eq!(stack.count, 2);
        let materials: Vec<_> = stack
            .saved_batches()
            .map(|lot| lot.material.unwrap())
            .collect();
        assert_eq!(materials, [leather(35), leather(38)]);
        assert!(delete_character(&db, owner, 0, first.id, "Ash")?);
        assert_eq!(banks::load(&db, owner)?, *second.bank);
        Ok(())
    }

    #[test]
    fn account_deletion_requires_a_committed_audit_entry() -> Result<()> {
        let dir = tempdir()?;
        let (db, ash) = populated(dir.path())?;
        let owner = account(&db, [1; 32])?.unwrap();
        db.execute_batch(
            "CREATE TRIGGER reject_audit BEFORE INSERT ON audit
             BEGIN SELECT RAISE(ABORT, 'Audit unavailable'); END;",
        )?;
        assert!(delete_account(&db, owner.id, owner.id, &owner.email).is_err());
        let restored = account(&db, [1; 32])?.unwrap();
        assert_eq!(restored.characters[0].as_ref().unwrap().id, ash.id);
        db.execute_batch("DROP TRIGGER reject_audit")?;
        assert!(delete_account(&db, owner.id, owner.id, &owner.email)?);
        assert!(account(&db, [1; 32])?.is_none());
        assert!(login(&db, owner.id, [2; 32], now() + 60)?.is_none());
        assert!(!db.prepare("SELECT 1 FROM characters")?.exists([])?);
        Ok(())
    }

    #[test]
    fn registration_retries_only_id_collisions() -> Result<()> {
        let dir = tempdir()?;
        let (db, _) = populated(dir.path())?;
        let id: i64 = db.query_row("SELECT id FROM accounts", [], |row| row.get(0))?;
        let other = if id == 1 { 2 } else { 1 };
        let mut ids = [0, id, other].into_iter();
        let account = register_with_id(
            &db,
            "two@example.org".into(),
            "hash".into(),
            [2; 32],
            now() + 60,
            || ids.next().unwrap(),
        )?
        .unwrap();
        assert_eq!(account.id, other);
        let mut ids = [id].into_iter();
        assert!(
            register_with_id(
                &db,
                "ash@example.org".into(),
                "hash".into(),
                [3; 32],
                now() + 60,
                || ids.next().unwrap()
            )?
            .is_none()
        );
        Ok(())
    }

    #[test]
    fn gm_edits_and_history_commit_together_in_order() -> Result<()> {
        let dir = tempdir()?;
        let (mut db, mut ash) = populated(dir.path())?;
        let change = |actor, previous: &str, value: &str| Edit {
            actor,
            target: 1,
            action: "Set Strength".into(),
            previous: previous.into(),
            value: value.into(),
        };
        ash.stats.str = 40;
        let edits = vec![change(1, "10", "20"), change(999, "20", "40")];
        assert!(save_characters(&mut db, vec![ash.clone()], vec![], edits).is_err());
        assert_eq!(characters::load(&db, 1)?.stats.str, 10);
        assert!(!db.prepare("SELECT 1 FROM audit")?.exists([])?);
        ash.stats.str = 10;
        let edits = vec![change(1, "10", "20"), change(1, "20", "10")];
        save_characters(&mut db, vec![ash], vec![], edits)?;
        let history = crate::staff::history(&db, Default::default())?;
        assert_eq!(history["events"][0]["result"], "10");
        assert_eq!(history["events"][1]["result"], "20");
        Ok(())
    }

    #[test]
    fn required_save_rejects_orphans_missing_appearance_and_invalid_names() -> Result<()> {
        for sql in [
            "PRAGMA foreign_keys=OFF; UPDATE characters SET owner=999",
            "DELETE FROM character_appearance",
            "UPDATE characters SET name_key='other'",
            "UPDATE character_appearance SET hair=100",
            "INSERT INTO character_skills VALUES(1,'Mining',1001,0)",
        ] {
            let dir = tempdir()?;
            let (db, _) = populated(dir.path())?;
            db.execute_batch("PRAGMA ignore_check_constraints=ON")?;
            db.execute_batch(sql)?;
            assert!(database(dir.path(), SaveMode::Required).is_err(), "{sql}");
        }
        Ok(())
    }

    #[test]
    fn invalid_progress_is_rejected_without_rewriting_the_save() -> Result<()> {
        for sql in [
            "INSERT INTO character_skills VALUES(1,'Inscription',7,0)",
            "INSERT INTO character_skills VALUES(1,'Carpentry',0,8)",
            "INSERT INTO inventory(character_id,item,quantity) VALUES(1,'unknown',5)",
            "INSERT INTO equipment(character_id,slot,item) VALUES(1,'weapon','logs')",
            "UPDATE equipment SET item='boots:0' WHERE slot='shirt'",
            "INSERT INTO graves(character_id,x,z,floor) VALUES(1,1,2,0)",
        ] {
            let dir = tempdir()?;
            let (db, _) = populated(dir.path())?;
            db.execute_batch(sql)?;
            let version = || db.query_row("PRAGMA data_version", [], |r| r.get::<_, i64>(0));
            let original = version()?;
            assert!(database(dir.path(), SaveMode::Required).is_err(), "{sql}");
            assert!(migrate(dir.path()).is_err(), "{sql}");
            assert!(account(&db, [1; 32]).is_err(), "{sql}");
            assert_eq!(version()?, original);
        }
        Ok(())
    }

    #[test]
    fn checkpoint_preserves_all_components_and_only_writes_changes() -> Result<()> {
        use crate::world::{Grave, Inventory};
        let dir = tempdir()?;
        let (mut db, mut c) = populated(dir.path())?;
        c.map = "Highland".into();
        c.tile = Tile::new(5, 7).on(1);
        c.stats.str = 27;
        c.hp = 130;
        c.stamina = 32;
        c.coins = u32::MAX;
        c.gear.weapon = Some(crate::world::Lot::piece("sword", None));
        c.gear.shield = Some(crate::world::Lot::piece("shield", None));
        c.gear.armor[0] = Some(crate::world::Lot::piece(
            "leather_cuirass",
            Some(crate::world::Material::skin(
                crate::world::items::Species::Deer,
                35,
                1000,
            )),
        ));
        c.gear.clothes = Default::default();
        assert!(c.gear.clothes.restore("pants", "pants:3"));
        c.tenths.insert("Skinning".into(), 473);
        *c.practice.counter("Mining").unwrap() = 19;
        *c.practice.counter("Skinning").unwrap() = 8;
        *c.practice.counter("Lumberjacking").unwrap() = 5;
        assert!(c.inventory.restore("axes", 2));
        assert!(c.inventory.restore("cloak:0", 1));
        let mut items = Inventory::default();
        assert!(items.restore("logs", u32::MAX));
        c.grave = Some(Box::new(Grave {
            coins: 17,
            tile: Tile::new(4, 9).on(1),
            items,
        }));
        save_characters(&mut db, vec![c.clone()], vec![], vec![])?;
        migrate(dir.path())?;
        assert_eq!(characters::load(&db, c.id)?, c);
        let changes = db.total_changes();
        c.stamina += 1;
        save_characters(&mut db, vec![c.clone()], vec![], vec![])?;
        assert_eq!(db.total_changes(), changes + 1);
        c.grave = None;
        c.gear.weapon = Some(crate::world::Lot::piece("axes", None));
        c.inventory = Inventory::default();
        c.practice = Default::default();
        save_characters(&mut db, vec![c.clone()], vec![], vec![])?;
        assert_eq!(characters::load(&db, c.id)?, c);
        assert!(!db.prepare("SELECT 1 FROM grave_items")?.exists([])?);
        Ok(())
    }

    #[test]
    fn failed_checkpoint_rolls_back_all_characters_and_positions() -> Result<()> {
        let dir = tempdir()?;
        let (mut db, ash) = populated(dir.path())?;
        let birch = create_character(
            &db,
            account(&db, [1; 32])?.unwrap().id,
            1,
            "Birch".into(),
            Look::default(),
        )?
        .unwrap();
        let mut giver = ash.clone();
        giver.gear.clothes = Default::default();
        let mut receiver = birch.clone();
        assert!(receiver.inventory.restore("shirt:0", 1));
        assert!(
            save_characters(
                &mut db,
                vec![giver, receiver],
                vec![(999, Tile::default())],
                vec![]
            )
            .is_err()
        );
        assert_eq!(characters::load(&db, ash.id)?, ash);
        assert_eq!(characters::load(&db, birch.id)?, birch);
        Ok(())
    }

    #[test]
    fn a_single_character_save_is_rejected_without_modification() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("world.sqlite3");
        let db = Connection::open(&path)?;
        db.execute_batch(
            "CREATE TABLE accounts (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL,
                    password TEXT NOT NULL, session BLOB UNIQUE, expires INTEGER NOT NULL);
             CREATE TABLE characters (owner INTEGER PRIMARY KEY REFERENCES accounts(id),
                    name TEXT UNIQUE NOT NULL, state TEXT NOT NULL);",
        )?;
        drop(db);
        let before = fs::read(&path)?;
        for mode in [SaveMode::Required, SaveMode::Local, SaveMode::Migrate] {
            let error = database(dir.path(), mode).unwrap_err();
            assert!(error.to_string().contains("Incompatible save schema"));
            assert_eq!(fs::read(&path)?, before);
        }
        Ok(())
    }

    #[test]
    fn stale_selection_and_late_saves_cannot_touch_a_reused_slot() -> Result<()> {
        let dir = tempdir()?;
        let (_lock, mut db) = database(dir.path(), SaveMode::Local)?;
        let owner = register(
            &db,
            "a@example.org".into(),
            "hash".into(),
            [1; 32],
            now() + 60,
        )?
        .unwrap()
        .id;
        let original = create_character(&db, owner, 3, "Rowan".into(), Look::default())?.unwrap();
        assert!(!delete_character(&db, owner + 1, 3, original.id, "Rowan")?);
        assert!(!delete_character(&db, owner, 2, original.id, "Rowan")?);
        assert!(!delete_character(&db, owner, 3, original.id, "Birch")?);
        assert!(delete_character(&db, owner, 3, original.id, "Rowan")?);
        let look = Look {
            figure: 1,
            ..Look::default()
        };
        let replacement = create_character(&db, owner, 3, "Rowan".into(), look)?.unwrap();
        assert!(replacement.id > original.id);
        assert!(!delete_character(&db, owner, 3, original.id, "Rowan")?);
        assert!(save_characters(&mut db, vec![original], vec![], vec![]).is_err());
        let restored = account(&db, [1; 32])?.unwrap().characters[3]
            .take()
            .unwrap();
        assert_eq!(restored.id, replacement.id);
        assert_eq!(restored.look.figure, 1);
        Ok(())
    }

    #[tokio::test]
    async fn account_and_character_constraints_survive_restart() -> Result<()> {
        let dir = tempdir()?;
        let (store, done) = Store::open(dir.path(), SaveMode::Local, Arc::default())?;
        assert!(Store::open(dir.path(), SaveMode::Required, Arc::default()).is_err());
        let expiry = now() + 3600;
        store
            .request(move |db| {
                let email = "birch@example.org".to_string();
                let id = register(db, email.clone(), "hash".into(), [1; 32], expiry)?
                    .unwrap()
                    .id;
                assert!(register(db, email, "second".into(), [2; 32], expiry)?.is_none());
                let other = register(
                    db,
                    "ash@example.org".into(),
                    "hash".into(),
                    [3; 32],
                    now() - 1,
                )?
                .unwrap();
                assert!(account(db, [3; 32])?.is_none());
                let create = |owner, slot, name: &str| {
                    create_character(db, owner, slot, name.into(), Look::default())
                };
                assert!(create(id, 0, "Birch")?.is_some());
                assert!(create(id, 0, "Aspen")?.is_none());
                assert!(create(id, 3, "Aspen")?.is_some());
                assert!(create(other.id, 0, "BIRCH")?.is_none());
                assert!(create(id, GM_SLOT + 1, "Ash").is_err());
                Ok(())
            })
            .await?;
        store.stop();
        done.await??;

        let (store, done) = Store::open(dir.path(), SaveMode::Required, Arc::default())?;
        store
            .request(move |db| {
                let birch = account(db, [1; 32])?.unwrap();
                assert_eq!(birch.characters[0].as_ref().unwrap().name, "Birch");
                assert!(birch.characters[1].is_none());
                assert!(birch.characters[2].is_none());
                assert_eq!(birch.characters[3].as_ref().unwrap().name, "Aspen");
                login(db, birch.id, [4; 32], expiry)?;
                assert!(account(db, [1; 32])?.is_none());
                assert_eq!(logout(db, [4; 32])?, Some(birch.id));
                assert!(account(db, [4; 32])?.is_none());
                Ok(())
            })
            .await?;
        store.stop();
        done.await??;
        Ok(())
    }
}
