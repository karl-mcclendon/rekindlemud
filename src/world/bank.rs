use super::{Character, Grid, Lot, Plan, Player, Tile, World};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::sync::Arc;

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Bank {
    pub revision: u64,
    pub coins: u32,
    pub slots: [Option<Lot>; 25],
}

#[derive(Debug, Deserialize)]
#[cfg_attr(test, derive(Serialize))]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
pub enum Transfer {
    Deposit {
        item: String,
        count: u32,
        to: Option<usize>,
    },
    Withdraw {
        from: usize,
        count: u32,
    },
    Move {
        from: usize,
        to: usize,
        count: u32,
    },
    Coins {
        deposit: bool,
        count: u32,
    },
}

type Result<T> = std::result::Result<T, &'static str>;
const INVALID: &str = "That slot is unavailable.";
const QUANTITY: &str = "Choose an available quantity.";
const FULL: &str = "That stack is full.";

impl Bank {
    fn slot(&self, index: usize) -> Result<&Lot> {
        self.slots
            .get(index)
            .and_then(Option::as_ref)
            .ok_or(INVALID)
    }

    fn take(&mut self, index: usize, count: u32) -> Result<Lot> {
        let source = self.slots.get_mut(index).ok_or(INVALID)?;
        let lot = source.as_mut().ok_or(INVALID)?;
        if count == lot.count {
            return Ok(source.take().unwrap());
        }
        lot.split(count).ok_or(QUANTITY)
    }

    fn place(&mut self, index: usize, lot: Lot) {
        if let Some(target) = &mut self.slots[index] {
            target.merge(lot);
        } else {
            self.slots[index] = Some(lot);
        }
    }

    fn fits(&self, index: usize, key: &str, count: u32) -> Result<bool> {
        if let Some(target) = self.slots.get(index).ok_or(INVALID)? {
            if target.condition.is_some() || target.key != key {
                return Ok(false);
            }
            target.count.checked_add(count).ok_or(FULL)?;
        }
        Ok(true)
    }

    fn rearrange(&mut self, from: usize, to: usize, count: u32) -> Result<()> {
        let source = self.slot(from)?;
        if from == to || count == 0 || count > source.count {
            return Err(INVALID);
        }
        if self.fits(to, &source.key, count)? {
            let lot = self.take(from, count)?;
            self.place(to, lot);
        } else if source.count == count {
            self.slots.swap(from, to);
        } else {
            return Err("Choose an empty slot or a matching stack.");
        }
        Ok(())
    }
}

impl Character {
    pub(crate) fn transfer(&mut self, transfer: Transfer) -> Result<()> {
        let bank = Arc::make_mut(&mut self.bank);
        match transfer {
            Transfer::Deposit { item, count, to } => {
                let index = match to {
                    Some(index) => index,
                    None => bank
                        .slots
                        .iter()
                        .position(|s| {
                            s.as_ref().is_some_and(|l| {
                                l.key == item
                                    && l.condition.is_none()
                                    && l.count.checked_add(count).is_some()
                            })
                        })
                        .or_else(|| bank.slots.iter().position(Option::is_none))
                        .ok_or("Your deposit box is full.")?,
                };
                if !bank.fits(index, &item, count)? {
                    return Err("Choose an empty slot or a matching stack.");
                }
                let lot = self.inventory.take(&item, count).ok_or(QUANTITY)?;
                bank.place(index, lot);
            }
            Transfer::Withdraw { from, count } => {
                let item = bank.slot(from)?.item();
                self.inventory.count(item).checked_add(count).ok_or(FULL)?;
                self.inventory.put(bank.take(from, count)?);
            }
            Transfer::Move { from, to, count } => bank.rearrange(from, to, count)?,
            Transfer::Coins { deposit, count } => {
                let (from, to) = if deposit {
                    (&mut self.coins, &mut bank.coins)
                } else {
                    (&mut bank.coins, &mut self.coins)
                };
                if count == 0 || count > *from {
                    return Err(QUANTITY);
                }
                *to = to.checked_add(count).ok_or("That balance is full.")?;
                *from -= count;
            }
        }
        bank.revision += 1;
        Ok(())
    }
}

impl Player {
    fn sees_teller(&self, grid: &Grid, at: Tile) -> bool {
        self.sees(grid, at)
            && grid
                .visible_room(self.position())
                .is_some_and(|room| room.interior(at))
    }
}

impl World {
    pub(super) fn check_bank_access(&mut self) {
        for (&conn, p) in &mut self.players {
            if p.banking
                .is_some_and(|at| p.combat.active(self.now) || !p.sees_teller(&self.grid, at))
            {
                p.banking = None;
                self.out.push(super::Output::Send(
                    conn,
                    json!({"type":"bank","box":null}).to_string(),
                ));
            }
        }
    }

    pub(super) fn open_bank(&mut self, conn: u64, at: Tile) {
        let p = &self.players[&conn];
        if p.combat.active(self.now) {
            return self.line(conn, "error", "You cannot bank during combat.");
        }
        if !p.sees_teller(&self.grid, at) {
            return self.line(conn, "error", "The teller is out of sight.");
        }
        self.plan(conn, Plan::default());
        self.players.get_mut(&conn).unwrap().banking = Some(at);
        self.bank_view(conn, None);
    }

    fn bank_view(&mut self, conn: u64, error: Option<&str>) {
        let p = &self.players[&conn];
        self.send(
            conn,
            json!({"type":"bank","box":p.banking.map(|_| p.character.bank.as_ref()),"error":error}),
        );
    }

    pub(super) fn bank_transfer(&mut self, conn: u64, revision: u64, action: Transfer) {
        let p = self.players.get_mut(&conn).unwrap();
        if p.combat.active(self.now) || !p.banking.is_some_and(|at| p.sees_teller(&self.grid, at)) {
            p.banking = None;
            return self.bank_view(conn, None);
        }
        if p.character.bank.revision != revision {
            return self.bank_view(conn, Some("Your box changed. Select the item again."));
        }
        if let Err(error) = p.character.transfer(action) {
            return self.bank_view(conn, Some(error));
        }
        p.save = true;
        p.needs_state = true;
        self.bank_view(conn, None);
    }
}
