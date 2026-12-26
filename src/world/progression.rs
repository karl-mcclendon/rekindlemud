use super::{Character, Species, Stats, World};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::LazyLock};

pub(super) const GATHERING_LIMIT: u16 = 20;
pub const SKILL_CAP: u16 = 5000;
pub const STAT_CAP: u16 = 225;
const STATS: [&str; 3] = ["Strength", "Dexterity", "Intelligence"];

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Raise,
    Lower,
    Lock,
}

pub type Training = BTreeMap<String, Mode>;

type Skills = BTreeMap<&'static str, [&'static str; 2]>;

pub static SKILLS: LazyLock<Skills> = LazyLock::new(|| {
    let groups: BTreeMap<&str, Skills> =
        serde_json::from_str(include_str!("../../data/skills.json"))
            .expect("invalid skill catalog");
    groups.into_values().flatten().collect()
});

impl Species {
    pub(super) fn training_limit(self) -> u16 {
        match self {
            Self::Villager => 0,
            Self::Sheep => 25,
            Self::Deer => 45,
            Self::Wolf => 55,
            Self::Boar => 65,
            Self::Bear => 80,
        }
    }
}

impl Stats {
    pub(super) fn total(self) -> u16 {
        u16::from(self.str) + u16::from(self.dex) + u16::from(self.int)
    }

    fn value(&mut self, field: &str) -> &mut u8 {
        match field {
            "Strength" => &mut self.str,
            "Dexterity" => &mut self.dex,
            "Intelligence" => &mut self.int,
            _ => unreachable!(),
        }
    }
}

fn valid_field(field: &str) -> bool {
    STATS.contains(&field) || SKILLS.contains_key(field)
}

impl World {
    pub(super) fn set_training(&mut self, conn: u64, field: String, mode: Mode) {
        if !valid_field(&field) {
            return self.line(conn, "error", "Unknown skill or stat.");
        }
        let p = self.players.get_mut(&conn).unwrap();
        if p.character.mode(&field) == mode {
            return;
        }
        if mode == Mode::Raise {
            p.character.training.remove(&field);
        } else {
            p.character.training.insert(field, mode);
        }
        p.needs_state = true;
        p.save = true;
    }
}

impl Character {
    pub fn valid_training(&self) -> bool {
        self.stats.total() <= STAT_CAP
            && self.skill_total() <= SKILL_CAP
            && self.training.keys().all(|k| valid_field(k))
    }

    pub(super) fn skill_total(&self) -> u16 {
        self.tenths.values().sum()
    }

    fn mode(&self, field: &str) -> Mode {
        self.training.get(field).copied().unwrap_or_default()
    }

    pub(super) fn advance_skill(&mut self, skill: &str) -> bool {
        if self.skill(skill) >= 1000 {
            return false;
        }
        if self.skill_total() == SKILL_CAP {
            let Some(&lower) = SKILLS
                .keys()
                .find(|&&s| self.mode(s) == Mode::Lower && self.skill(s) > 0)
            else {
                return false;
            };
            let rank = self.tenths.get_mut(lower).unwrap();
            *rank -= 1;
            if *rank == 0 {
                self.tenths.remove(lower);
            }
        }
        *self.tenths.entry(skill.into()).or_default() += 1;
        true
    }

    fn advance_stat(&mut self, skill: &str, draw: &mut impl FnMut(u32) -> u32) {
        let [primary, secondary] = SKILLS[skill];
        let field = match (self.mode(primary), self.mode(secondary)) {
            (Mode::Raise, Mode::Raise) if draw(4) == 3 => secondary,
            (Mode::Raise, _) => primary,
            (_, Mode::Raise) => secondary,
            _ => return,
        };
        if *self.stats.value(field) >= 100 {
            return;
        }
        if self.stats.total() == STAT_CAP {
            let Some(lower) = STATS.into_iter().find(|s| {
                self.mode(s) == Mode::Lower
                    && *self.stats.value(s)
                        > if *s == "Strength" {
                            self.gear.strength().max(1)
                        } else {
                            1
                        }
            }) else {
                return;
            };
            *self.stats.value(lower) -= 1;
            self.hp = self.hp.min(self.max_hp());
            self.stamina = self.stamina.min(self.max_stamina());
        }
        *self.stats.value(field) += 1;
    }

    pub(super) fn train(
        &mut self,
        skill: &str,
        ceiling: u16,
        success: bool,
        mut draw: impl FnMut(u32) -> u32,
    ) -> bool {
        let rolls = if cfg!(debug_assertions) {
            self.qa_gains
        } else {
            1
        };
        let mut gained = false;
        for _ in 0..rolls {
            gained |= self.train_once(skill, ceiling, success, &mut draw);
        }
        gained
    }

