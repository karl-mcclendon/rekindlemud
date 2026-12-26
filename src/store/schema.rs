use super::{SaveMode, characters};
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;

const MIGRATIONS: &[&str] = &[include_str!("../../migrations/001_initial.sql")];

fn version(db: &Connection) -> Result<usize> {
    Ok(db.pragma_query_value(None, "user_version", |row| row.get(0))?)
}

pub(super) fn check(db: &Connection) -> Result<()> {
    ensure!(version(db)? == MIGRATIONS.len(), "Incompatible save schema");
    structure(db)
}

fn structure(db: &Connection) -> Result<()> {
    ensure!(
        db.pragma_query_value(None, "application_id", |r| r.get::<_, i64>(0))? == 1380795442,
        "Incompatible save schema"
    );
    db.prepare(
        "SELECT a.id,a.role,a.email,a.password,a.session,a.expires,c.id,c.owner,c.slot,c.name,c.name_key,
         c.map,c.x,c.z,c.floor,c.str,c.int,c.dex,c.hp,c.stamina,c.coins,
         l.figure,l.skin,l.style,l.hair,l.facial_hair,l.glasses,l.hood,l.shirt,l.pants,l.boots,l.cloak,
         c.training,s.skill,s.tenths,i.item,i.quantity,i.lots,e.slot,e.item,e.piece,g.x,g.z,g.floor,g.coins,b.item,b.quantity,b.lots
         FROM accounts a JOIN characters c ON c.owner=a.id
         JOIN character_appearance l ON l.character_id=c.id JOIN character_skills s ON s.character_id=c.id
         JOIN inventory i ON i.character_id=c.id JOIN equipment e ON e.character_id=c.id
         JOIN graves g ON g.character_id=c.id JOIN grave_items b ON b.character_id=g.character_id LIMIT 0"
    ).context("Incompatible save schema")?;
    db.prepare("SELECT k.owner,k.revision,k.coins,s.slot,s.item,s.quantity,s.lots FROM banks k JOIN bank_slots s ON s.owner=k.owner LIMIT 0").context("Incompatible bank schema")?;
    db.prepare(
        "SELECT id, time, actor, target, action, previous, result, outcome, run FROM audit LIMIT 0",
    )
    .context("Incompatible save schema")?;
    Ok(())
}

fn validate(db: &Connection) -> Result<()> {
    structure(db)?;
    let result: String = db.query_row("PRAGMA integrity_check(1)", [], |row| row.get(0))?;
    ensure!(result == "ok", "Save integrity check failed: {result}");
    ensure!(
        !db.prepare("PRAGMA foreign_key_check")?.exists([])?,
        "Save contains invalid ownership"
    );
    let mut banks = db.prepare("SELECT owner FROM banks")?;
    for owner in banks.query_map([], |row| row.get(0))? {
        super::banks::load(db, owner?)?;
    }
    let mut query =
        db.prepare("SELECT c.id,c.slot,a.role FROM characters c JOIN accounts a ON c.owner=a.id")?;
    let mut rows = query.query([])?;
    while let Some(row) = rows.next()? {
        ensure!(
            row.get::<_, usize>(1)? < super::slots(row.get_ref(2)?.as_str()?),
            "Invalid character slot"
        );
        let id = row.get(0)?;
        characters::load(db, id).with_context(|| format!("Invalid saved character {id}"))?;
    }
    Ok(())
}

fn apply(db: &Connection, pending: &[&str], mut current: usize) -> Result<()> {
    let tx = db.unchecked_transaction()?;
    for sql in pending {
        current += 1;
        tx.execute_batch(sql)
            .with_context(|| format!("Applying save migration {current}"))?;
        tx.pragma_update(None, "user_version", current)?;
    }
    validate(&tx)?;
    tx.commit()?;
    Ok(())
}

pub(super) fn open(db: &Connection, mode: SaveMode) -> Result<()> {
    let current = version(db)?;
    if current == 0 {
        ensure!(
            matches!(mode, SaveMode::Initialize | SaveMode::Local)
                && !db.prepare("SELECT 1 FROM sqlite_schema")?.exists([])?,
            "Incompatible save schema: expected a versioned save"
        );
        return apply(db, MIGRATIONS, 0);
    }
    ensure!(
        current <= MIGRATIONS.len(),
        "Incompatible save schema: version {current} is newer than this server"
    );
    if mode == SaveMode::Migrate {
        apply(db, &MIGRATIONS[current..], current)
    } else {
        ensure!(
            current == MIGRATIONS.len(),
            "Incompatible save schema: run --migrate-save before starting"
        );
        validate(db)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{store::create_character, world::Look};

    #[test]
    fn previous_schemas_require_an_explicit_reset() -> Result<()> {
        let db = Connection::open_in_memory()?;
        open(&db, SaveMode::Local)?;
        assert_eq!(version(&db)?, 1);
        db.pragma_update(None, "user_version", 5)?;
        for mode in [SaveMode::Local, SaveMode::Migrate] {
            assert!(open(&db, mode).is_err());
        }
        assert_eq!(version(&db)?, 5);
        Ok(())
    }

    #[test]
    fn rejects_previous_world_with_same_schema_version() -> Result<()> {
        let db = Connection::open_in_memory()?;
        open(&db, SaveMode::Local)?;
        db.pragma_update(None, "application_id", 0)?;
        for mode in [SaveMode::Local, SaveMode::Migrate] {
            assert!(open(&db, mode).is_err());
        }
        Ok(())
    }

    #[test]
    fn migration_failure_rolls_back_schema_version_and_rows() -> Result<()> {
        let db = Connection::open_in_memory()?;
        open(&db, SaveMode::Local)?;
        db.execute(
            "INSERT INTO accounts(email,password,expires) VALUES('a@b.org','hash',0)",
            [],
        )?;
        create_character(&db, 1, 0, "Ash".into(), Look::default())?.unwrap();
        let initial = version(&db)?;
        for failure in ["INVALID SQL", "DELETE FROM character_appearance"] {
            let result = apply(
                &db,
                &[
                    "CREATE TABLE extra(id INTEGER); UPDATE characters SET coins=17;",
                    failure,
                ],
                initial,
            );
            let error = result.unwrap_err().to_string();
            if failure.starts_with("DELETE") {
                assert!(error.contains("Invalid saved character"), "{error}");
            } else {
                assert!(error.contains("Applying save migration"), "{error}");
            }
            assert_eq!(version(&db)?, initial);
            assert!(!db.table_exists(None, "extra")?);
            assert_eq!(characters::load(&db, 1)?.coins, 0);
        }
        apply(
            &db,
            &[
                "UPDATE characters SET coins=17",
                "UPDATE characters SET coins=coins+2",
            ],
            initial,
        )?;
        assert_eq!(version(&db)?, initial + 2);
        assert_eq!(characters::load(&db, 1)?.coins, 19);
        Ok(())
    }
}
