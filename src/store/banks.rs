use crate::world::{Bank, Character, Inventory, items};
use anyhow::{Context, Result, ensure};
use rusqlite::{Connection, OptionalExtension, params};
use std::collections::HashSet;

pub(super) fn load(db: &Connection, owner: i64) -> Result<Bank> {
    let mut bank = Bank::default();
    let Some((revision, coins)) = db
        .prepare_cached("SELECT revision,coins FROM banks WHERE owner=?")?
        .query_row([owner], |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?
    else {
        return Ok(bank);
    };
    bank.revision = revision;
    bank.coins = coins;
    let mut query =
        db.prepare_cached("SELECT slot,item,quantity,lots FROM bank_slots WHERE owner=?")?;
    let mut rows = query.query([owner])?;
    let mut pieces = HashSet::new();
    while let Some(row) = rows.next()? {
        let index: usize = row.get(0)?;
        let item: String = row.get(1)?;
        let count = row.get(2)?;
        let mut bag = Inventory::default();
        ensure!(
            bag.restore_saved(
                &item,
                count,
                serde_json::from_str(&row.get::<_, String>(3)?)?
            ),
            "Invalid bank stack in slot {index}"
        );
        let lot = bag.take(&item, count).context("Mixed bank slot")?;
        ensure!(
            lot.condition.is_none() || pieces.insert(lot.key.clone()),
            "Duplicate equipment in bank"
        );
        *bank.slots.get_mut(index).context("Invalid bank slot")? = Some(lot);
    }
    Ok(bank)
}

pub(super) fn save(db: &Connection, character: &Character) -> Result<()> {
    let bank = &character.bank;
    if bank.revision == 0 {
        return Ok(());
    }
    let owner = db
        .prepare_cached(
            "INSERT INTO banks(owner,revision,coins) SELECT owner,?,? FROM characters WHERE id=?
         ON CONFLICT(owner) DO UPDATE SET revision=excluded.revision,coins=excluded.coins
         WHERE excluded.revision>banks.revision RETURNING owner",
        )?
        .query_row(params![bank.revision, bank.coins, character.id], |r| {
            r.get::<_, i64>(0)
        })
        .optional()?;
    let Some(owner) = owner else { return Ok(()) };
    db.prepare_cached("DELETE FROM bank_slots WHERE owner=?")?
        .execute([owner])?;
    let mut insert = db.prepare_cached(
        "INSERT INTO bank_slots(owner,slot,item,quantity,lots) VALUES(?,?,?,?,?)",
    )?;
    for (slot, entry) in bank.slots.iter().enumerate() {
        let Some(lot) = entry else { continue };
        let lots = if items::graded(lot.item()) {
            serde_json::to_string(&lot.saved_batches().collect::<Vec<_>>())?
        } else if lot.condition.is_some() {
            serde_json::to_string(std::slice::from_ref(lot))?
        } else {
            "[]".to_owned()
        };
        insert.execute(params![owner, slot, lot.item(), lot.count, lots])?;
    }
    Ok(())
}
