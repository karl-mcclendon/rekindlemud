use super::{Character, Job, Look, Plan, Swing, TICK_MS, Tile, Work, World};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
struct Item {
    name: String,
    #[serde(skip)]
    garment: Option<(&'static str, u8)>,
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
}

impl Recipe {
    fn accepts(&self, kind: &str) -> bool {
        if self.sources.is_empty() {
            self.station == kind
        } else {
            self.sources.iter().any(|source| source == kind)
        }
    }
}

#[derive(Deserialize)]
struct Catalog {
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
                    garment: Some((slot, index)),
                },
            );
        }
    }
    catalog
});

pub(super) fn name(item: &str) -> &'static str {
    &CATALOG.items[item].name
}

#[derive(Clone, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Inventory {
    pub axes: u32,
    pub logs: u32,
    #[serde(flatten)]
    stacks: BTreeMap<String, u32>,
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

    pub fn restore(&mut self, item: &str, quantity: u32) -> bool {
        if quantity == 0 || !CATALOG.items.contains_key(item) {
            return false;
        }
        self.set(item, quantity);
        true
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
        self.set(item, self.count(item).saturating_add(count));
    }

    pub(super) fn remove(&mut self, item: &str, count: u32) -> bool {
        let Some(left) = self.count(item).checked_sub(count) else {
            return false;
        };
        if count == 0 || !CATALOG.items.contains_key(item) {
            return false;
        }
        self.set(item, left);
        true
    }

    fn absorb(&mut self, other: Self) {
        self.add("axes", other.axes);
        self.add("logs", other.logs);
        for (item, count) in other.stacks {
            self.add(&item, count)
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

#[derive(Clone, Copy, Debug, Default, Deserialize, PartialEq, Serialize)]
pub struct Gear {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub weapon: Option<Weapon>,
    pub shield: bool,
    pub armor: bool,
    pub clothes: Clothes,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Grave {
    pub tile: Tile,
    pub items: Inventory,
}

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(super) struct Activity {
    pub label: &'static str,
    pub start: u64,
    pub end: u64,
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
    #[serde(skip)]
    pub expires: u64,
}

impl Pile {
    pub(super) fn same_stack(&self, other: &Self) -> bool {
        self.item == other.item && self.count == other.count
    }
}

impl Character {
    pub(super) fn stow(&mut self) {
        if std::mem::take(&mut self.axe) {
            self.inventory.add("axes", 1);
        }
        if let Some(weapon) = self.gear.weapon.take() {
            self.inventory.add(weapon.item(), 1);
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

    pub(super) fn train(&mut self, skill: &str) {
        let gain = 5 - (self.skill(skill) / 250).min(4);
        self.advance_skill(skill, gain);
    }

    pub(super) fn work_ticks(&self, skill: &str) -> u64 {
        let speed = self.skill(skill) / 100 + u16::from(self.stats.int.saturating_sub(10)) / 5;
        24 - u64::from(speed.min(14))
    }

    pub(super) fn advance_skill(&mut self, skill: &str, gain: u16) {
        let value = self.tenths.entry(skill.into()).or_default();
        let old = *value;
        *value = (*value + gain).min(1000);
        if *value / 50 > old / 50 {
            let stat = match skill {
                "Lumberjacking" | "Mining" | "Smelting" | "Melee" | "Blacksmithing" => {
                    &mut self.stats.str
                }
                "Farming" | "Skinning" | "Tactics" | "Spinning" | "Weaving" => &mut self.stats.dex,
                _ => &mut self.stats.int,
            };
            if *stat < 100 {
                *stat += 1
            }
        }
    }
}

fn harvest(site: &str) -> Option<(&'static str, u32, &'static str, &'static str)> {
    match site {
        "wheat" => Some(("wheat", 2, "Farming", "Reaping wheat")),
        _ => None,
    }
}

impl World {
    pub(super) fn source(&mut self, conn: u64, item: &str) {
        let player = &self.players[&conn];
        let from = player.position().on(0);
        if item == "wool" {
            return self.shear(conn, None);
        }
        if item == "axes" {
            return self.nearest_axe(conn, Work::Pickup { equip: true }, false);
        }
        if matches!(item, "logs" | "bark") {
            if !player.character.axe {
                return self.line(conn, "error", "Equip an axe to chop wood.");
            }
            let cut = self.ground.stumps.iter().copied().collect();
            if let Some(&tile) = self
                .grid
                .trees
                .difference(&cut)
                .min_by_key(|t| from.distance(**t))
            {
                return self.request_job(conn, tile, Work::Chop, true);
            }
            return self.line(conn, "error", "There are no standing trees.");
        }
        let target = self
            .grid
            .sites
            .iter()
            .filter(|(tile, site)| {
                harvest(site).is_some_and(|(output, ..)| output == item)
                    && !self.ground.depleted.contains(tile)
            })
            .map(|(&tile, _)| tile)
            .min_by_key(|&tile| from.distance(tile));
        if let Some(tile) = target {
            self.request_job(conn, tile, Work::Gather, true);
        } else {
            self.line(conn, "error", "That resource is unavailable.");
        }
    }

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

    fn enough(&mut self, conn: u64, recipe: &Recipe) -> bool {
        let inventory = &self.players[&conn].character.inventory;
        if let Some((item, count)) = recipe
            .inputs
            .iter()
            .find(|(item, count)| inventory.count(item) < **count)
        {
            self.line(conn, "error", format!("Requires {count} × {}.", name(item)));
            return false;
        }
        true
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

    fn stations(&self) -> impl Iterator<Item = (Tile, &'static str)> {
        self.grid
            .sites
            .iter()
            .map(|(&tile, &kind)| (tile, kind))
            .chain(
                self.ground
                    .campfires
                    .iter()
                    .map(|fire| (fire.tile, "campfire")),
            )
    }

    pub(super) fn craft(&mut self, conn: u64, item: &str, at: Option<Tile>) {
        let Some((idx, r)) = CATALOG
            .recipes
            .iter()
            .enumerate()
            .find(|(_, r)| r.output == item)
        else {
            return self.line(conn, "error", "Unknown recipe.");
        };
        if !self.enough(conn, r) {
            return;
        }
        let from = self.players[&conn].position();
        let work = Work::Craft(idx);
        if r.station == "field" {
            if at.is_some() {
                return self.line(conn, "error", "This recipe is made in the field.");
            }
            return self.plan(
                conn,
                Plan {
                    job: Some(Job { target: from, work }),
                    ..Plan::default()
                },
            );
        }
        let target = self
            .stations()
            .filter(|(tile, kind)| {
                at.is_none_or(|pos| pos == *tile)
                    && r.accepts(kind)
                    && (*kind != "campfire" || self.players[&conn].sees(&self.grid, *tile))
                    && self.grid.room(*tile).is_none_or(|room| room.contains(from))
            })
            .map(|(tile, _)| tile)
            .min_by_key(|&to| {
                (
                    self.grid.room(from).is_some_and(|room| !room.interior(to)),
                    from.on(0).distance(to),
                )
            });
        if let Some(target) = target {
            self.request_job(conn, target, work, true);
        } else if self.stations().any(|(tile, kind)| {
            at.is_none_or(|pos| pos == tile) && r.accepts(kind) && self.grid.room(tile).is_some()
        }) {
            self.line(
                conn,
                "error",
                "Enter the workshop before using that station.",
            );
        } else if at.is_some() {
            self.line(
                conn,
                "error",
                "That station is unavailable for this recipe.",
            );
        } else if r.accepts("campfire") {
            self.line(
                conn,
                "error",
                "Find a fire or place a campfire kit from your backpack.",
            );
        } else {
            self.line(conn, "error", "This workshop is missing from the map.");
        }
    }

    pub(super) fn workshop(&mut self, conn: u64, job: Job) {
        let Job { target, work } = job;
        let (item, count, skill, label) = match work {
            Work::Craft(i) => {
                let r = &CATALOG.recipes[i];
                if r.station != "field"
                    && (self.players[&conn].position().distance(target) != 1
                        || !self
                            .stations()
                            .any(|(tile, kind)| tile == target && r.accepts(kind)))
                {
                    self.plan(conn, Plan::default());
                    return self.line(conn, "error", "That station is no longer available.");
                }
                if !self.enough(conn, r) {
                    self.plan(conn, Plan::default());
                    return;
                }
                (
                    r.output.as_str(),
                    r.count,
                    r.skill.as_str(),
                    name(&r.output),
                )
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
            });
            p.needs_state = true;
            if p.position() != target {
                p.facing = Tile::new(target.x - p.position().x, target.z - p.position().z);
                self.actors_changed = true;
            }
            return;
        }
        if let Work::Craft(i) = work {
            for (input, &qty) in &CATALOG.recipes[i].inputs {
                p.character.inventory.remove(input, qty);
            }
        } else if let Work::Shear(i) = work {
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
        c.inventory.add(item, count);
        c.train(skill);
        p.needs_state = true;
        let rank = f32::from(c.skill(skill)) / 10.;
        p.save = true;
        self.plan(conn, Plan::default());
        self.line(
            conn,
            "system",
            format!(
                "{} × {count} added to your backpack. {skill} {rank:.1}",
                name(item)
            ),
        );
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
        if item == "axes" {
            return self.equip(conn, !p.character.axe);
        }
        let c = &p.character;
        let garment = CATALOG.items.get(item).and_then(|entry| entry.garment);
        let weapon = Weapon::from_item(item);
        let stowing = match (item, garment) {
            (_, Some((slot, color))) => c.gear.clothes.wearing(slot, color),
            ("armor", _) => c.gear.armor,
            ("shield", _) => c.gear.shield,
            _ if weapon.is_some() => c.gear.weapon == weapon,
            ("bandage" | "bread" | "cooked", _) => false,
            _ => return self.line(conn, "error", "Use this material in a recipe."),
        };
        if !stowing && c.inventory.count(item) == 0 {
            return self.line(conn, "error", "You do not have that item.");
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
        if !stowing {
            c.inventory.remove(item, 1);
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
            _ if weapon.is_some() => {
                c.stow();
                if !stowing {
                    c.gear.weapon = weapon;
                }
            }
            ("armor" | "shield", _) => {
                if stowing {
                    c.inventory.add(item, 1);
                }
                if item == "armor" {
                    c.gear.armor = !stowing
                } else {
                    c.gear.shield = !stowing
                }
            }
            _ => {
                c.hp = (c.hp + health).min(c.max_hp());
                c.stamina = (c.stamina + energy).min(c.max_stamina());
                if item == "bandage" {
                    c.train("Healing")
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
        if !sender.character.inventory.remove(item, count) {
            return self.line(conn, "error", "Check your backpack and quantity.");
        }
        sender.save = true;
        sender.needs_state = true;
        let target = self.players.get_mut(&id).unwrap();
        target.character.inventory.add(item, count);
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
        if !p.character.inventory.remove(item, count) {
            return self.line(conn, "error", "Check your backpack and quantity.");
        }
        p.save = true;
        p.needs_state = true;
        self.ground.drops.push(Pile {
            tile,
            item: item.into(),
            count,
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
        p.character.inventory.add(&pile.item, pile.count);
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
        if c.gear.armor {
            c.inventory.add("armor", 1)
        }
        if c.gear.shield {
            c.inventory.add("shield", 1)
        }
        for item in c.gear.clothes.items() {
            c.inventory.add(&item, 1);
        }
        c.gear = Gear::default();
        if c.inventory != Inventory::default() {
            let grave = c.grave.get_or_insert_with(|| {
                Box::new(Grave {
                    tile: death,
                    items: Inventory::default(),
                })
            });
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
        if let Some(grave) = p.character.grave.take() {
            p.combat.revive(self.now);
            p.character.inventory.absorb(grave.items);
            p.save = true;
            p.needs_state = true;
            self.line(conn, "system", "You recover your belongings.");
        }
    }
}
