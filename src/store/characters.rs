use crate::world::{Character, Grave, Inventory, Look, Lot, SKILLS, Stats, Tile};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OptionalExtension, Row, params};
use std::collections::BTreeMap;

fn tile(row: &Row<'_>) -> rusqlite::Result<Tile> {
    Ok(Tile {
        x: row.get("x")?,
        z: row.get("z")?,
        floor: row.get("floor")?,
    })
}

fn appearance(db: &Connection, id: i64) -> Result<Look> {
    let look = db
        .prepare_cached(
            "SELECT figure,skin,style,hair,facial_hair,glasses,hood,shirt,pants,boots,cloak
         FROM character_appearance WHERE character_id=?",
        )?
        .query_row([id], |r| {
            Ok(Look {
                figure: r.get(0)?,
                skin: r.get(1)?,
                style: r.get(2)?,
                hair: r.get(3)?,
                facial_hair: r.get(4)?,
                glasses: r.get(5)?,
                hood: r.get(6)?,
                shirt: r.get(7)?,
                pants: r.get(8)?,
                boots: r.get(9)?,
                cloak: r.get(10)?,
            })
        })?;
    ensure!(look.valid(), "Invalid appearance for character {id}");
    Ok(look)
}

fn inventory(db: &Connection, id: i64, table: &str) -> Result<Inventory> {
    let mut bag = Inventory::default();
    let mut query = db.prepare_cached(&format!(
        "SELECT item,quantity,lots FROM {table} WHERE character_id=?"
    ))?;
    let mut rows = query.query([id])?;
    while let Some(row) = rows.next()? {
        let item: String = row.get(0)?;
        ensure!(
            bag.restore_saved(
                &item,
                row.get(1)?,
                serde_json::from_str(&row.get::<_, String>(2)?)?
            ),
            "Invalid stack {item} for character {id}"
        );
    }
    Ok(bag)
}

fn equipment(db: &Connection, c: &mut Character) -> Result<()> {
    let mut query =
        db.prepare_cached("SELECT slot,item,piece FROM equipment WHERE character_id=?")?;
    let mut rows = query.query([c.id])?;
    while let Some(row) = rows.next()? {
        let slot: String = row.get(0)?;
        let item: String = row.get(1)?;
        let data: Option<String> = row.get(2)?;
        if let Some(expected) = crate::world::items::slot(&item) {
            let lot: Lot = serde_json::from_str(&data.context("Missing equipped item")?)?;
            ensure!(
                slot == expected && lot.valid(&item),
                "Invalid equipment {slot} / {item}"
            );
            *c.gear.slot_mut(expected) = Some(lot);
        } else {
            ensure!(
                data.is_none() && c.gear.clothes.restore(&slot, &item),
                "Invalid equipment {slot} / {item}"
            );
        }
    }
    Ok(())
}

