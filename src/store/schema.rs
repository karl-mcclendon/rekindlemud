use super::{SaveMode, characters};
use anyhow::{Context, Result, ensure};
use rusqlite::Connection;

const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/001_initial.sql"),
    include_str!("../../migrations/002_durability.sql"),
    concat!(
        include_str!("../../tools/leather-save.sql"),
        include_str!("../../migrations/003_equipment.sql"),
        "INSERT INTO equipment SELECT * FROM previous_vests; DROP TABLE previous_vests;",
    ),
    concat!(
        include_str!("../../tools/craftsmanship-save.sql"),
        include_str!("../../migrations/004_banking.sql"),
    ),
    include_str!("../../migrations/005_progression.sql"),
];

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
        let mut query = db.prepare(
            "SELECT c.id, c.str+c.dex+c.int AS stats, coalesce(sum(s.tenths),0) AS skills
             FROM characters c LEFT JOIN character_skills s ON c.id=s.character_id
             GROUP BY c.id HAVING stats > ? OR skills > ? ORDER BY c.id",
        )?;
        let invalid = query
            .query_map([crate::world::STAT_CAP, crate::world::SKILL_CAP], |row| {
                Ok(format!(
                    "character {} (stats {}, skills {:.1})",
                    row.get::<_, i64>(0)?,
                    row.get::<_, i64>(1)?,
                    row.get::<_, i64>(2)? as f64 / 10.0
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        ensure!(
            invalid.is_empty(),
            "Over progression caps: {}",
            invalid.join(", ")
        );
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
    use crate::{
        store::{banks, create_character},
        world::Look,
    };

    #[test]
    fn upgrade_preserves_pack_worn_items_and_graves() -> Result<()> {
        for source in 1..=3 {
            upgrade_from(source)?;
        }
        Ok(())
    }

    fn upgrade_from(source: usize) -> Result<()> {
        let db = Connection::open_in_memory()?;
        db.execute_batch(MIGRATIONS[0])?;
        db.execute_batch("
            PRAGMA user_version=1;
            INSERT INTO accounts(email,password,expires) VALUES('a@b.org','hash',0);
            INSERT INTO characters VALUES(1,1,0,'Ash','ash','Meadow',4,5,0,10,10,10,80,90,12);
            INSERT INTO character_appearance VALUES(1,0,0,0,0,0,0,0,0,0,0,0);
            INSERT INTO inventory VALUES(1,'axes',2),(1,'hide',3),(1,'leather',1),(1,'logs',4);
            INSERT INTO equipment VALUES(1,'weapon','knife'),(1,'armor','armor'),(1,'shirt','shirt:0');
            INSERT INTO graves VALUES(1,2,3,0);
            INSERT INTO grave_items VALUES(1,'shield',2),(1,'armor',1),(1,'hide',1);
        ")?;
        for step in 2..=source {
            db.execute_batch(MIGRATIONS[step - 1])?;
            db.pragma_update(None, "user_version", step)?;
        }
        if source >= 2 {
            db.execute_batch(
                "UPDATE equipment SET piece=json_set(piece, '$.condition.current', 12)
                 WHERE slot IN ('armor','torso');",
            )?;
        }
        if source == 3 {
            db.execute_batch(
                "UPDATE grave_items SET lots=json_set(lots, '$[0].material.quality_thirds', 360)
                 WHERE item='leather_cuirass';",
            )?;
        }
        assert!(open(&db, SaveMode::Local).is_err());
        assert_eq!(version(&db)?, source);
        open(&db, SaveMode::Migrate)?;
        open(&db, SaveMode::Local)?;
        let mut c = characters::load(&db, 1)?;
        assert_eq!((c.coins, c.hp, c.inventory.logs), (12, 80, 4));
        let axes = &c.inventory.lots["axes"];
        assert_eq!(axes.len(), 2);
        assert_ne!(axes[0].key, axes[1].key);
        assert_eq!(axes[0].condition.unwrap().current, 40);
        assert_eq!(c.inventory.lots["hide"][0].count, 3);
        let deer = c.inventory.lots["leather"][0].material.unwrap();
        assert_eq!(deer.original, 35);
        assert_eq!(deer.quality_thirds, 300);
        let worn = c.gear.armor[0].as_ref().unwrap();
        assert_eq!(worn.material, Some(deer));
        assert_eq!(
            worn.condition.unwrap().current,
            if source == 1 { 35 } else { 12 }
        );
        assert_eq!(worn.protection(), 8);
        assert_eq!(c.gear.weapon.as_ref().unwrap().item(), "knife");
        assert_eq!(c.gear.clothes.garments().next().unwrap().1, "shirt:0");
        let grave = &c.grave.as_ref().unwrap().items.lots;
        assert_eq!(grave["shield"].len(), 2);
        assert_eq!(grave["shield"][0].condition.unwrap().max, 20);
        assert_eq!(grave["leather_cuirass"][0].condition.unwrap().max, 35);
        let mut scored = deer;
        if source == 3 {
            scored.quality_thirds = 360;
        }
        assert_eq!(grave["leather_cuirass"][0].material, Some(scored));
        assert_eq!(c.grave.as_ref().unwrap().coins, 0);
        assert_eq!(banks::load(&db, 1)?, Default::default());
        assert_eq!(grave["hide"][0].material, Some(deer));
        open(&db, SaveMode::Migrate)?;
        assert_eq!(characters::load(&db, 1)?, c);
        c.gear
            .weapon
            .as_mut()
            .unwrap()
            .condition
            .as_mut()
            .unwrap()
            .current = 0;
        c.inventory.lots.get_mut("axes").unwrap()[1]
            .condition
            .as_mut()
            .unwrap()
            .current = 39;
        c.grave
            .as_mut()
            .unwrap()
            .items
            .lots
            .get_mut("leather_cuirass")
            .unwrap()[0]
            .condition
            .as_mut()
            .unwrap()
            .current = 4;
        let cuirass = c.gear.armor[0].as_mut().unwrap();
        cuirass.material.as_mut().unwrap().quality_thirds = 360;
        characters::save(&db, &c)?;
        open(&db, SaveMode::Local)?;
        assert_eq!(characters::load(&db, 1)?, c);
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
    fn manual_upgrade_reports_caps_before_removing_practice() -> Result<()> {
        let db = Connection::open_in_memory()?;
        for (i, sql) in MIGRATIONS[..4].iter().enumerate() {
            db.execute_batch(sql)?;
            db.pragma_update(None, "user_version", i + 1)?;
        }
        db.execute_batch(
            "
            INSERT INTO accounts(email,password,expires) VALUES('a@b.org','hash',0);
            INSERT INTO characters VALUES(1,1,0,'Ash','ash','Meadow',4,5,0,100,100,26,80,90,12);
            INSERT INTO character_appearance VALUES(1,0,0,0,0,0,0,0,0,0,0,0);
            INSERT INTO character_skills VALUES(1,'Mining',451,19);",
        )?;
        assert!(
            open(&db, SaveMode::Migrate)
                .unwrap_err()
                .to_string()
                .contains("character 1 (stats 226")
        );
        assert_eq!(version(&db)?, 4);
        db.execute("UPDATE characters SET dex=25", [])?;
        for skill in &crate::world::SKILLS[..7] {
            db.execute("INSERT INTO character_skills VALUES(1,?,1000,0)", [skill])?;
        }
        assert!(
            open(&db, SaveMode::Migrate)
                .unwrap_err()
                .to_string()
                .contains("skills 745.1")
        );
        assert_eq!(
            db.query_row(
                "SELECT practice FROM character_skills WHERE skill='Mining'",
                [],
                |r| r.get::<_, i32>(0)
            )?,
            19
        );
        db.execute("DELETE FROM character_skills WHERE skill='Cooking'", [])?;
        open(&db, SaveMode::Migrate)?;
        let c = characters::load(&db, 1)?;
        assert_eq!(c.tenths["Mining"], 451);
        assert!(c.training.is_empty());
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
