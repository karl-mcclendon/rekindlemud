use super::{
    Character, Clothes, Gear, Weapon,
    crafting::{armor, craftsmanship, name, protection},
};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize, Serializer};
use std::collections::VecDeque;

pub fn base(key: &str) -> &str {
    key.split_once('#').map_or(key, |(item, _)| item)
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Species {
    Deer,
    Bear,
}

const SCALE: u32 = 2500 * 2500;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Material {
    pub species: Species,
    pub original: u32,
    pub units: u32,
    pub quality_thirds: u16,
    pub hardened: bool,
}

impl Material {
    pub fn skin(species: Species, original: u32, skill: u16) -> Self {
        Self {
            species,
            original,
            quality_thirds: craftsmanship(300, "Skinning", skill),
            units: original * (1500 + u32::from(skill)) * 2500,
            hardened: false,
        }
    }

    pub fn tan(self, skill: u16, hardened: bool) -> Self {
        let units =
            self.units / 2500 * (2000 + u32::from(skill)) + if hardened { 10 * SCALE } else { 0 };
        Self {
            units,
            quality_thirds: craftsmanship(self.quality_thirds, "Tanning", skill),
            hardened,
            ..self
        }
    }

    fn species_name(self) -> &'static str {
        match self.species {
            Species::Deer => "deer",
            Species::Bear => "bear",
        }
    }

    fn grade(self) -> &'static str {
        super::crafting::quality(u32::from(self.quality_thirds / 3))
    }

    pub(super) fn label(self, item: &str) -> String {
        let kind = if base(item) == "hide" {
            "hide".to_owned()
        } else {
            name(item).to_lowercase()
        };
        format!("{} {} {kind}", self.grade(), self.species_name())
    }

    pub fn key(self, item: &str) -> String {
        let grade = self.grade();
        format!(
            "{item}#{}-{grade}-{}",
            self.species_name(),
            u8::from(self.hardened)
        )
    }

    fn storage_key(self, item: &str) -> String {
        format!(
            "{item}#{}-{}-{}-{}-{}",
            self.species_name(),
            self.original,
            self.units,
            u8::from(self.hardened),
            self.quality_thirds
        )
    }

    fn valid(self, item: &str) -> bool {
        let max = if item == "hide" {
            400
        } else if armor(item).is_some() {
            600
        } else {
            500
        };
        if !(3..=max).contains(&self.quality_thirds) {
            return false;
        }
        let min = match self.species {
            Species::Deer => 20,
            Species::Bear => 30,
        };
        if !(min..=min + 20).contains(&self.original) {
            return false;
        }
        let piece = armor(item);
        if self.hardened != piece.map_or(item == "hardened_leather", |info| info.hardened) {
            return false;
        }
        let low = Self::skin(self.species, self.original, 0);
        let upper = (self.original + u32::from(piece.is_some())).min(min + 20);
        let high = Self::skin(self.species, upper, 1000);
        if item == "hide" {
            !self.hardened
                && self.units.is_multiple_of(self.original * 2500)
                && (low.units..=high.units).contains(&self.units)
        } else {
            (low.tan(0, self.hardened).units..=high.tan(1000, self.hardened).units)
                .contains(&self.units)
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
pub struct Condition {
    pub current: u32,
    pub max: u32,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Lot {
    pub key: String,
    pub count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub condition: Option<Condition>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub material: Option<Material>,
    #[serde(
        skip_deserializing,
        skip_serializing_if = "VecDeque::is_empty",
        serialize_with = "preview",
        rename = "preview"
    )]
    batches: VecDeque<(Material, u32)>,
}

pub const MAX_LEATHERS: usize = 3;

fn preview<S: Serializer>(
    batches: &VecDeque<(Material, u32)>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(
        batches
            .iter()
            .flat_map(|(m, n)| std::iter::repeat_n((m.units, m.quality_thirds), *n as usize))
            .take(MAX_LEATHERS),
    )
}

pub fn graded(item: &str) -> bool {
    matches!(item, "hide" | "leather" | "hardened_leather")
}

pub fn slot(item: &str) -> Option<&'static str> {
    match item {
        "shield" => Some("shield"),
        "axes" => Some("weapon"),
        _ => armor(item)
            .map(|info| info.slot.as_str())
            .or_else(|| Weapon::from_item(item).map(|_| "weapon")),
    }
}

