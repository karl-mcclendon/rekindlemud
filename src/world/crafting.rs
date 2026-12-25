use super::{Character, Job, Look, Plan, Swing, TICK_MS, Tile, Work, World};
use super::{
    Lot, Material,
    items::{self, base},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
struct Item {
    name: String,
    armor: Option<Armor>,
    #[serde(skip)]
    garment: Option<(&'static str, u8)>,
}

#[derive(Deserialize)]
pub(super) struct Armor {
    pub slot: String,
    pub strength: u8,
    pub hardened: bool,
}

pub(super) fn armor(item: &str) -> Option<&'static Armor> {
    CATALOG.items.get(item)?.armor.as_ref()
}

pub(super) fn item_id(item: &str) -> &'static str {
    CATALOG.items.get_key_value(item).unwrap().0
}

#[derive(Deserialize)]
struct Recipe {
    output: String,
    count: u32,
    inputs: BTreeMap<String, u32>,
    station: String,
    #[serde(default)]
    sources: Vec<String>,
    skill: String,
    minimum: u16,
    ceiling: u16,
}

impl Recipe {
    fn success_percent(&self, rank: u16) -> u16 {
        let progress = rank.saturating_sub(10 * self.minimum);
        50 + (5 * progress / (self.ceiling - self.minimum)).min(50)
    }

    fn accepts(&self, kind: &str) -> bool {
        if self.sources.is_empty() {
            self.station == kind
        } else {
            self.sources.iter().any(|source| source == kind)
        }
    }
}

#[derive(Deserialize)]
struct Grade {
    minimum: u32,
    name: String,
}

#[derive(Deserialize)]
struct Catalog {
    quality: Vec<Grade>,
    craftsmanship: BTreeMap<String, [u32; 2]>,
    protection: BTreeMap<String, u16>,
    items: BTreeMap<String, Item>,
    recipes: Vec<Recipe>,
}

#[derive(Deserialize)]
struct Dye {
    name: String,
    ids: BTreeMap<String, u8>,
}

static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    let mut catalog: Catalog = serde_json::from_str(include_str!("../../data/crafting.json"))
        .expect("invalid crafting catalog");
    let colors: Vec<Dye> = serde_json::from_str(include_str!("../../data/clothing.json"))
        .expect("invalid clothing colors");
    for color in colors {
        for slot in CLOTHING {
            let index = color.ids[slot];
            catalog.items.insert(
                format!("{slot}:{index}"),
                Item {
                    name: format!("{} {slot}", color.name),
                    armor: None,
                    garment: Some((slot, index)),
                },
            );
        }
    }
    catalog
});

pub(super) fn craftsmanship(thirds: u16, profession: &str, skill: u16) -> u16 {
    let [start, middle] = CATALOG.craftsmanship[profession];
    let rank = u32::from(skill);
    let (low, high, step, span) = if rank <= 500 {
        (start, middle, rank, 500)
    } else {
        (middle, 100, rank.min(900) - 500, 400)
    };
    let retained = u32::from(thirds) * (low * span + (high - low) * step) / (100 * span);
    (retained + rank.saturating_sub(900)).clamp(3, 600) as u16
}

pub(super) fn protection(m: Material) -> u16 {
    let item = if m.hardened {
        "hardened_leather"
    } else {
        "leather"
    };
    CATALOG.protection[item] * (m.quality_thirds / 3) / 100
}

pub(super) fn quality(percent: u32) -> &'static str {
    &CATALOG
        .quality
        .iter()
        .find(|g| percent >= g.minimum)
        .unwrap()
        .name
}

pub(super) fn name(item: &str) -> &'static str {
    &CATALOG.items[base(item)].name
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Inventory {
    pub axes: u32,
    pub logs: u32,
    #[serde(flatten)]
    stacks: BTreeMap<String, u32>,
    #[serde(skip)]
    pub lots: BTreeMap<String, Vec<Lot>>,
}

impl Inventory {
    pub(super) fn starter() -> Self {
        let mut pack = Self::default();
        pack.add("axes", 1);
        pack.add("knife", 1);
        pack
    }

    pub fn stacks(&self) -> impl Iterator<Item = (&str, u32)> {
        [("axes", self.axes), ("logs", self.logs)]
            .into_iter()
            .chain(self.stacks.iter().map(|(id, n)| (id.as_str(), *n)))
            .filter(|(_, n)| *n > 0)
    }