pub(super) fn load(db: &Connection, id: i64) -> Result<Character> {
    let look = appearance(db, id)?;
    let mut query = db.prepare_cached(
        "SELECT slot,name,name_key,map,x,z,floor,str,int,dex,hp,stamina,coins FROM characters WHERE id=?"
    )?;
    let mut rows = query.query([id])?;
    let r = rows.next()?.context("Missing character")?;
    let name: String = r.get("name")?;
    ensure!(
        crate::auth::valid_name(&name) && name.to_lowercase() == r.get::<_, String>("name_key")?,
        "Invalid character name for {id}"
    );
    let mut c = Character {
        id,
        gm: r.get::<_, usize>("slot")? == super::GM_SLOT,
        name,
        look,
        map: r.get("map")?,
        tile: tile(r)?,
        stats: Stats {
            str: r.get("str")?,
            int: r.get("int")?,
            dex: r.get("dex")?,
        },
        hp: r.get("hp")?,
        stamina: r.get("stamina")?,
        coins: r.get("coins")?,
        gear: Default::default(),
        inventory: inventory(db, id, "inventory")?,
        tenths: BTreeMap::new(),
        practice: Default::default(),
        grave: None,
        bank: Default::default(),
    };
    equipment(db, &mut c)?;
    ensure!(
        c.gear.strength() <= c.stats.str,
        "Armor exceeds Strength for character {id}"
    );
    ensure!(
        c.gear.armor[crate::world::items::region("feet")].is_none()
            || !c.gear.clothes.garments().any(|(slot, _)| slot == "boots"),
        "Duplicate footwear for character {id}"
    );
    let mut skills = db.prepare_cached(
        "SELECT skill,tenths,practice FROM character_skills WHERE character_id=?",
    )?;
    let mut rows = skills.query([id])?;
    while let Some(row) = rows.next()? {
        let skill: String = row.get(0)?;
        let rank: u16 = row.get(1)?;
        let practice: u8 = row.get(2)?;
        ensure!(
            SKILLS.contains(&skill.as_str()) && rank <= 1000 && practice < 20,
            "Invalid skill {skill}"
        );
        if practice > 0 {
            *c.practice
                .counter(&skill)
                .context("Invalid practice skill")? = practice;
        }
        if rank > 0 {
            c.tenths.insert(skill, rank);
        }
    }
    if let Some((tile, coins)) = db
        .prepare_cached("SELECT x,z,floor,coins FROM graves WHERE character_id=?")?
        .query_row([id], |r| Ok((tile(r)?, r.get(3)?)))
        .optional()?
    {
        let items = inventory(db, id, "grave_items")?;
        ensure!(
            coins > 0 || items != Inventory::default(),
            "Empty grave for character {id}"
        );
        c.grave = Some(Box::new(Grave { tile, items, coins }));
    }
    Ok(c)
}

pub fn create(
    db: &Connection,
    owner: i64,
    slot: usize,
    name: String,
    look: Look,
) -> Result<Option<Character>> {
    ensure!(
        look.valid() && crate::auth::valid_name(&name),
        "Invalid character"
    );
    let tx = db.unchecked_transaction()?;
    let mut c = Character::new(0, name, look);
    c.gm = slot == super::GM_SLOT;
    let inserted = tx.execute(
        "INSERT INTO characters(owner,slot,name,name_key,map,x,z,floor,str,int,dex,hp,stamina,coins)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
        params![owner, slot, c.name, c.name.to_lowercase(), c.map, c.tile.x, c.tile.z, c.tile.floor,
            c.stats.str, c.stats.int, c.stats.dex, c.hp, c.stamina, c.coins],
    )?;
    if inserted == 0 {
        return Ok(None);
    }
    c.id = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO character_appearance(character_id,figure,skin,style,hair,facial_hair,glasses,hood,shirt,pants,boots,cloak)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        params![c.id,look.figure,look.skin,look.style,look.hair,look.facial_hair,look.glasses,look.hood,
            look.shirt,look.pants,look.boots,look.cloak],
    )?;
    save_equipment(&tx, &c)?;
    save_inventory(&tx, c.id, "inventory", &c.inventory)?;
    tx.commit()?;
    super::request_sync();
    Ok(Some(c))
}