impl Lot {
    pub fn item(&self) -> &str {
        base(&self.key)
    }

    pub fn stack(item: &str, count: u32, material: Option<Material>) -> Self {
        Self {
            key: material.map_or_else(|| item.to_owned(), |m| m.key(item)),
            count,
            condition: None,
            material,
            batches: material.into_iter().map(|m| (m, count)).collect(),
        }
    }

    pub(super) fn first_units(&self, count: u32) -> impl Iterator<Item = Material> + '_ {
        self.batches
            .iter()
            .flat_map(|(m, n)| std::iter::repeat_n(*m, *n as usize))
            .take(count as usize)
    }

    pub(super) fn merge(&mut self, other: Self) {
        debug_assert_eq!(self.key, other.key);
        for (material, count) in other.batches {
            if let Some((_, n)) = self.batches.iter_mut().find(|(m, _)| *m == material) {
                *n += count;
            } else {
                self.batches.push_back((material, count));
            }
        }
        self.count += other.count;
    }

    pub(super) fn split(&mut self, count: u32) -> Option<Self> {
        if count >= self.count || count == 0 {
            return None;
        }
        if self.material.is_none() {
            self.count -= count;
            return Some(Self::stack(self.item(), count, None));
        }
        let mut taken = Self::stack(self.item(), 0, None);
        taken.key.clone_from(&self.key);
        taken.material = self.material;
        while taken.count < count {
            let (material, available) = self.batches.front_mut().unwrap();
            let n = (*available).min(count - taken.count);
            taken.batches.push_back((*material, n));
            *available -= n;
            if *available == 0 {
                self.batches.pop_front();
            }
            taken.count += n;
        }
        self.count -= count;
        self.material = Some(self.batches[0].0);
        Some(taken)
    }

    pub(crate) fn saved_batches(&self) -> impl Iterator<Item = Self> + '_ {
        self.batches.iter().map(|&(m, count)| Self {
            key: m.storage_key(self.item()),
            count,
            condition: None,
            material: Some(m),
            batches: VecDeque::new(),
        })
    }

    fn limit(item: &str, material: Option<Material>) -> Option<u32> {
        match item {
            _ if armor(item).is_some() => Some(material?.units / SCALE),
            "spear" | "shield" => Some(20),
            "axes" | "sword" | "pickaxe" | "knife" | "shears" => Some(40),
            _ => None,
        }
    }

    pub fn piece(item: &str, material: Option<Material>) -> Self {
        let max = Self::limit(item, material).expect("invalid equipment");
        Self {
            key: format!("{item}#{:016x}{:016x}", OsRng.next_u64(), OsRng.next_u64()),
            count: 1,
            condition: Some(Condition { current: max, max }),
            material,
            batches: VecDeque::new(),
        }
    }

    pub fn valid(&self, item: &str) -> bool {
        if self.item() != item
            || self.count == 0
            || self.material.is_some() != (graded(item) || armor(item).is_some())
            || self.material.is_some_and(|m| !m.valid(item))
        {
            return false;
        }
        match (self.condition, Self::limit(item, self.material)) {
            (Some(c), Some(limit)) => {
                self.count == 1
                    && c.current <= c.max
                    && (1..=limit).contains(&c.max)
                    && self.key.split_once('#').is_some_and(|(_, id)| {
                        id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
                    })
            }
            (None, None) => self
                .material
                .is_some_and(|m| m.storage_key(item) == self.key),
            _ => false,
        }
    }

    pub fn protection(&self) -> u16 {
        protection(self.material.expect("armor material"))
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct Equipment {
    pub weapon: Option<Lot>,
    #[serde(serialize_with = "serialize_armor")]
    pub armor: [Option<Lot>; 9],
    pub shield: Option<Lot>,
    #[serde(skip)]
    pub clothes: Clothes,
}

pub const REGIONS: [(&str, u32); 9] = [
    ("torso", 40),
    ("head", 8),
    ("neck", 3),
    ("shoulders", 10),
    ("forearms", 10),
    ("hands", 4),
    ("thighs", 15),
    ("shins", 7),
    ("feet", 3),
];

pub fn region(slot: &str) -> usize {
    REGIONS
        .iter()
        .position(|(s, _)| *s == slot)
        .expect("unknown armor slot")
}

pub(super) fn hit_region(mut roll: u32) -> usize {
    for (i, (_, weight)) in REGIONS.iter().enumerate() {
        if roll < *weight {
            return i;
        }
        roll -= weight;
    }
    unreachable!()
}

pub(super) fn serialize_armor<S: Serializer, T: Serialize>(
    pieces: &[Option<T>; 9],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(
        REGIONS
            .iter()
            .zip(pieces)
            .filter_map(|((slot, _), piece)| piece.as_ref().map(|p| (*slot, p))),
    )
}

impl Equipment {
    pub fn strength(&self) -> u8 {
        self.armor
            .iter()
            .flatten()
            .map(|p| armor(p.item()).unwrap().strength)
            .sum()
    }

    pub(super) fn defend(
        &mut self,
        index: usize,
        damage: u16,
        draw: &mut impl FnMut(u32) -> u32,
    ) -> [Option<String>; 2] {
        if damage == 0 {
            return [None, None];
        }
        [
            wear(&mut self.shield, draw),
            wear(&mut self.armor[index], draw),
        ]
    }

    pub fn weapon_kind(&self) -> Option<Weapon> {
        Weapon::from_item(self.weapon.as_ref()?.item())
    }

    pub fn appearance(&self) -> Gear {
        Gear {
            weapon: self.weapon_kind(),
            armor: self
                .armor
                .each_ref()
                .map(|lot| lot.as_ref().map(|p| super::crafting::item_id(p.item()))),
            shield: self.shield.is_some(),
            clothes: self.clothes,
        }
    }

    pub fn slot_mut(&mut self, slot: &str) -> &mut Option<Lot> {
        match slot {
            "weapon" => &mut self.weapon,
            "shield" => &mut self.shield,
            _ => &mut self.armor[region(slot)],
        }
    }

    pub fn pieces(&self) -> impl Iterator<Item = (&'static str, &Option<Lot>)> {
        [("weapon", &self.weapon), ("shield", &self.shield)]
            .into_iter()
            .chain(REGIONS.iter().map(|(slot, _)| *slot).zip(&self.armor))
    }
}

impl Character {
    pub fn axe(&self) -> bool {
        self.gear
            .weapon
            .as_ref()
            .is_some_and(|w| w.item() == "axes")
    }
}

pub(super) fn wear(slot: &mut Option<Lot>, draw: &mut impl FnMut(u32) -> u32) -> Option<String> {
    let piece = slot.as_mut()?;
    if draw(100) >= 15 {
        return None;
    }
    let label = name(piece.item());
    let c = piece.condition.as_mut()?;
    if c.current > 0 {
        c.current -= 1;
        if c.current > 0 && c.current != c.max / 10 {
            return None;
        }
    } else {
        c.max -= 1;
        if c.max == 0 {
            *slot = None;
            return Some(format!("Your {label} broke."));
        }
        if c.max > 1 {
            return None;
        }
    }
    let warning = match (c.current, c.max) {
        (0, 1) => "will break on the next durability loss",
        (0, _) => "has no durability left. Further wear reduces its maximum",
        _ => "is wearing out",
    };
    Some(format!("Your {label} {warning} ({}/{}).", c.current, c.max))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quality_follows_skill_independently_of_species_treatment_and_wear() {
        for (species, roll) in [(Species::Deer, 20), (Species::Bear, 50)] {
            for (skill, score, grade) in [
                (0, 24, "Poor"),
                (500, 60, "Good"),
                (900, 100, "Flawless"),
                (1000, 200, "Transcendent"),
            ] {
                let hide = Material::skin(species, roll, skill);
                let plain = hide.tan(skill, false);
                let hard = hide.tan(skill, true);
                assert_eq!(plain.quality_thirds, hard.quality_thirds);
                assert_eq!(hard.units, plain.units + 10 * SCALE);
                for (item, m, base) in [("leather_helm", plain, 8), ("hardened_helm", hard, 13)] {
                    let finished = Material {
                        quality_thirds: craftsmanship(m.quality_thirds, "Leatherworking", skill),
                        ..m
                    };
                    assert_eq!(finished.quality_thirds, score * 3);
                    assert_eq!(finished.grade(), grade);
                    let mut piece = Lot::piece(item, Some(finished));
                    piece.condition = Some(Condition { current: 0, max: 1 });
                    assert!(piece.valid(item));
                    assert_eq!(piece.protection(), base * score / 100);
                }
            }
        }
    }

    #[test]
    fn each_master_adds_one_third_without_losing_the_last_point() {
        for skills in [
            [1000, 900, 900],
            [900, 1000, 900],
            [900, 900, 1000],
            [1000, 1000, 900],
            [1000, 1000, 1000],
        ] {
            let leather = Material::skin(Species::Deer, 20, skills[0]).tan(skills[1], false);
            let score = craftsmanship(leather.quality_thirds, "Leatherworking", skills[2]);
            assert_eq!(score, 300 + skills.iter().map(|s| s - 900).sum::<u16>());
        }
    }

    #[test]
    fn starting_condition_and_tanning_keep_fractional_durability() {
        for (item, max) in [
            ("knife", 40),
            ("axes", 40),
            ("pickaxe", 40),
            ("shears", 40),
            ("sword", 40),
            ("spear", 20),
            ("shield", 20),
        ] {
            let piece = Lot::piece(item, None);
            assert_eq!(piece.condition, Some(Condition { current: max, max }));
            assert!(piece.valid(item));
        }
        for (rank, hide, vest) in [(0, 21, 16), (500, 28, 28), (1000, 35, 42)] {
            let m = Material::skin(Species::Deer, 35, rank);
            assert_eq!(m.units, hide * SCALE);
            assert_eq!(m.tan(rank, false).units / SCALE, vest);
        }
        let hide = Material::skin(Species::Deer, 21, 0);
        assert_eq!(hide.tan(1000, false).units / SCALE, 15);
        for (species, original) in [
            (Species::Deer, 20),
            (Species::Deer, 40),
            (Species::Bear, 30),
            (Species::Bear, 50),
        ] {
            let m = Material::skin(species, original, 1000).tan(1000, true);
            assert!(Lot::piece("hardened_cuirass", Some(m)).valid("hardened_cuirass"));
            assert_eq!(m.units / SCALE, original * 12 / 10 + 10);
        }
    }

    #[test]
    fn every_warning_fires_once_and_zero_current_keeps_the_piece() {
        let mut slot = Some(Lot::piece(
            "leather_cuirass",
            Some(Material::skin(Species::Deer, 35, 1000)),
        ));
        let messages: Vec<_> = (1..=70)
            .filter_map(|n| wear(&mut slot, &mut |_| 14).map(|line| (n, line)))
            .collect();
        assert_eq!(
            messages.iter().map(|(n, _)| *n).collect::<Vec<_>>(),
            [32, 35, 69, 70]
        );
        for ((_, line), expected) in messages.iter().zip(["3/35", "0/35", "0/1", "broke"]) {
            assert!(
                line.contains(expected) && line.contains("Leather cuirass"),
                "{line}"
            );
        }
        assert!(slot.is_none());
    }

    #[test]
    fn independent_armor_and_shield_rolls_only_on_damaging_hits() {
        let mut gear = Equipment::default();
        gear.defend(0, 10, &mut |_| panic!());
        gear.shield = Some(Lot::piece("shield", None));
        gear.armor[0] = Some(Lot::piece(
            "leather_cuirass",
            Some(Material::skin(Species::Deer, 35, 1000)),
        ));
        gear.defend(0, 0, &mut |_| panic!());
        for (rolls, expected) in [
            ([14, 15], [19, 35]),
            ([15, 0], [19, 34]),
            ([0, 14], [18, 33]),
            ([99, 15], [18, 33]),
        ] {
            let mut rolls = rolls.into_iter();
            gear.defend(0, 1, &mut |n| {
                assert_eq!(n, 100);
                rolls.next().unwrap()
            });
            assert_eq!(
                [&gear.shield, &gear.armor[0]].map(|l| l
                    .as_ref()
                    .unwrap()
                    .condition
                    .unwrap()
                    .current),
                expected
            );
        }
    }
}
