use super::{Character, Ground, Job, Plan, Resident, Species, TICK_MS, Tile, Weapon, Work, World};
use serde::Serialize;
use std::collections::BTreeMap;

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Practice {
    mining: u8,
    lumberjacking: u8,
    skinning: u8,
}

impl Practice {
    pub fn counter(&mut self, skill: &str) -> Option<&mut u8> {
        match skill {
            "Mining" => Some(&mut self.mining),
            "Lumberjacking" => Some(&mut self.lumberjacking),
            "Skinning" => Some(&mut self.skinning),
            _ => None,
        }
    }

    pub fn counters(&self) -> [(&'static str, u8); 3] {
        [
            ("Mining", self.mining),
            ("Lumberjacking", self.lumberjacking),
            ("Skinning", self.skinning),
        ]
    }
}

#[derive(Serialize)]
pub(super) struct Corpse {
    pub id: u64,
    pub animal: String,
    pub kind: Species,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    shorn: bool,
    #[serde(flatten)]
    pub tile: Tile,
    dx: i16,
    dz: i16,
    #[serde(skip)]
    killer: i64,
    #[serde(skip)]
    public_at: u64,
    #[serde(skip)]
    pub expires: u64,
}

pub(super) enum Seam {
    Available(u32),
    EmptyUntil(u64),
}

#[derive(Default)]
pub(super) struct Resources {
    pub timber: BTreeMap<Tile, u32>,
    pub ore: BTreeMap<Tile, Seam>,
    next_id: u64,
    pub corpses: Vec<Corpse>,
}

impl Ground {
    pub fn leave_corpse(&mut self, animal: &Resident, kind: Species, killer: i64, now: u64) {
        self.resources.next_id += 1;
        self.resources.corpses.push(Corpse {
            id: self.resources.next_id,
            animal: animal.id.clone(),
            kind,
            shorn: animal.fleece_at > now,
            tile: animal.tile,
            dx: animal.facing.x,
            dz: animal.facing.z,
            killer,
            public_at: now + 30_000 / TICK_MS,
            expires: now + 120_000 / TICK_MS,
        });
        self.changed.push(animal.tile);
    }
}

impl Work {
    pub fn gathering(self) -> bool {
        matches!(
            self,
            Self::Chop | Self::Mine | Self::Skin(_) | Self::Shear(_)
        )
    }
}

impl Character {
    fn gather_roll(
        &mut self,
        work: Work,
        mut draw: impl FnMut(u32) -> u32,
    ) -> Option<(u32, Option<String>)> {
        let skill = match work {
            Work::Chop => "Lumberjacking",
            Work::Mine => "Mining",
            Work::Skin(_) => "Skinning",
            _ => unreachable!(),
        };
        let rank = u32::from(self.skill(skill));
        if draw(2000) >= 1000 + rank {
            return None;
        }
        let count = 1 + u32::from(draw(5000) < 500 + 4 * rank);
        if rank >= 1000 {
            return Some((count, None));
        }
        let streak = self.practice.counter(skill).unwrap();
        if *streak >= 19 || draw(1000) < (1000 - rank).clamp(100, 900) {
            *streak = 0;
            self.advance_skill(skill, 1);
            let score = f32::from(self.skill(skill)) / 10.;
            Some((
                count,
                Some(format!("Your {skill} skill has increased to {score:.1}.")),
            ))
        } else {
            *streak += 1;
            Some((count, None))
        }
    }
}

impl World {
    pub(super) fn shear(&mut self, conn: u64, id: &str) {
        let p = &self.players[&conn];
        let target = self.residents.iter().enumerate().find(|(_, r)| {
            r.id == id
                && r.alive()
                && self.grid.spawns[r.group].kind == Species::Sheep
                && p.sees(&self.grid, r.tile)
        });
        let Some((i, sheep)) = target else {
            return self.line(conn, "error", "No sheep available to shear.");
        };
        self.request_job(conn, sheep.tile, Work::Shear(i), true);
    }

    pub(super) fn skin(&mut self, conn: u64, id: u64) {
        let Some(corpse) = self.ground.resources.corpses.iter().find(|c| c.id == id) else {
            return self.line(conn, "error", "That carcass is gone.");
        };
        if !self.players[&conn].sees(&self.grid, corpse.tile) {
            return self.line(conn, "error", "Choose a target within sight.");
        }
        self.request_job(conn, corpse.tile, Work::Skin(id), true);
    }