    #[cfg(test)]
    pub fn restore(&mut self, item: &str, quantity: u32) -> bool {
        if quantity == 0 || !CATALOG.items.contains_key(item) {
            return false;
        }
        self.lots.remove(item);
        self.set(item, 0);
        let material = (items::graded(item) || armor(item).is_some()).then(|| {
            let hide = Material::skin(items::Species::Deer, 35, 1000);
            if item == "hide" {
                hide
            } else {
                hide.tan(
                    500,
                    item == "hardened_leather" || armor(item).is_some_and(|info| info.hardened),
                )
            }
        });
        self.produce(item, quantity, material);
        true
    }

    pub fn restore_saved(&mut self, item: &str, quantity: u32, lots: Vec<Lot>) -> bool {
        if quantity == 0 || !CATALOG.items.contains_key(item) {
            return false;
        }
        if items::slot(item).is_some() || items::graded(item) {
            let mut keys = std::collections::HashSet::new();
            if lots.iter().any(|l| !l.valid(item) || !keys.insert(&l.key))
                || lots.iter().try_fold(0u32, |n, l| n.checked_add(l.count)) != Some(quantity)
            {
                return false;
            }
            for lot in lots {
                if let Some(m) = lot.material
                    && lot.condition.is_none()
                {
                    self.put(Lot::stack(item, lot.count, Some(m)));
                } else {
                    self.put(lot);
                }
            }
            return true;
        } else if !lots.is_empty() {
            return false;
        }
        self.set(item, quantity);
        true
    }