fn sync_rows<T: PartialEq>(
    db: &Connection,
    id: i64,
    (table, key, columns): (&str, &str, &str),
    mut values: BTreeMap<&str, T>,
    read: impl Fn(&Row<'_>) -> rusqlite::Result<T>,
    write: impl Fn(&str, T) -> Result<()>,
) -> Result<()> {
    let mut query = db.prepare_cached(&format!(
        "SELECT {key},{columns} FROM {table} WHERE character_id=?"
    ))?;
    let mut rows = query.query([id])?;
    let mut removed = Vec::new();
    while let Some(row) = rows.next()? {
        let k: String = row.get(0)?;
        if let Some(value) = values.get(k.as_str()) {
            if *value == read(row)? {
                values.remove(k.as_str());
            }
        } else {
            removed.push(k);
        }
    }
    for k in removed {
        db.prepare_cached(&format!(
            "DELETE FROM {table} WHERE character_id=? AND {key}=?"
        ))?
        .execute(params![id, k])?;
    }
    for (k, v) in values {
        write(k, v)?;
    }
    Ok(())
}

fn save_inventory(db: &Connection, id: i64, table: &str, items: &Inventory) -> Result<()> {
    sync_rows(
        db,
        id,
        (table, "item", "quantity,lots"),
        items
            .stacks()
            .map(|(item, n)| Ok((item, (n, serde_json::to_string(&items.saved_lots(item))?))))
            .collect::<Result<_>>()?,
        |r| Ok((r.get(1)?, r.get(2)?)),
        |item, (n, lots)| {
            db.prepare_cached(&format!(
                "INSERT INTO {table}(character_id,item,quantity,lots) VALUES (?,?,?,?)
             ON CONFLICT(character_id,item) DO UPDATE SET quantity=excluded.quantity,lots=excluded.lots"
            ))?
            .execute(params![id, item, n,lots])?;
            Ok(())
        },
    )
}

fn save_equipment(db: &Connection, c: &Character) -> Result<()> {
    let mut gear = BTreeMap::new();
    for (slot, piece) in c.gear.pieces() {
        if let Some(piece) = piece {
            gear.insert(
                slot,
                (piece.item().to_owned(), Some(serde_json::to_string(piece)?)),
            );
        }
    }
    for (slot, item) in c.gear.clothes.garments() {
        gear.insert(slot, (item, None));
    }
    sync_rows(
        db,
        c.id,
        ("equipment", "slot", "item,piece"),
        gear,
        |r| Ok((r.get(1)?, r.get(2)?)),
        |slot, (item, piece)| {
            db.prepare_cached(
                "INSERT INTO equipment(character_id,slot,item,piece) VALUES (?,?,?,?)
             ON CONFLICT(character_id,slot) DO UPDATE SET item=excluded.item,piece=excluded.piece",
            )?
            .execute(params![c.id, slot, item, piece])?;
            Ok(())
        },
    )
}

fn save_skills(db: &Connection, c: &Character) -> Result<()> {
    let mut skills: BTreeMap<_, _> = c
        .tenths
        .iter()
        .map(|(skill, n)| (skill.as_str(), (*n, 0)))
        .collect();
    for (skill, n) in c.practice.counters() {
        if n > 0 {
            skills.entry(skill).or_default().1 = n;
        }
    }
    sync_rows(
        db,
        c.id,
        ("character_skills", "skill", "tenths,practice"),
        skills,
        |r| Ok((r.get(1)?, r.get(2)?)),
        |skill, (rank, practice)| {
            db.prepare_cached(
            "INSERT INTO character_skills(character_id,skill,tenths,practice) VALUES (?,?,?,?)
             ON CONFLICT(character_id,skill) DO UPDATE SET tenths=excluded.tenths,practice=excluded.practice"
        )?.execute(params![c.id,skill,rank,practice])?;
            Ok(())
        },
    )
}

pub(super) fn save(db: &Connection, c: &Character) -> Result<()> {
    let updated = db.prepare_cached(
        "UPDATE characters SET map=?,x=?,z=?,floor=?,str=?,int=?,dex=?,hp=?,stamina=?,coins=? WHERE id=?"
    )?.execute(params![c.map,c.tile.x,c.tile.z,c.tile.floor,c.stats.str,c.stats.int,c.stats.dex,c.hp,c.stamina,c.coins,c.id])?;
    ensure!(updated == 1, "Missing character {}", c.id);
    super::banks::save(db, c)?;
    save_skills(db, c)?;
    save_equipment(db, c)?;
    save_inventory(db, c.id, "inventory", &c.inventory)?;
    if let Some(g) = &c.grave {
        db.prepare_cached(
            "INSERT INTO graves(character_id,x,z,floor,coins) VALUES (?,?,?,?,?)
             ON CONFLICT(character_id) DO UPDATE SET x=excluded.x,z=excluded.z,floor=excluded.floor,coins=excluded.coins
             WHERE x!=excluded.x OR z!=excluded.z OR floor!=excluded.floor OR coins!=excluded.coins",
        )?
        .execute(params![c.id, g.tile.x, g.tile.z, g.tile.floor, g.coins])?;
        save_inventory(db, c.id, "grave_items", &g.items)?;
    } else {
        db.prepare_cached("DELETE FROM graves WHERE character_id=?")?
            .execute([c.id])?;
    }
    Ok(())
}