    pub(super) fn unavailable(&self, conn: u64, work: Work, target: Tile) -> Option<&'static str> {
        let c = &self.players[&conn].character;
        match work {
            Work::Station if self.station_at(target).is_none() => {
                Some("There is no crafting station there.")
            }
            Work::Shear(_) if c.gear.weapon_kind() != Some(Weapon::Shears) => {
                Some("Equip sheep shears to shear a sheep.")
            }
            Work::Shear(i) if !self.residents[i].alive() => Some("That sheep is dead."),
            Work::Shear(i) if self.residents[i].fleece_at > self.now => {
                Some("That sheep has already been shorn.")
            }
            Work::Shear(i) if self.residents[i].combat.active(self.now) => {
                Some("That sheep is fleeing.")
            }
            Work::Chop if !c.axe() => Some("Equip an axe to chop wood."),
            Work::Chop if !self.grid.trees.contains(&target) => {
                Some("There is no standing tree there.")
            }
            Work::Chop if self.ground.stumps.contains(&target) => {
                Some("That tree has already been felled.")
            }
            Work::Mine if c.gear.weapon_kind() != Some(Weapon::Pickaxe) => {
                Some("Equip a pickaxe to mine a mountain.")
            }
            Work::Mine if matches!(self.ground.resources.ore.get(&target), Some(Seam::EmptyUntil(t)) if *t > self.now) => {
                Some("There is no ore left here.")
            }
            Work::Skin(id) => {
                let Some(body) = self
                    .ground
                    .resources
                    .corpses
                    .iter()
                    .find(|b| b.id == id && b.tile == target && self.now < b.expires)
                else {
                    return Some("That carcass is gone.");
                };
                if body.killer != c.id && self.now < body.public_at {
                    return Some("Only the hunter can skin this animal for now.");
                }
                if !c.axe() && !matches!(c.gear.weapon_kind(), Some(Weapon::Knife | Weapon::Sword))
                {
                    return Some("Equip a blade to skin the animal.");
                }
                None
            }
            _ => None,
        }
    }

