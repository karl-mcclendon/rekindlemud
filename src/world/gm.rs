use super::{Character, SKILLS, Tile, World};
use serde_json::json;

pub struct Edit {
    pub actor: i64,
    pub target: i64,
    pub action: String,
    pub previous: String,
    pub value: String,
}

impl Character {
    fn set_field(&mut self, field: &str, value: f64) -> Option<(String, String)> {
        if SKILLS.contains_key(field) {
            let tenths = value * 10.;
            if !(0.0..=1000.).contains(&tenths) || tenths.fract() != 0. {
                return None;
            }
            let old = self.skill(field);
            if self.skill_total() - old + tenths as u16 > super::SKILL_CAP {
                return None;
            }
            if tenths == 0. {
                self.tenths.remove(field);
            } else {
                self.tenths.insert(field.into(), tenths as u16);
            }
            return Some((
                format!("{:.1}", f64::from(old) / 10.),
                format!("{value:.1}"),
            ));
        }
        if !(1.0..=100.).contains(&value) || value.fract() != 0. {
            return None;
        }
        let total = self.stats.total();
        let stat = match field {
            "Strength" if value >= f64::from(self.gear.strength()) => &mut self.stats.str,
            "Intelligence" => &mut self.stats.int,
            "Dexterity" => &mut self.stats.dex,
            _ => return None,
        };
        if total - u16::from(*stat) + value as u16 > super::STAT_CAP {
            return None;
        }
        let old = std::mem::replace(stat, value as u8);
        self.hp = self.hp.min(self.max_hp());
        self.stamina = self.stamina.min(self.max_stamina());
        Some((old.to_string(), value.to_string()))
    }
}

impl World {
    pub(super) fn gm_teleport(&mut self, conn: u64, tile: Tile) {
        if !self.players[&conn].character.gm {
            return self.line(conn, "error", "GM character required.");
        }
        if !self.grid.open(tile) || self.taken(conn, tile) {
            return self.line(conn, "error", "That destination is blocked or occupied.");
        }
        self.relocate(conn, tile);
    }

    pub(super) fn gm_targets(&mut self, conn: u64) {
        if !self.players[&conn].character.gm {
            return self.line(conn, "error", "GM character required.");
        }
        let targets: Vec<_> = self
            .players
            .values()
            .map(|p| json!({"id":p.character.id,"name":p.display}))
            .collect();
        self.send(conn, json!({"type":"targets","targets":targets}));
    }

    pub(super) fn gm_add_coins(&mut self, conn: u64, target: i64, amount: u32) {
        self.gm_edit(conn, target, "Coins", |c| {
            if amount == 0 {
                return Err("Enter a positive whole number of coins.");
            }
            let previous = c.coins;
            c.coins = previous
                .checked_add(amount)
                .ok_or("That purse cannot hold that many coins.")?;
            let unit = if amount == 1 { "coin" } else { "coins" };
            Ok((
                "Add coins".into(),
                previous.to_string(),
                c.coins.to_string(),
                format!("added {amount} {unit} to your purse. Balance {}.", c.coins),
            ))
        });
    }

    pub(super) fn gm_set(&mut self, conn: u64, target: i64, field: &str, value: f64) {
        self.gm_edit(conn, target, field, |c| {
            let (previous, value) = c
                .set_field(field, value)
                .ok_or("Choose a valid stat or skill and value.")?;
            let message = format!("changed your {field} from {previous} to {value}.");
            Ok((format!("Set {field}"), previous, value, message))
        });
    }

    fn gm_edit(
        &mut self,
        conn: u64,
        target: i64,
        field: &str,
        apply: impl FnOnce(&mut Character) -> Result<(String, String, String, String), &'static str>,
    ) {
        let gm = &self.players[&conn];
        if !gm.character.gm {
            return self.line(conn, "error", "GM character required.");
        }
        let actor = gm.character.id;
        let name = gm.display.clone();
        let Some((&recipient, player)) = self
            .players
            .iter_mut()
            .find(|(_, p)| p.character.id == target)
        else {
            return self.line(conn, "error", "That character is offline.");
        };
        let (action, previous, value, message) = match apply(&mut player.character) {
            Ok(edit) => edit,
            Err(reason) => return self.line(conn, "error", reason),
        };
        player.save = true;
        player.needs_state = true;
        let player_name = player.display.clone();
        self.line(recipient, "system", format!("{name} {message}"));
        if recipient != conn {
            self.line(
                conn,
                "system",
                format!("{player_name} · {field} changed from {previous} to {value}."),
            );
        }
        self.edits.push(Edit {
            actor,
            target,
            action,
            previous,
            value,
        });
    }
}
