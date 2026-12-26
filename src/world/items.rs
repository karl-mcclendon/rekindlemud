use super::{
    Character, Clothes, Gear, Weapon,
    crafting::{armor, effectiveness, name, power},
};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize, Serializer};

pub fn base(key: &str) -> &str {
    key.split_once('#').map_or(key, |(item, _)| item)
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Species {
    Deer,
    Wolf,
    Boar,
    Bear,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Material {
    pub species: Species,
    pub hardened: bool,
}

impl Material {
    pub fn skin(species: Species) -> Self {
        Self {
            species,
            hardened: false,
        }
    }

    pub fn tan(self, hardened: bool) -> Self {
        Self { hardened, ..self }
    }

    fn species_name(self) -> &'static str {
        match self.species {
            Species::Deer => "deer",
            Species::Wolf => "wolf",
            Species::Boar => "boar",
            Species::Bear => "bear",
        }
    }

    pub(super) fn label(self, item: &str) -> String {
        let kind = if base(item) == "hide" {
            "hide".to_owned()
        } else {
            name(item).to_lowercase()
        };
        format!("{} {kind}", self.species_name())
    }

    pub fn key(self, item: &str) -> String {
        format!("{item}#{}", self.species_name())
    }

    fn valid(self, item: &str) -> bool {
        self.hardened == armor(item).map_or(item == "hardened_leather", |info| info.hardened)
    }

    fn durability(self) -> u32 {
        super::crafting::armor_durability(self.species_name(), self.hardened)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
pub enum Grade {
    Shoddy,
    Poor,
    Standard,
    Exceptional,
    Masterwork,
}

impl Grade {
    pub(super) fn scale(self, base: u32) -> u32 {
        (base * effectiveness(self) + 50) / 100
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grade: Option<Grade>,
}

pub fn species_stack(item: &str) -> bool {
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
            grade: None,
        }
    }

    pub(super) fn merge(&mut self, other: Self) {
        debug_assert_eq!(self.key, other.key);
        self.count += other.count;
    }

    pub(super) fn split(&mut self, count: u32) -> Option<Self> {
        if count >= self.count || count == 0 {
            return None;
        }
        self.count -= count;
        Some(Self::stack(self.item(), count, self.material))
    }

    fn limit(item: &str, material: Option<Material>) -> Option<u32> {
        match item {
            _ if armor(item).is_some() => Some(material?.durability()),
            "spear" | "shield" => Some(20),
            "axes" | "sword" | "pickaxe" | "knife" | "shears" => Some(40),
            _ => None,
        }
    }

    pub fn piece(item: &str, material: Option<Material>) -> Self {
        Self::finished(item, material, Grade::Standard)
    }

    pub(super) fn finished(item: &str, material: Option<Material>, grade: Grade) -> Self {
        let max = grade.scale(Self::limit(item, material).expect("invalid equipment"));
        Self {
            key: format!("{item}#{:016x}{:016x}", OsRng.next_u64(), OsRng.next_u64()),
            count: 1,
            condition: Some(Condition { current: max, max }),
            material,
            grade: Some(grade),
        }
    }

    pub fn valid(&self, item: &str) -> bool {
        if self.item() != item
            || self.count == 0
            || self.material.is_some() != (species_stack(item) || armor(item).is_some())
            || self.material.is_some_and(|m| !m.valid(item))
        {
            return false;
        }
        match (self.condition, Self::limit(item, self.material), self.grade) {
            (Some(c), Some(limit), Some(grade)) => {
                self.count == 1
                    && c.current <= c.max
                    && (1..=grade.scale(limit)).contains(&c.max)
                    && self.key.split_once('#').is_some_and(|(_, id)| {
                        id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit())
                    })
            }
            (None, None, None) => self.material.is_some_and(|m| m.key(item) == self.key),
            _ => false,
        }
    }

    pub(super) fn scale(&self, value: u32) -> u32 {
        self.grade.expect("equipment grade").scale(value)
    }

    pub fn power(&self) -> u16 {
        self.scale(power(self.item())) as u16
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
    fn grades_scale_finished_stats_and_durability_once() {
        use Grade::*;
        for (grade, damage, plain, hard, shield, max) in [
            (Shoddy, 11, 5, 8, 4, 24),
            (Poor, 14, 6, 10, 6, 32),
            (Standard, 18, 8, 13, 7, 40),
            (Exceptional, 20, 9, 14, 8, 44),
            (Masterwork, 22, 10, 16, 8, 48),
        ] {
            let deer = Material::skin(Species::Deer);
            for (id, material, expected) in [
                ("sword", None, damage),
                ("shield", None, shield),
                ("leather_helm", Some(deer), plain),
                ("hardened_helm", Some(deer.tan(true)), hard),
            ] {
                let mut lot = Lot::finished(id, material, grade);
                assert_eq!(lot.power(), expected);
                assert!(lot.valid(id));
                if matches!(id, "sword" | "hardened_helm") {
                    assert_eq!(lot.condition.unwrap().max, max);
                }
                lot.condition.as_mut().unwrap().current = 0;
                assert_eq!(lot.power(), expected);
                lot.condition.as_mut().unwrap().max += 1;
                assert!(!lot.valid(id));
                lot.grade = None;
                assert!(!lot.valid(id));
            }
        }
    }

    #[test]
    fn every_warning_fires_once_and_zero_current_keeps_the_piece() {
        let mut slot = Some(Lot::piece(
            "leather_cuirass",
            Some(Material::skin(Species::Deer)),
        ));
        let messages: Vec<_> = (1..=70)
            .filter_map(|n| wear(&mut slot, &mut |_| 14).map(|line| (n, line)))
            .collect();
        assert_eq!(
            messages.iter().map(|(n, _)| *n).collect::<Vec<_>>(),
            [27, 30, 59, 60]
        );
        for ((_, line), expected) in messages.iter().zip(["3/30", "0/30", "0/1", "broke"]) {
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
            Some(Material::skin(Species::Deer)),
        ));
        gear.defend(0, 0, &mut |_| panic!());
        for (rolls, expected) in [
            ([14, 15], [19, 30]),
            ([15, 0], [19, 29]),
            ([0, 14], [18, 28]),
            ([99, 15], [18, 28]),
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