    pub fn saved_lots(&self, item: &str) -> std::borrow::Cow<'_, [Lot]> {
        let lots = self.lots.get(item).map(Vec::as_slice).unwrap_or_default();
        if items::graded(item) {
            return std::borrow::Cow::Owned(lots.iter().flat_map(Lot::saved_batches).collect());
        }
        std::borrow::Cow::Borrowed(lots)
    }

    pub(super) fn count(&self, item: &str) -> u32 {
        match item {
            "axes" => self.axes,
            "logs" => self.logs,
            _ => self.stacks.get(item).copied().unwrap_or(0),
        }
    }

    fn set(&mut self, item: &str, count: u32) {
        match item {
            "axes" => self.axes = count,
            "logs" => self.logs = count,
            _ if count == 0 => {
                self.stacks.remove(item);
            }
            _ => {
                self.stacks.insert(item.to_owned(), count);
            }
        }
    }

    pub(super) fn add(&mut self, item: &str, count: u32) {
        self.produce(item, count, None);
    }

    pub(super) fn produce(&mut self, item: &str, count: u32, material: Option<Material>) {
        if items::slot(item).is_some() {
            for _ in 0..count {
                self.put(Lot::piece(item, material));
            }
        } else {
            self.put(Lot::stack(item, count, material));
        }
    }

    pub(super) fn put(&mut self, lot: Lot) {
        let item = lot.item();
        self.set(item, self.count(item).saturating_add(lot.count));
        if lot.condition.is_some() || lot.material.is_some() {
            let group = self.lots.entry(item.into()).or_default();
            if lot.condition.is_none()
                && let Some(same) = group.iter_mut().find(|x| x.key == lot.key)
            {
                same.merge(lot);
            } else {
                group.push(lot);
            }
        }
    }

    fn selected(&self, key: &str) -> Option<&Lot> {
        let group = self.lots.get(base(key))?;
        if key == base(key) && group.len() == 1 {
            group.first()
        } else {
            group.iter().find(|l| l.key == key)
        }
    }

    pub fn take(&mut self, key: &str, count: u32) -> Option<Lot> {
        let item = base(key);
        if count == 0 || !CATALOG.items.contains_key(item) {
            return None;
        }
        let left = self.count(item).checked_sub(count)?;
        let lot = if let Some(group) = self.lots.get_mut(item) {
            let index = if item == key && group.len() == 1 {
                0
            } else {
                group.iter().position(|l| l.key == key)?
            };
            let taken = if group[index].count == count {
                group.remove(index)
            } else {
                group[index].split(count)?
            };
            if group.is_empty() {
                self.lots.remove(item);
            }
            taken
        } else {
            if key != item || items::slot(item).is_some() || items::graded(item) {
                return None;
            }
            Lot::stack(item, count, None)
        };
        self.set(item, left);
        Some(lot)
    }

    pub(super) fn remove(&mut self, key: &str, count: u32) -> bool {
        self.take(key, count).is_some()
    }

    fn absorb(&mut self, other: Self) {
        for (item, count) in other.stacks() {
            if !other.lots.contains_key(item) {
                self.add(item, count);
            }
        }
        for lot in other.lots.into_values().flatten() {
            self.put(lot);
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Weapon {
    Knife,
    Shears,
    Pickaxe,
    Spear,
    Sword,
}

impl Weapon {
    pub fn from_item(item: &str) -> Option<Self> {
        [
            Self::Knife,
            Self::Shears,
            Self::Pickaxe,
            Self::Spear,
            Self::Sword,
        ]
        .into_iter()
        .find(|weapon| weapon.item() == item)
    }

    pub fn item(self) -> &'static str {
        match self {
            Self::Knife => "knife",
            Self::Shears => "shears",
            Self::Pickaxe => "pickaxe",
            Self::Spear => "spear",
            Self::Sword => "sword",
        }
    }
}

const CLOTHING: [&str; 4] = ["shirt", "pants", "boots", "cloak"];

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Clothes {
    #[serde(skip_serializing_if = "Option::is_none")]
    shirt: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pants: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    boots: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    cloak: Option<u8>,
}

impl From<Look> for Clothes {
    fn from(look: Look) -> Self {
        Self {
            shirt: Some(look.shirt),
            pants: Some(look.pants),
            boots: Some(look.boots),
            cloak: Some(look.cloak),
        }
    }
}

impl Clothes {
    pub fn restore(&mut self, slot: &str, item: &str) -> bool {
        let Some((garment, dye)) = CATALOG.items.get(item).and_then(|i| i.garment) else {
            return false;
        };
        if slot != garment {
            return false;
        }
        *self.slot(garment) = Some(dye);
        true
    }

    fn slot(&mut self, name: &str) -> &mut Option<u8> {
        match name {
            "shirt" => &mut self.shirt,
            "pants" => &mut self.pants,
            "boots" => &mut self.boots,
            "cloak" => &mut self.cloak,
            _ => unreachable!(),
        }
    }

    pub fn garments(mut self) -> impl Iterator<Item = (&'static str, String)> {
        CLOTHING.into_iter().filter_map(move |slot| {
            self.slot(slot)
                .map(|color| (slot, format!("{slot}:{color}")))
        })
    }

    fn items(self) -> impl Iterator<Item = String> {
        self.garments().map(|(_, item)| item)
    }

    fn wearing(mut self, slot: &str, color: u8) -> bool {
        *self.slot(slot) == Some(color)
    }

    pub(super) fn valid(self) -> bool {
        self.items().all(|id| CATALOG.items.contains_key(&id))
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct Gear {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weapon: Option<Weapon>,
    pub shield: bool,
    #[serde(serialize_with = "items::serialize_armor")]
    pub armor: [Option<&'static str>; 9],
    pub clothes: Clothes,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Grave {
    pub coins: u64,
    pub tile: Tile,
    pub items: Inventory,
}

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(super) struct Activity {
    pub label: &'static str,
    pub start: u64,
    pub end: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub batch: Option<[u32; 2]>,
}

#[derive(Clone, Copy, Default, PartialEq)]
struct Mix([Option<Material>; items::MAX_LEATHERS]);

impl Mix {
    fn quantities(&self, input: &str) -> BTreeMap<String, u32> {
        let mut counts = BTreeMap::new();
        for m in self.0.iter().flatten() {
            *counts.entry(m.key(input)).or_default() += 1;
        }
        counts
    }

    fn finish(self, skill: u16) -> Option<Material> {
        let mut result = self.0[0]?;
        let materials = self.0.into_iter().flatten();
        let n = materials.clone().count() as u32;
        result.units = materials.clone().map(|m| m.units).sum::<u32>() / n;
        let thirds = materials.clone().map(|m| m.quality_thirds).sum::<u16>() / n as u16;
        result.quality_thirds = craftsmanship(thirds, "Leatherworking", skill);
        result.original = materials.map(|m| m.original).sum::<u32>() / n;
        Some(result)
    }
}

impl Recipe {
    fn graded_input(&self) -> Option<(&str, u32)> {
        self.inputs
            .iter()
            .find(|(id, _)| items::graded(id))
            .map(|(id, n)| (id.as_str(), *n))
    }

    fn plan(
        &self,
        inventory: &Inventory,
        selected: BTreeMap<String, u32>,
    ) -> Result<(Mix, u32), String> {
        let mut mix = Mix::default();
        let mut total = u32::MAX;
        for (item, count) in &self.inputs {
            if inventory.count(item) < *count {
                return Err(format!("Requires {count} × {}.", name(item)));
            }
            total = total.min(inventory.count(item) / count);
        }
        let invalid = "Select the required quantity of one species and leather type.";
        let Some((input, qty)) = self.graded_input() else {
            if !selected.is_empty() {
                return Err("Invalid material.".into());
            }
            return Ok((mix, total));
        };
        let mut used = 0;
        for (key, n) in selected {
            if n == 0 || n > qty - used || base(&key) != input {
                return Err(invalid.into());
            }
            let lot = inventory
                .selected(&key)
                .filter(|l| l.key == key && l.count >= n)
                .ok_or("The selected material is no longer available.")?;
            total = total.min(lot.count / n);
            for m in lot.first_units(n) {
                if mix.0[0].is_some_and(|first| first.species != m.species) {
                    return Err(invalid.into());
                }
                *mix.0.get_mut(used as usize).ok_or(invalid)? = Some(m);
                used += 1;
            }
        }
        if used != qty {
            return Err(invalid.into());
        }
        Ok((mix, total))
    }
}

#[derive(Clone, Copy, PartialEq)]
pub(super) struct Order {
    recipe: usize,
    materials: Mix,
    current: u32,
    total: u32,
    failed: u32,
}

impl Order {
    fn next_mix(&self, inventory: &Inventory) -> Option<Mix> {
        let recipe = &CATALOG.recipes[self.recipe];
        let selected = recipe
            .graded_input()
            .map(|(id, _)| self.materials.quantities(id))
            .unwrap_or_default();
        recipe.plan(inventory, selected).ok().map(|(mix, _)| mix)
    }
}

#[derive(Clone, PartialEq, Serialize)]
pub(super) struct Campfire {
    #[serde(flatten)]
    pub tile: Tile,
    #[serde(skip)]
    pub expires: u64,
}

#[derive(Clone, PartialEq, Serialize)]
pub(super) struct Pile {
    #[serde(flatten)]
    pub tile: Tile,
    item: String,
    count: u32,
    lot: Lot,
    #[serde(skip)]
    pub expires: u64,
}

impl Pile {
    pub(super) fn same_stack(&self, other: &Self) -> bool {
        self.lot == other.lot
    }
}

impl Character {
    pub(super) fn stow(&mut self) {
        if let Some(weapon) = self.gear.weapon.take() {
            self.inventory.put(weapon);
        }
    }

    pub(super) fn max_hp(&self) -> u16 {
        60 + 4 * u16::from(self.stats.str)
    }
    pub(super) fn max_stamina(&self) -> u16 {
        60 + 4 * u16::from(self.stats.dex)
    }
    pub(super) fn skill(&self, skill: &str) -> u16 {
        self.tenths.get(skill).copied().unwrap_or(0)
    }

    pub(super) fn work_ticks(&self, skill: &str) -> u64 {
        let speed = self.skill(skill) / 100 + u16::from(self.stats.int.saturating_sub(10)) / 5;
        24 - u64::from(speed.min(14))
    }
}

fn harvest(site: &str) -> Option<(&'static str, u32, &'static str, &'static str)> {
    match site {
        "wheat" => Some(("wheat", 2, "Farming", "Reaping wheat")),
        _ => None,
    }
}

impl World {
    pub(super) fn gather(&mut self, conn: u64, target: Tile) {
        if self.grid.mountain_face(target) {
            return self.request_job(conn, target, Work::Mine, true);
        }
        if self
            .grid
            .sites
            .get(&target)
            .and_then(|kind| harvest(kind))
            .is_none()
        {
            return self.line(conn, "error", "There is nothing to gather there.");
        }
        if self.ground.depleted.contains(&target) {
            return self.line(conn, "error", "This resource needs time to recover.");
        }
        self.request_job(conn, target, Work::Gather, true);
    }

    pub(super) fn place(&mut self, conn: u64, item: &str, tile: Tile) {
        let p = &self.players[&conn];
        let from = p.position();
        if item != "campfire" || p.character.inventory.count(item) == 0 {
            return self.line(conn, "error", "You need a campfire kit.");
        }
        if self.ground.campfires.len() >= 256 {
            return self.line(conn, "error", "Too many campfires are burning.");
        }
        if from.distance(tile) != 1
            || !self.grid.outdoors(from)
            || !self.grid.outdoors(tile)
            || !self.grid.roaming_tile(tile)
            || !self.grid.can_step(from, tile)
            || self.taken(conn, tile)
            || self.grid.axes.contains(&tile)
            || self.ground.campfires.iter().any(|fire| fire.tile == tile)
            || self.ground.drops.iter().any(|d| d.tile == tile)
            || p.character
                .grave
                .as_ref()
                .is_some_and(|grave| grave.tile == tile)
        {
            return self.line(
                conn,
                "error",
                "Choose clear ground beside you, away from doors.",
            );
        }
        self.plan(conn, Plan::default());
        let p = self.players.get_mut(&conn).unwrap();
        p.character.inventory.remove(item, 1);
        p.save = true;
        p.needs_state = true;
        self.ground.campfires.push(Campfire {
            tile,
            expires: self.now + 900_000 / TICK_MS,
        });
        self.ground.changed.push(tile);
        self.line(
            conn,
            "system",
            "Campfire lit for 15 minutes. Click the fire to craft.",
        );
    }

    pub(super) fn station_at(&self, target: Tile) -> Option<&'static str> {
        self.grid
            .sites
            .get(&target)
            .copied()
            .filter(|kind| harvest(kind).is_none())
            .or_else(|| {
                self.ground
                    .campfires
                    .iter()
                    .any(|fire| fire.tile == target)
                    .then_some("campfire")
            })
    }

    fn station_in_reach(&self, from: Tile, target: Tile, recipe: &Recipe) -> bool {
        from.distance(target) == 1
            && self.grid.within_reach(from, target)
            && self
                .station_at(target)
                .is_some_and(|kind| recipe.accepts(kind))
    }

    pub(super) fn craft(&mut self, conn: u64, item: &str, at: Option<Tile>) {
        let mut selected = BTreeMap::new();
        if let Some((input, count)) = CATALOG
            .recipes
            .iter()
            .find(|r| r.output == item)
            .and_then(Recipe::graded_input)
            && let Some(lot) = self.players[&conn].character.inventory.selected(input)
        {
            selected.insert(lot.key.clone(), count);
        }
        self.craft_selected(conn, item, at, selected, false)
    }

    pub(super) fn craft_selected(
        &mut self,
        conn: u64,
        item: &str,
        at: Option<Tile>,
        selected: BTreeMap<String, u32>,
        all: bool,
    ) {
        let Some((idx, r)) = CATALOG
            .recipes
            .iter()
            .enumerate()
            .find(|(_, r)| r.output == item)
        else {
            return self.line(conn, "error", "Unknown recipe.");
        };
        if self.players[&conn].character.skill(&r.skill) < r.minimum * 10 {
            return self.line(
                conn,
                "error",
                format!("Requires {} {}.", r.minimum, r.skill),
            );
        }
        let (materials, limit) = match r.plan(&self.players[&conn].character.inventory, selected) {
            Ok(plan) => plan,
            Err(error) => return self.line(conn, "error", error),
        };
        let total = if all { limit } else { 1 };
        let from = self.players[&conn].position();
        let target = if r.station == "field" {
            if at.is_some() {
                return self.line(conn, "error", "This recipe is made in the field.");
            }
            from
        } else {
            let mut nearby = (-1..=1).flat_map(|dx| (-1..=1).map(move |dz| from.offset(dx, dz)));
            let Some(tile) = nearby.find(|&tile| {
                at.is_none_or(|pos| pos == tile) && self.station_in_reach(from, tile, r)
            }) else {
                return self.line(conn, "error", "Stand beside a suitable station to craft.");
            };
            tile
        };
        self.plan(
            conn,
            Plan {
                job: Some(Job {
                    target,
                    work: Work::Craft(Order {
                        recipe: idx,
                        materials,
                        current: 1,
                        total,
                        failed: 0,
                    }),
                }),
                ..Plan::default()
            },
        );
    }

    pub(super) fn workshop(&mut self, conn: u64, job: Job, mut draw: impl FnMut(u32) -> u32) {
        let Job { target, work } = job;
        let (item, count, skill, label) = match work {
            Work::Craft(order) => {
                let r = &CATALOG.recipes[order.recipe];
                if self.players[&conn].character.skill(&r.skill) < r.minimum * 10 {
                    self.plan(conn, Plan::default());
                    return self.line(
                        conn,
                        "error",
                        format!("Requires {} {}.", r.minimum, r.skill),
                    );
                }
                if r.station != "field"
                    && !self.station_in_reach(self.players[&conn].position(), target, r)
                {
                    self.plan(conn, Plan::default());
                    return self.line(conn, "error", "That station is no longer available.");
                }
                if order.next_mix(&self.players[&conn].character.inventory) != Some(order.materials)
                {
                    self.plan(conn, Plan::default());
                    return self.line(
                        conn,
                        "error",
                        "Crafting stopped. The selected materials changed.",
                    );
                }
                let label = match r.output.as_str() {
                    "hardened_leather" => "Hardening",
                    "leather" => "Tanning",
                    id if armor(id).is_some() => "Sewing",
                    "straps" => "Cutting",
                    _ => name(&r.output),
                };
                (r.output.as_str(), r.count, r.skill.as_str(), label)
            }
            Work::Shear(_) => {
                if self.players[&conn].position().distance(target) != 1 {
                    self.plan(conn, Plan::default());
                    return self.line(conn, "error", "You cannot reach that sheep.");
                }
                ("wool", 2, "Farming", "Shearing sheep")
            }
            Work::Gather => harvest(self.grid.sites[&target]).unwrap(),
            _ => unreachable!(),
        };
        let p = self.players.get_mut(&conn).unwrap();
        if p.plan.activity.is_none() {
            let end = self.now + p.character.work_ticks(skill);
            if matches!(work, Work::Shear(_)) {
                p.plan.swing = Some(Swing::shear(target, end));
            }
            p.plan.activity = Some(Activity {
                label,
                start: self.now,
                end,
                batch: match work {
                    Work::Craft(order) => Some([order.current, order.total]),
                    _ => None,
                },
            });
            p.needs_state = true;
            if p.position() != target {
                p.facing = Tile::new(target.x - p.position().x, target.z - p.position().z);
                self.actors_changed = true;
            }
            return;
        }
        let mut output = None;
        let mut success = true;
        let mut ceiling = 35;
        if let Work::Craft(order) = work {
            let recipe = &CATALOG.recipes[order.recipe];
            ceiling = recipe.ceiling;
            success = draw(100) < u32::from(recipe.success_percent(p.character.skill(skill)));
            for (input, &qty) in &recipe.inputs {
                if items::graded(input) {
                    for (key, n) in order.materials.quantities(input) {
                        assert!(p.character.inventory.remove(&key, n));
                    }
                    output = match item {
                        "leather" | "hardened_leather" => Some(
                            order.materials.0[0]
                                .unwrap()
                                .tan(p.character.skill(skill), item == "hardened_leather"),
                        ),
                        id if armor(id).is_some() => {
                            order.materials.finish(p.character.skill(skill))
                        }
                        _ => None,
                    };
                } else {
                    assert!(p.character.inventory.remove(input, qty));
                }
            }
        } else if let Work::Shear(i) = work {
            ceiling = 50;
            self.residents[i].fleece_at = self.now + 30_000 / TICK_MS;
            self.actors_changed = true;
        } else {
            self.ground.depleted.push(target);
            self.ground.changed.push(target);
            self.ground
                .renewals
                .push_back((self.now + 30_000 / TICK_MS, target));
        }
        let c = &mut p.character;
        if success {
            c.inventory.produce(item, count, output);
        }
        c.train(skill, ceiling, success, draw);
        p.needs_state = true;
        let rank = f32::from(c.skill(skill)) / 10.;
        p.save = true;
        let mut produced = u64::from(count);
        let mut failed = 0;
        if let Work::Craft(mut order) = work {
            order.failed += u32::from(!success);
            if order.current < order.total {
                let Some(mix) = order.next_mix(&c.inventory) else {
                    self.plan(conn, Plan::default());
                    return self.line(
                        conn,
                        "system",
                        "Crafting stopped. Not enough materials for the next piece.",
                    );
                };
                order.materials = mix;
                order.current += 1;
                p.plan.job = Some(Job {
                    target,
                    work: Work::Craft(order),
                });
                p.plan.activity = Some(Activity {
                    label,
                    start: self.now,
                    end: self.now + c.work_ticks(skill),
                    batch: Some([order.current, order.total]),
                });
                return;
            }
            failed = order.failed;
            produced *= u64::from(order.total - failed);
        }
        self.plan(conn, Plan::default());
        let outcome = if produced == 0 {
            format!("{} × 0. {failed} failed. Materials consumed.", name(item))
        } else {
            let mut report = format!("{} × {produced} added to your backpack.", name(item));
            if failed > 0 {
                report.push_str(&format!(" {failed} failed."));
            }
            report
        };
        self.line(conn, "system", format!("{outcome} {skill} {rank:.1}"));
    }

    pub(super) fn use_item(&mut self, conn: u64, item: &str) {
        let p = &self.players[&conn];
        if item == "campfire" {
            return self.line(
                conn,
                "system",
                "Select a campfire kit in your backpack or type /place x z.",
            );
        }
        let key = item;
        let item = base(key);
        let c = &p.character;
        let slot = items::slot(item);
        if slot.is_none() && key != item {
            return self.line(conn, "error", "Invalid item.");
        }
        let garment = CATALOG.items.get(item).and_then(|entry| entry.garment);
        let stowing = match (item, garment) {
            (_, Some((slot, color))) => c.gear.clothes.wearing(slot, color),
            _ if slot.is_some() => c
                .gear
                .pieces()
                .any(|(_, l)| l.as_ref().is_some_and(|l| l.key == key || l.item() == key)),
            ("bandage" | "bread" | "cooked", _) => false,
            _ => return self.line(conn, "error", "Use this material in a recipe."),
        };
        if !stowing
            && (c.inventory.count(item) == 0
                || slot.is_some() && c.inventory.selected(key).is_none())
        {
            return self.line(conn, "error", "You do not have that item.");
        }
        if !stowing && let Some(info) = armor(item) {
            let prev = c.gear.armor[items::region(&info.slot)]
                .as_ref()
                .map_or(0, |lot| armor(lot.item()).unwrap().strength);
            let required = c.gear.strength() - prev + info.strength;
            if required > c.stats.str {
                return self.line(
                    conn,
                    "error",
                    format!(
                        "Requires {required} total Strength. You have {}.",
                        c.stats.str
                    ),
                );
            }
        }
        let (health, energy) = match item {
            "bandage" => (40, 0),
            "cooked" => (25, 35),
            "bread" => (0, 45),
            _ => (0, 0),
        };
        if health + energy > 0 {
            if self.now < p.heal_at {
                return self.line(conn, "error", "Wait before using more supplies.");
            }
            if (health == 0 || c.hp >= c.max_hp()) && (energy == 0 || c.stamina >= c.max_stamina())
            {
                return self.line(conn, "error", "You are already fully recovered.");
            }
        } else if p.plan.job.is_some_and(|job| job.work.gathering()) {
            self.plan(conn, Plan::default());
        }
        let p = self.players.get_mut(&conn).unwrap();
        let c = &mut p.character;
        let replacement = if stowing {
            None
        } else {
            c.inventory.take(key, 1)
        };
        if !stowing {
            if slot == Some("feet")
                && let Some(dye) = c.gear.clothes.boots.take()
            {
                c.inventory.add(&format!("boots:{dye}"), 1);
            }
            if matches!(garment, Some(("boots", _)))
                && let Some(piece) = c.gear.slot_mut("feet").take()
            {
                c.inventory.put(piece);
            }
        }
        match (item, garment) {
            (_, Some((slot, color))) => {
                let worn = c.gear.clothes.slot(slot);
                if let Some(previous) = worn.take() {
                    c.inventory.add(&format!("{slot}:{previous}"), 1);
                }
                if !stowing {
                    *worn = Some(color);
                }
            }
            _ if slot.is_some() => {
                let worn = c.gear.slot_mut(slot.unwrap());
                if let Some(previous) = std::mem::replace(worn, replacement) {
                    c.inventory.put(previous);
                }
            }
            _ => {
                c.hp = (c.hp + health).min(c.max_hp());
                c.stamina = (c.stamina + energy).min(c.max_stamina());
                if item == "bandage" {
                    c.train("Healing", 75, true, super::draw);
                }
                p.heal_at = self.now + 4_000 / TICK_MS;
            }
        }
        p.save = true;
        p.needs_state = true;
        self.actors_changed = true;
        let verb = if stowing {
            "Stowed"
        } else if health + energy > 0 {
            "Used"
        } else {
            "Equipped"
        };
        if item == "axes" {
            return self.line(
                conn,
                "system",
                if stowing {
                    "You put the axe in your backpack."
                } else {
                    "Axe equipped."
                },
            );
        }
        self.line(conn, "system", format!("{verb} {}.", name(item)));
    }

    pub(super) fn give(&mut self, conn: u64, to: &str, item: &str, count: u32) {
        let sender = &self.players[&conn];
        let from = sender.position();
        let Some((&id, recipient)) = self.players.iter().find(|&(id, p)| {
            *id != conn
                && p.id == to
                && from.distance(p.position()) <= 3
                && self.grid.room(from).map(|d| d.center)
                    == self.grid.room(p.position()).map(|d| d.center)
        }) else {
            return self.line(conn, "error", "Move within three tiles of the recipient.");
        };
        let giver = sender.display.clone();
        let receiver = recipient.display.clone();
        let sender = self.players.get_mut(&conn).unwrap();
        let Some(lot) = sender.character.inventory.take(item, count) else {
            return self.line(conn, "error", "Check your backpack and quantity.");
        };
        sender.save = true;
        sender.needs_state = true;
        let target = self.players.get_mut(&id).unwrap();
        target.character.inventory.put(lot);
        target.save = true;
        target.needs_state = true;
        self.line(
            conn,
            "system",
            format!("Gave {count} × {} to {receiver}.", name(item)),
        );
        self.line(
            id,
            "system",
            format!("{giver} gave you {count} × {}.", name(item)),
        );
    }

    pub(super) fn drop_item(&mut self, conn: u64, item: &str, count: u32) {
        let p = self.players.get_mut(&conn).unwrap();
        let tile = p.position();
        if !self.grid.outdoors(tile)
            || self.ground.drops.len() >= 256
            || self.ground.drops.iter().any(|d| d.tile == tile)
            || self.ground.campfires.iter().any(|fire| fire.tile == tile)
            || self.ground.axes.contains(&tile)
            || p.character.grave.as_ref().is_some_and(|g| g.tile == tile)
        {
            return self.line(
                conn,
                "error",
                "Stand on an empty outdoor tile to drop items.",
            );
        }
        let Some(lot) = p.character.inventory.take(item, count) else {
            return self.line(conn, "error", "Check your backpack and quantity.");
        };
        p.save = true;
        p.needs_state = true;
        self.ground.drops.push(Pile {
            tile,
            item: base(item).into(),
            count,
            lot,
            expires: self.now + 900_000 / TICK_MS,
        });
        self.ground.changed.push(tile);
        self.line(
            conn,
            "system",
            format!(
                "Dropped {count} × {}. Anyone can take it for 15 minutes.",
                name(item)
            ),
        );
    }

    pub(super) fn take_item(&mut self, conn: u64, tile: Tile) {
        if self.ground.drops.iter().any(|d| d.tile == tile) {
            self.request_job(conn, tile, Work::Take, true);
        } else {
            self.line(conn, "error", "That item is gone.")
        }
    }

    pub(super) fn take_pile(&mut self, conn: u64, tile: Tile) {
        let Some(i) = self.ground.drops.iter().position(|d| d.tile == tile) else {
            return;
        };
        let pile = self.ground.drops.swap_remove(i);
        let p = self.players.get_mut(&conn).unwrap();
        p.character.inventory.put(pile.lot);
        p.save = true;
        p.needs_state = true;
        self.ground.changed.push(tile);
        self.line(
            conn,
            "system",
            format!("Picked up {} × {}.", pile.count, name(&pile.item)),
        );
    }

    pub(super) fn defeat(&mut self, conn: u64) {
        if self
            .players
            .get_mut(&conn)
            .unwrap()
            .banking
            .take()
            .is_some()
        {
            self.send(conn, serde_json::json!({"type":"bank","box":null}));
        }
        let tile = self
            .grid
            .services()
            .find(|(kind, _)| *kind == "Clinic")
            .and_then(|(_, tile)| self.arrival(conn, tile))
            .unwrap_or_else(|| self.entry(conn));
        self.plan(conn, Plan::default());
        let p = self.players.get_mut(&conn).unwrap();
        let c = &mut p.character;
        let death = c.tile;
        c.stow();
        for piece in std::mem::take(&mut c.gear.armor)
            .into_iter()
            .chain([c.gear.shield.take()])
            .flatten()
        {
            c.inventory.put(piece);
        }
        for item in c.gear.clothes.items() {
            c.inventory.add(&item, 1);
        }
        *c.gear = Default::default();
        if c.coins > 0 || c.inventory != Inventory::default() {
            let grave = c.grave.get_or_insert_with(|| {
                Box::new(Grave {
                    coins: 0,
                    tile: death,
                    items: Inventory::default(),
                })
            });
            grave.coins += u64::from(std::mem::take(&mut c.coins));
            grave.items.absorb(std::mem::take(&mut c.inventory));
        }
        c.tile = tile;
        c.hp = c.max_hp();
        c.stamina = c.max_stamina();
        p.save = true;
        p.needs_state = true;
        p.combat = Default::default();
        p.step_at = 0;
        p.running = false;
        self.actors_changed = true;
        let text = if c.grave.is_some() {
            "You have fallen. Select your cairn on the map (M) to recover your belongings."
        } else {
            "You have fallen and been revived. Your skills remain intact."
        };
        self.send(
            conn,
            serde_json::json!({"type":"line","kind":"error","sound":"recall","text":text}),
        );
    }

    pub(super) fn recover(&mut self, conn: u64) {
        if let Some(g) = &self.players[&conn].character.grave {
            self.request_job(conn, g.tile, Work::Recover, true);
        } else {
            self.line(conn, "error", "You have no belongings to recover.")
        }
    }

    pub(super) fn reclaim(&mut self, conn: u64) {
        let p = self.players.get_mut(&conn).unwrap();
        if let Some(mut grave) = p.character.grave.take() {
            let recovered = grave.coins.min(u64::from(u32::MAX - p.character.coins));
            p.character.coins += recovered as u32;
            grave.coins -= recovered;
            p.combat.revive(self.now);
            p.character
                .inventory
                .absorb(std::mem::take(&mut grave.items));
            p.save = true;
            p.needs_state = true;
            if grave.coins > 0 {
                p.character.grave = Some(grave);
                self.line(
                    conn,
                    "system",
                    "Your purse is full. The remaining coins are in your cairn.",
                );
            } else {
                self.line(conn, "system", "You recover your belongings.");
            }
        }
    }
}