    pub(super) fn collect(
        &mut self,
        conn: u64,
        Job { target, work }: Job,
        mut draw: impl FnMut(u32) -> u32,
    ) {
        self.plan(conn, Plan::default());
        let p = self.players.get_mut(&conn).unwrap();
        let c = &mut p.character;
        let skinning = c.skill("Skinning");
        let Some((amount, gain)) = c.gather_roll(work, &mut draw) else {
            let message = match work {
                Work::Mine => "You fail to extract any usable ore.",
                Work::Chop => "You fail to cut any usable wood.",
                Work::Skin(_) => "You fail to skin the animal.",
                _ => unreachable!(),
            };
            return self.line(conn, "system", message);
        };
        let resources = &mut self.ground.resources;
        let message = match work {
            Work::Mine => {
                let left = match resources.ore.get(&target) {
                    Some(Seam::Available(n)) => *n,
                    _ => 8 + draw(9),
                };
                let count = amount.min(left);
                let stock = if count == left {
                    Seam::EmptyUntil(self.now + (600 + u64::from(draw(301))) * 1000 / TICK_MS)
                } else {
                    Seam::Available(left - count)
                };
                resources.ore.insert(target, stock);
                c.inventory.add("ore", count);
                format!("You extract {count} copper ore.")
            }
            Work::Chop => {
                let left = resources.timber.entry(target).or_insert(3);
                let count = amount.min(*left);
                *left -= count;
                c.inventory.add("logs", count);
                let mut message = format!(
                    "You gather {count} log{}.",
                    if count == 1 { "" } else { "s" }
                );
                let felled = *left == 0;
                if felled {
                    resources.timber.remove(&target);
                    self.ground.fell(target, self.now);
                }
                if felled || draw(3) == 0 {
                    c.inventory.add("bark", 1);
                    message.push_str(if felled {
                        " You fell the tree and collect 1 bark."
                    } else {
                        " You collect 1 bark."
                    });
                }
                message
            }
            Work::Skin(id) => {
                let index = resources.corpses.iter().position(|v| v.id == id).unwrap();
                let body = resources.corpses.remove(index);
                let meat = if body.kind == Species::Bear { 4 } else { 2 };
                self.ground.changed.push(target);
                c.inventory.add("meat", meat);
                if body.kind == Species::Sheep {
                    if body.shorn {
                        format!("You recover {meat} raw meat. The sheep was already shorn.")
                    } else {
                        c.inventory.add("wool", 2);
                        format!("You recover 2 wool and {meat} raw meat.")
                    }
                } else {
                    use super::{Lot, Material, items::Species as Hide};
                    let (kind, min) = if body.kind == Species::Bear {
                        (Hide::Bear, 30)
                    } else {
                        (Hide::Deer, 20)
                    };
                    let hide = Material::skin(kind, min + draw(21), skinning);
                    c.inventory.put(Lot::stack("hide", amount, Some(hide)));
                    format!(
                        "You recover {amount} hide{} and {meat} raw meat.",
                        if amount == 1 { "" } else { "s" }
                    )
                }
            }
            _ => unreachable!(),
        };
        p.save = true;
        p.needs_state = true;
        self.line(conn, "system", message);
        if let Some(message) = gain {
            self.line(conn, "gain", message);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::Look;

    fn roll(c: &mut Character, work: Work, values: &[u32]) -> Option<(u32, Option<String>)> {
        let mut rolls = values.iter();
        let outcome = c.gather_roll(work, |limit| {
            let n = *rolls.next().unwrap();
            assert!(n < limit);
            n
        });
        assert!(rolls.next().is_none());
        outcome
    }

    #[test]
    fn gathering_checks_exact_success_yield_and_advancement_boundaries() {
        for (rank, success, double, gain) in [
            (0, 1000, 500, 900),
            (250, 1250, 1500, 750),
            (500, 1500, 2500, 500),
            (750, 1750, 3500, 250),
            (900, 1900, 4100, 100),
            (999, 1999, 4496, 100),
        ] {
            let mut c = Character::new(1, "Ash".into(), Look::default());
            c.tenths.insert("Mining".into(), rank);
            assert!(roll(&mut c, Work::Mine, &[success]).is_none());
            assert_eq!(c.practice.mining, 0);
            assert_eq!(
                roll(&mut c, Work::Mine, &[success - 1, double, gain]),
                Some((1, None))
            );
            assert_eq!(c.skill("Mining"), rank);
            assert!(matches!(
                roll(&mut c, Work::Mine, &[success - 1, double - 1, gain - 1]),
                Some((2, Some(_)))
            ));
            assert_eq!(c.skill("Mining"), rank + 1);
            assert_eq!(c.practice.mining, 0);
        }
        let mut c = Character::new(1, "Ash".into(), Look::default());
        c.tenths.insert("Lumberjacking".into(), 1000);
        assert_eq!(roll(&mut c, Work::Chop, &[1999, 4500]), Some((1, None)));
        assert_eq!(roll(&mut c, Work::Chop, &[1999, 4499]), Some((2, None)));
        assert_eq!(c.skill("Lumberjacking"), 1000);
    }

    #[test]
    fn twentieth_success_trains_only_the_practiced_skill() {
        let mut c = Character::new(1, "Ash".into(), Look::default());
        c.tenths.insert("Skinning".into(), 49);
        for _ in 0..19 {
            assert_eq!(
                roll(&mut c, Work::Skin(1), &[0, 4999, 999]),
                Some((1, None))
            );
        }
        assert!(roll(&mut c, Work::Skin(2), &[1999]).is_none());
        assert_eq!(roll(&mut c, Work::Mine, &[0, 4999, 999]), Some((1, None)));
        assert_eq!(c.practice.skinning, 19);
        assert!(matches!(
            roll(&mut c, Work::Skin(3), &[0, 0]),
            Some((2, Some(_)))
        ));
        assert_eq!(c.skill("Skinning"), 50);
        assert_eq!(c.stats.dex, 11);
        assert_eq!(c.practice.skinning, 0);
        assert_eq!(c.practice.mining, 1);
        assert_eq!(c.practice.lumberjacking, 0);
    }
}