    fn train_once(
        &mut self,
        skill: &str,
        ceiling: u16,
        success: bool,
        draw: &mut impl FnMut(u32) -> u32,
    ) -> bool {
        let rank = self.skill(skill);
        if self.mode(skill) != Mode::Raise
            || (ceiling < 100 && rank >= ceiling * 10)
            || (!success && rank >= 200)
        {
            return false;
        }
        let chance = 7500 - 7 * u32::from(rank);
        if draw(if success { 10000 } else { 20000 }) >= chance {
            return false;
        }
        let gained = self.advance_skill(skill);
        if draw(20) == 0 {
            self.advance_stat(skill, draw);
        }
        gained
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::Look;

    fn novice() -> Character {
        Character::new(1, "Ash".into(), Look::default())
    }

    #[test]
    fn qa_gains_repeat_normal_skill_and_stat_rolls_only_in_debug_builds() {
        let mut c = novice();
        c.qa_gains = 10;
        let rolls = if cfg!(debug_assertions) { 10 } else { 1 };
        assert!(c.train("Mining", 60, true, |_| 0));
        assert_eq!(c.skill("Mining"), rolls);
        assert_eq!(c.stats.total(), 30 + rolls);
        let mut normal = novice();
        assert!(normal.train("Mining", 60, true, |_| 0));
        assert_eq!(normal.skill("Mining"), 1);
        assert_eq!(normal.stats.total(), 31);
    }

    #[test]
    fn qa_gains_recheck_eligibility_after_each_roll() {
        let mut c = novice();
        c.qa_gains = 10;
        for (rank, ceiling, success) in [(199, 60, false), (449, 45, true)] {
            c.tenths.insert("Mining".into(), rank);
            let mut rolls = [0, 0, 0].into_iter();
            assert!(c.train("Mining", ceiling, success, |_| rolls.next().unwrap()));
            assert_eq!(c.skill("Mining"), rank + 1);
        }
        assert_eq!(c.stats.total(), 32);
        c.training.insert("Mining".into(), Mode::Lock);
        assert!(!c.train("Mining", 100, true, |_| panic!()));
    }

    #[test]
    fn failures_have_half_odds_until_twenty_and_keep_the_full_stat_roll() {
        let mut c = novice();
        c.tenths.insert("Mining".into(), 199);
        let mut rolls = [6106, 0, 3].into_iter();
        assert!(!c.train("Mining", 60, false, |_| 6107));
        assert!(c.train("Mining", 60, false, |_| rolls.next().unwrap()));
        assert_eq!((c.skill("Mining"), c.stats.dex), (200, 11));
        assert!(!c.train("Mining", 60, false, |_| panic!()));
        assert!(!c.train("Mining", 20, true, |_| panic!()));
        for cap in [21, 60, 100] {
            let mut other = c.clone();
            assert!(!other.train("Mining", cap, true, |_| 6100));
            assert!(other.train("Mining", cap, true, |n| if n == 10000 { 6099 } else { 1 }));
        }
    }

    #[test]
    fn every_skill_uses_the_same_curve_without_guaranteed_gains() {
        for &skill in SKILLS.keys() {
            let mut c = novice();
            for _ in 0..100 {
                assert!(!c.train(skill, 80, true, |n| n - 1));
            }
            assert!(c.train(skill, 80, true, |_| 0));
            assert_eq!(c.skill(skill), 1);
            assert_eq!(*c.stats.value(SKILLS[skill][0]), 11);
            assert_eq!(c.stats.total(), 31);
            let [primary, secondary] = SKILLS[skill];
            assert_ne!(primary, secondary);
            assert!(c.train(skill, 80, true, |n| if n == 4 { 3 } else { 0 }));
            assert_eq!(*c.stats.value(secondary), 11);
            for mode in [Mode::Lower, Mode::Lock] {
                c.training.insert(skill.into(), mode);
                assert!(!c.train(skill, 80, true, |_| panic!()));
            }
        }
    }

    #[test]
    fn a_capped_skill_still_trains_stats_without_redirecting_capped_rolls() {
        let mut c = novice();
        c.tenths.insert("Mining".into(), 1000);
        assert!(!c.train("Mining", 80, true, |_| panic!()));
        assert!(!c.train("Mining", 100, true, |_| 0));
        assert_eq!(c.stats.str, 11);
        c.stats.str = 100;
        assert!(!c.train("Mining", 100, true, |_| 0));
        assert_eq!(c.stats.dex, 10);
        c.training.insert("Strength".into(), Mode::Lock);
        assert!(!c.train("Mining", 100, true, |_| 0));
        assert_eq!(c.stats.dex, 11);
        c.training.insert("Dexterity".into(), Mode::Lower);
        assert!(!c.train("Mining", 100, true, |_| 0));
        assert_eq!((c.stats.str, c.stats.dex), (100, 11));
    }

    #[test]
    fn capped_pools_trade_only_lowered_points_and_preserve_worn_armor() {
        use crate::world::{Lot, Material, items};
        let mut c = novice();
        for &skill in &["Blacksmithing", "Cooking", "Melee", "Tactics"] {
            c.tenths.insert(skill.into(), 1000);
        }
        c.tenths.insert("Tailoring".into(), 1000);
        assert!(!c.train("Mining", 60, true, |_| 0));
        assert_eq!((c.skill_total(), c.stats.str), (5000, 11));
        c.training.insert("Tailoring".into(), Mode::Lower);
        assert!(c.train("Mining", 60, true, |_| 0));
        assert_eq!(
            (c.skill_total(), c.skill("Mining"), c.skill("Tailoring")),
            (5000, 1, 999)
        );
        c.stats = Stats {
            str: 31,
            dex: 95,
            int: 99,
        };
        c.hp = c.max_hp();
        assert!(!c.train("Cooking", 100, true, |_| 0));
        assert_eq!(c.stats.int, 99);
        c.training.insert("Strength".into(), Mode::Lower);
        assert!(!c.train("Cooking", 100, true, |_| 0));
        assert_eq!((c.stats.str, c.stats.int, c.hp), (30, 100, 180));
        for part in [
            "helm",
            "gorget",
            "spaulders",
            "cuirass",
            "bracers",
            "gloves",
            "cuisses",
            "greaves",
            "boots",
        ] {
            let lot = Lot::piece(
                &format!("hardened_{part}"),
                Some(Material::skin(items::Species::Deer).tan(true)),
            );
            c.gear
                .armor
                .iter_mut()
                .find(|p| p.is_none())
                .unwrap()
                .replace(lot);
        }
        assert_eq!(c.gear.strength(), 30);
        c.train("Mining", 60, true, |_| 0);
        assert_eq!((c.stats.str, c.stats.dex), (30, 95));
    }
}
