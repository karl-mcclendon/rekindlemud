mod bank;
pub use bank::{Bank, Transfer};
mod combat;
mod commands;
mod crafting;
mod doors;
mod gathering;
mod gm;
mod grid;
pub use gm::Edit;
mod harvest;
pub(crate) mod items;
pub use items::{Equipment, Lot, Material};
mod market;
mod population;
mod progression;
pub use progression::{Mode, SKILL_CAP, STAT_CAP, Training};
mod snapshot;
#[cfg(test)]
mod tests;
mod visibility;

use anyhow::{Context, Result};
use crafting::{Activity, Clothes};
pub use crafting::{Gear, Grave, Inventory, Weapon};
pub use grid::Tile;
use grid::{Door, Grid};
use harvest::{Ground, Job, Swing, Work};
use population::{Resident, Species};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    fs,
    path::Path,
};
use visibility::Viewport;

pub const TICK_MS: u64 = 50;
const WALK_TICKS: u64 = 8;
const RUN_TICKS: u64 = 4;
pub const SKILLS: &[&str] = &[
    "Baking",
    "Blacksmithing",
    "Carpentry",
    "Cooking",
    "Farming",
    "Healing",
    "Leatherworking",
    "Lumberjacking",
    "Melee",
    "Milling",
    "Mining",
    "Skinning",
    "Smelting",
    "Spinning",
    "Tactics",
    "Tanning",
    "Weaving",
];

fn draw(limit: u32) -> u32 {
    let threshold = limit.wrapping_neg() % limit;
    loop {
        let value = OsRng.next_u32();
        if value >= threshold {
            return value % limit;
        }
    }
}

fn is_zero(value: &u8) -> bool {
    *value == 0
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    pub cloak: u8,
    pub skin: u8,
    pub style: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub figure: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub hair: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub facial_hair: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub glasses: u8,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub hood: bool,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub shirt: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub pants: u8,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub boots: u8,
}

impl Look {
    pub fn valid(&self) -> bool {
        self.skin < 5
            && self.style < 7
            && self.figure < 2
            && self.hair < 10
            && self.facial_hair < 6
            && self.glasses < 3
            && Clothes::from(*self).valid()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Stats {
    pub str: u8,
    pub int: u8,
    pub dex: u8,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Character {
    pub gm: bool,
    pub id: i64,
    pub name: String,
    pub look: Look,
    pub map: String,
    pub tile: Tile,
    pub stats: Stats,
    pub tenths: BTreeMap<String, u16>,
    pub training: Training,
    pub inventory: Inventory,
    pub gear: Box<Equipment>,
    pub coins: u32,
    pub bank: std::sync::Arc<Bank>,
    pub hp: u16,
    pub stamina: u16,
    pub grave: Option<Box<Grave>>,
}

impl Character {
    pub fn new(id: i64, name: String, look: Look) -> Self {
        Self {
            id,
            gm: false,
            name,
            look,
            map: String::new(),
            tile: Tile::default(),
            stats: Stats {
                str: 10,
                int: 10,
                dex: 10,
            },
            tenths: BTreeMap::new(),
            training: Training::new(),
            inventory: Inventory::starter(),
            gear: Box::new(Equipment {
                clothes: look.into(),
                ..Equipment::default()
            }),
            coins: 0,
            bank: Default::default(),
            hp: 100,
            stamina: 100,
            grave: None,
        }
    }

    pub fn summary(&self) -> Value {
        let mut summary = json!(self.look);
        summary["id"] = self.id.into();
        summary["name"] = self.name.clone().into();
        summary["axe"] = self.axe().into();
        summary["gear"] = json!(self.gear.appearance());
        summary
    }

    fn skills(&self) -> BTreeMap<&'static str, f32> {
        SKILLS
            .iter()
            .map(|&name| (name, f32::from(self.skill(name)) / 10.0))
            .collect()
    }
}

#[derive(Deserialize, Debug)]
#[cfg_attr(test, derive(Serialize))]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Input {
    Viewport {
        width: u16,
        height: u16,
    },
    Bank {
        revision: u64,
        action: Transfer,
    },
    CloseBank,
    Trade {
        id: String,
        item: String,
        buy: bool,
        count: u32,
    },
    Station {
        x: i16,
        z: i16,
        run: bool,
    },
    Craft {
        item: String,
        #[serde(default)]
        materials: BTreeMap<String, u32>,
        #[serde(default)]
        all: bool,
        at: Option<Tile>,
    },
    Place {
        item: String,
        x: i16,
        z: i16,
    },
    Gather {
        x: i16,
        z: i16,
    },
    Shear {
        id: String,
    },
    Skin {
        id: u64,
    },
    Use {
        item: String,
    },
    Give {
        to: String,
        item: String,
        count: u32,
    },
    Drop {
        item: String,
        count: u32,
    },
    Take {
        x: i16,
        z: i16,
    },
    Attack {
        id: String,
    },
    Recover,
    Find {
        x: i16,
        z: i16,
        run: bool,
    },
    Pickup {
        x: i16,
        z: i16,
        run: bool,
        equip: bool,
    },
    Equip {
        equipped: bool,
    },
    Chop {
        x: i16,
        z: i16,
        run: bool,
    },
    Move {
        x: i16,
        z: i16,
        run: bool,
    },
    Teleport {
        x: i16,
        z: i16,
    },
    Step {
        dx: i16,
        dz: i16,
        run: bool,
    },
    Stairs {
        run: bool,
    },
    Door {
        x: i16,
        z: i16,
        open: bool,
        run: bool,
    },
    Training {
        field: String,
        mode: Mode,
    },
    Targets,
    AddCoins {
        target: i64,
        amount: u32,
    },
    Set {
        target: i64,
        field: String,
        value: f64,
    },
    Stop,
    Command {
        text: String,
    },
}

pub enum Output {
    Send(u64, String),
    Save(Character),
}

#[derive(Default)]
struct Plan {
    path: VecDeque<Tile>,
    running: bool,
    key_at: Option<u64>,
    talk: Option<usize>,
    door: Option<(Door, bool)>,
    job: Option<Job>,
    swing: Option<Swing>,
    hunt: Option<usize>,
    engaged: bool,
    activity: Option<Activity>,
}

#[derive(Clone, PartialEq, Serialize)]
#[serde(untagged)]
enum Goal {
    Move(Tile),
    Action { target: Tile, working: bool },
    Follow { target: String, working: bool },
}

impl Plan {
    fn step_ticks(&self) -> u64 {
        if self.running { RUN_TICKS } else { WALK_TICKS }
    }

    fn goal(&self, residents: &[Resident]) -> Option<Goal> {
        if self.key_at.is_some() {
            return None;
        }
        let shear = self.job.and_then(|job| match job.work {
            Work::Shear(i) => Some(i),
            _ => None,
        });
        if let Some(i) = self.hunt.or(self.talk).or(shear) {
            return Some(Goal::Follow {
                target: residents[i].id.clone(),
                working: self.engaged || self.activity.is_some(),
            });
        }
        let target = self
            .job
            .filter(|job| job.work != Work::Find)
            .map(|job| job.target)
            .or_else(|| self.door.map(|(door, _)| door.threshold));
        if let Some(target) = target {
            return Some(Goal::Action {
                target,
                working: self.activity.is_some(),
            });
        }
        self.path.back().copied().map(Goal::Move)
    }
}

struct Player {
    display: String,
    id: String,
    viewport: Viewport,
    character: Character,
    tellers: Vec<Tile>,
    banking: Option<Tile>,
    facing: Tile,
    plan: Plan,
    step_at: u64,
    running: bool,
    save: bool,
    position_dirty: bool,
    needs_state: bool,
    combat: combat::Combat,
    heal_at: u64,
}

impl Player {
    fn position(&self) -> Tile {
        self.character.tile
    }

    fn advance(&mut self, tick: u64) {
        let Some(next) = self.plan.path.pop_front() else {
            return;
        };
        let from = self.position();
        self.facing = Tile::new(next.x - from.x, next.z - from.z);
        self.character.tile = next;
        self.running = self.plan.running;
        self.step_at = tick + self.plan.step_ticks();
        self.position_dirty = true;
    }
}

#[derive(Clone, Copy, PartialEq, Serialize)]
struct Vitals {
    hp: u16,
    max_hp: u16,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    shorn: bool,
}

#[derive(Serialize)]
struct Actor<'a> {
    id: &'a str,
    name: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<Species>,
    #[serde(flatten)]
    look: Look,
    #[serde(flatten)]
    tile: Tile,
    dx: i16,
    dz: i16,
    running: bool,
    step_ms: u64,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    axe: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    swing: Option<Swing>,
    gear: Gear,
    #[serde(skip_serializing_if = "Option::is_none")]
    vitals: Option<Vitals>,
    strike: u64,
}

pub struct World {
    grid: Grid,
    ground: Ground,
    residents: Vec<Resident>,
    players: BTreeMap<u64, Player>,
    views: BTreeMap<u64, snapshot::View>,
    actors: snapshot::Actors,
    now: u64,
    speech: BTreeMap<i64, u64>,
    disconnected: BTreeMap<i64, (combat::Combat, u64)>,
    actors_changed: bool,
    pub edits: Vec<Edit>,
    out: Vec<Output>,
}

impl World {
    pub fn load(path: &Path) -> Result<Self> {
        let bytes =
            fs::read(path).with_context(|| format!("Cannot read world file {}", path.display()))?;
        serde_json::from_slice(&bytes)
            .map_err(anyhow::Error::from)
            .and_then(Self::parse)
            .with_context(|| format!("Invalid world file {}", path.display()))
    }

    pub fn parse(data: Value) -> Result<Self> {
        Ok(Self::new(Grid::parse(data)?))
    }

    fn new(grid: Grid) -> Self {
        let residents = grid
            .starts
            .iter()
            .enumerate()
            .map(|(i, &(group, tile))| Resident::new(i, group, tile, &grid.spawns[group]))
            .collect();
        Self {
            ground: Ground::new(&grid),
            grid,
            residents,
            players: BTreeMap::new(),
            views: BTreeMap::new(),
            actors: snapshot::Actors::default(),
            now: 0,
            speech: BTreeMap::new(),
            disconnected: BTreeMap::new(),
            actors_changed: false,
            edits: Vec::new(),
            out: Vec::new(),
        }
    }

    pub fn frame(&self) -> String {
        json!({"type":"world","world":self.grid}).to_string()
    }

    fn taken(&self, conn: u64, tile: Tile) -> bool {
        self.grid.occupied(tile)
            || self.players.iter().any(|(&id, p)| {
                id != conn && (p.position() == tile || p.plan.path.back() == Some(&tile))
            })
    }

    fn available(&self, conn: u64, target: Tile, tile: Tile) -> bool {
        tile.floor == target.floor
            && !self.taken(conn, tile)
            && (tile == target
                || !self.grid.tread(tile)
                    && self.grid.doors.iter().all(|door| {
                        tile != door.threshold && door.contains(tile) == door.contains(target)
                    }))
    }

    fn arrival(&self, conn: u64, target: Tile) -> Option<Tile> {
        self.grid
            .nearest(target, |t| self.available(conn, target, t))
    }

    fn entry(&self, conn: u64) -> Tile {
        let spawn = self.grid.spawn;
        let available = |t| self.grid.outdoors(t) && !self.taken(conn, t);
        if let Some(area) = self.grid.arrival
            && area.tiles(0).any(available)
            && let Some(tile) = self
                .grid
                .nearest(spawn, |t| area.contains(t) && available(t))
        {
            return tile;
        }
        self.grid.nearest(spawn, available).unwrap_or(spawn)
    }

    pub fn join(&mut self, conn: u64, character: Character) {
        self.join_at(conn, character, None);
    }

    pub fn join_at(&mut self, conn: u64, mut character: Character, start: Option<(i16, i16)>) {
        let relocated = character.map != self.grid.name || !self.grid.open(character.tile);
        let tile = if let Some((x, z)) = start {
            let target = Tile::new(x, z);
            if self.grid.open(target) && !self.taken(conn, target) {
                target
            } else {
                self.grid
                    .bounds()
                    .tiles(0)
                    .filter(|&t| self.grid.outdoors(t) && !self.taken(conn, t))
                    .min_by_key(|t| {
                        u32::from(t.x.abs_diff(target.x)).pow(2)
                            + u32::from(t.z.abs_diff(target.z)).pow(2)
                    })
                    .unwrap_or_else(|| self.entry(conn))
            }
        } else if relocated || character.tile == self.grid.spawn {
            self.entry(conn)
        } else {
            self.arrival(conn, character.tile)
                .unwrap_or_else(|| self.entry(conn))
        };
        let mut save = relocated || tile != character.tile;
        if let Some(grave) = &mut character.grave
            && (character.map != self.grid.name || !self.grid.reachable_from_spawn(grave.tile))
        {
            grave.tile = self.grid.spawn;
            save = true;
        }
        character.map.clone_from(&self.grid.name);
        character.tile = tile;
        self.views.remove(&conn);
        let (combat, heal_at) = self.disconnected.remove(&character.id).unwrap_or_default();
        self.players.insert(
            conn,
            Player {
                id: format!("p{}", character.id),
                display: if character.gm {
                    format!("[GM] {}", character.name)
                } else {
                    character.name.clone()
                },
                viewport: Viewport::new(1440, 900),
                character,
                tellers: Vec::new(),
                banking: None,
                facing: Tile::new(0, -1),
                plan: Plan::default(),
                step_at: 0,
                running: false,
                save,
                position_dirty: false,
                needs_state: true,
                combat,
                heal_at,
            },
        );
        self.actors_changed = true;
    }

    pub fn leave(&mut self, conn: u64) -> Option<Character> {
        let player = self.players.remove(&conn)?;
        if player.combat.active(self.now) || player.heal_at > self.now {
            self.disconnected
                .insert(player.character.id, (player.combat, player.heal_at));
        }
        self.views.remove(&conn);
        self.actors_changed = true;
        Some(player.character)
    }

    pub fn input(&mut self, conn: u64, input: Input) {
        let Some(player) = self.players.get(&conn) else {
            return;
        };
        match input {
            Input::Chop { x, z, .. }
            | Input::Station { x, z, .. }
            | Input::Gather { x, z }
            | Input::Take { x, z }
            | Input::Pickup { x, z, .. }
                if !player.sees(&self.grid, Tile::new(x, z)) =>
            {
                self.line(conn, "error", "Choose a target within sight.");
            }
            Input::Viewport { width, height } => {
                if width > 0 && height > 0 {
                    self.players.get_mut(&conn).unwrap().viewport = Viewport::new(width, height);
                }
            }
            Input::Trade {
                id,
                item,
                buy,
                count,
            } => self.trade(conn, &id, &item, buy, count),
            Input::Bank { revision, action } => self.bank_transfer(conn, revision, action),
            Input::CloseBank => self.players.get_mut(&conn).unwrap().banking = None,
            Input::Station { x, z, .. } if self.grid.tellers.contains(&Tile::new(x, z)) => {
                self.open_bank(conn, Tile::new(x, z))
            }
            Input::Station { x, z, run } => {
                self.request_job(conn, Tile::new(x, z), Work::Station, run)
            }
            Input::Craft {
                item,
                at,
                materials,
                all,
            } => self.craft_selected(conn, &item, at, materials, all),
            Input::Place { item, x, z } => self.place(conn, &item, Tile::new(x, z)),
            Input::Gather { x, z } => self.gather(conn, Tile::new(x, z)),
            Input::Shear { id } => self.shear(conn, &id),
            Input::Skin { id } => self.skin(conn, id),
            Input::Use { item } => self.use_item(conn, &item),
            Input::Give { to, item, count } => self.give(conn, &to, &item, count),
            Input::Drop { item, count } => self.drop_item(conn, &item, count),
            Input::Take { x, z } => self.take_item(conn, Tile::new(x, z)),
            Input::Recover => self.recover(conn),
            Input::Attack { id } => self.attack(conn, &id),
            Input::Find { x, z, run } => self.request_job(conn, Tile::new(x, z), Work::Find, run),
            Input::Pickup { x, z, run, equip } => {
                self.request_job(conn, Tile::new(x, z), Work::Pickup { equip }, run)
            }
            Input::Equip { equipped } => self.equip(conn, equipped),
            Input::Chop { x, z, run } => self.request_job(conn, Tile::new(x, z), Work::Chop, run),
            Input::Move { x, z, run } => self.move_to(conn, Tile::new(x, z), run),
            Input::Step { dx, dz, run } => self.step(conn, dx, dz, run),
            Input::Stairs { run } => self.stairs(conn, None, run),
            Input::Door { x, z, open, run } => self.request_door(conn, Tile::new(x, z), open, run),
            Input::Stop => {
                if player.plan.key_at != Some(self.now) || player.step_at > self.now + 1 {
                    self.plan(conn, Plan::default());
                }
            }
            Input::Training { field, mode } => self.set_training(conn, field, mode),
            Input::Targets => self.gm_targets(conn),
            Input::AddCoins { target, amount } => self.gm_add_coins(conn, target, amount),
            Input::Teleport { x, z } => self.gm_teleport(conn, Tile::new(x, z)),
            Input::Set {
                target,
                field,
                value,
            } => self.gm_set(conn, target, &field, value),
            Input::Command { text } => self.command(conn, &text),
        }
    }

    fn recall(&mut self, conn: u64) {
        if self.players[&conn].combat.active(self.now) {
            self.line(conn, "error", "You cannot recall during combat.");
            return;
        }
        self.relocate(conn, self.entry(conn));
        self.send(
            conn,
            json!({
                "type": "line",
                "kind": "system",
                "sound": "recall",
                "text": format!("You recall to {}.", self.grid.name)
            }),
        );
    }

    fn relocate(&mut self, conn: u64, tile: Tile) {
        let p = self.players.get_mut(&conn).unwrap();
        self.actors_changed = true;
        p.character.tile = tile;
        p.plan = Plan::default();
        p.step_at = 0;
        p.running = false;
        p.save = true;
    }

    fn plan(&mut self, conn: u64, plan: Plan) {
        let player = self.players.get_mut(&conn).unwrap();
        self.actors_changed |= player.plan.swing.is_some();
        player.needs_state |= player.plan.goal(&self.residents) != plan.goal(&self.residents)
            || player.plan.path.front() != plan.path.front()
            || player.plan.running != plan.running
            || player.plan.activity != plan.activity
            || player.plan.hunt != plan.hunt;
        player.plan = plan;
    }

    fn step(&mut self, conn: u64, dx: i16, dz: i16, run: bool) {
        let from = self.players[&conn].position();
        let next = self.grid.step(from, dx, dz);
        self.plan(
            conn,
            Plan {
                path: next.into_iter().collect(),
                running: run,
                key_at: Some(self.now),
                ..Plan::default()
            },
        );
    }

    fn move_to(&mut self, conn: u64, to: Tile, running: bool) {
        let from = self.players[&conn].position();
        let destination = if from.floor == 1 && self.grid.room(from).is_some_and(|d| d.interior(to))
        {
            to.on(1)
        } else {
            to
        };
        self.go(conn, destination, running);
    }

    fn stairs(&mut self, conn: u64, up: Option<bool>, running: bool) {
        let from = self.players[&conn].position();
        let Some([bottom, top]) = self.grid.room(from).and_then(|d| d.stairs) else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "There are no stairs here.");
            return;
        };
        let destination = if up.unwrap_or(from.floor == 0) {
            top
        } else {
            bottom
        };
        if destination.floor == from.floor && !self.grid.tread(from) {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "You are already on that floor.");
            return;
        }
        self.go(conn, destination, running);
    }

    fn go(&mut self, conn: u64, to: Tile, running: bool) {
        let from = self.players[&conn].position();
        let route = self.arrival(conn, to).and_then(|tile| {
            if tile == to {
                self.grid.route(from, to)
            } else {
                self.grid
                    .approach(from, to, tile.distance(to), |t| self.available(conn, to, t))
            }
        });
        let Some(path) = route else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "You cannot reach that spot.");
            return;
        };
        self.plan(
            conn,
            Plan {
                path,
                running,
                ..Plan::default()
            },
        );
    }

    fn advance(&mut self, conn: u64) {
        let p = &self.players[&conn];
        let Some(&next) = p.plan.path.front() else {
            return;
        };
        if !self.grid.can_step(p.position(), next)
            || self.grid.occupied(next)
            || (p.plan.path.len() == 1 && self.taken(conn, next))
        {
            if let Some(i) = p.plan.hunt {
                self.chase(conn, i);
            } else if let Some(i) = p.plan.talk {
                self.approach(conn, i);
            } else if let Some((door, open)) = p.plan.door {
                self.request_door(conn, door.center, open, p.plan.running);
            } else if let Some(job) = p.plan.job {
                self.request_job(conn, job.target, job.work, p.plan.running);
            } else if p.plan.key_at.is_some() {
                self.plan(conn, Plan::default());
            } else {
                self.go(conn, *p.plan.path.back().unwrap(), p.plan.running);
            }
        }
        let p = self.players.get_mut(&conn).unwrap();
        let before = p.position();
        p.advance(self.now);
        self.actors_changed |= before != p.position();
        if p.plan.path.is_empty() {
            if let Some(i) = p.plan.talk.take() {
                self.speak(conn, i);
            } else if let Some((door, open)) = p.plan.door.take() {
                self.use_door(conn, door, open);
            }
        }
    }

    pub fn tick(&mut self) -> Vec<Output> {
        self.now += 1;
        if self.now.is_multiple_of(40) {
            self.speech.retain(|_, until| *until > self.now);
            self.disconnected
                .retain(|_, (combat, heal)| combat.active(self.now) || *heal > self.now);
        }
        let moving: Vec<_> = self
            .players
            .iter()
            .filter(|(_, p)| self.now >= p.step_at && !p.plan.path.is_empty())
            .map(|(&id, _)| id)
            .collect();
        for conn in moving {
            self.advance(conn);
        }
        self.harvest();
        self.fight();
        self.update_tellers();
        self.wander();
        let mut output = Vec::new();
        if self.actors_changed
            || !self.ground.changed.is_empty()
            || !self.ground.changed_doors.is_empty()
            || self.players.values().any(|p| p.needs_state)
        {
            self.snapshot(&mut output);
            self.ground.slain.clear();
            self.ground.changed.clear();
            self.ground.changed_doors.clear();
            self.actors_changed = false;
        }
        for p in self.players.values_mut() {
            p.needs_state = false;
            if std::mem::take(&mut p.save) {
                p.position_dirty = false;
                output.push(Output::Save(p.character.clone()));
            }
        }
        output.append(&mut self.out);
        output
    }

    pub fn take_position_changes(&mut self) -> impl Iterator<Item = (i64, Tile)> {
        self.players
            .values_mut()
            .filter(|p| p.position_dirty)
            .map(|p| {
                p.position_dirty = false;
                (p.character.id, p.character.tile)
            })
    }

    fn snapshot(&mut self, output: &mut Vec<Output>) {
        if self.players.is_empty() {
            self.actors = snapshot::Actors::default();
            return;
        }
        let players = self.players.values().map(|p| Actor {
            id: &p.id,
            name: &p.display,
            kind: None,
            look: p.character.look,
            tile: p.position(),
            dx: p.facing.x,
            dz: p.facing.z,
            running: p.running && self.now < p.step_at,
            step_ms: p.step_at.saturating_sub(self.now) * TICK_MS,
            axe: p.character.axe(),
            swing: p.plan.swing,
            gear: p.character.gear.appearance(),
            vitals: None,
            strike: p.combat.strike,
        });
        let residents = self
            .residents
            .iter()
            .filter(|r| r.alive())
            .map(|r| r.actor(&self.grid.spawns[r.group], self.now));
        let actors =
            self.actors
                .capture(self.now, players.chain(residents), &self.grid, &self.ground);
        for (&conn, p) in &self.players {
            let view = self.views.entry(conn).or_default();
            if let Some(frame) = view.encode(
                self.now,
                p,
                &actors,
                &self.ground,
                &self.grid,
                p.plan.goal(&self.residents),
            ) {
                output.push(Output::Send(conn, frame));
            }
        }
    }

    fn send(&mut self, conn: u64, payload: Value) {
        self.out.push(Output::Send(conn, payload.to_string()));
    }

    fn line(&mut self, conn: u64, kind: &str, text: impl AsRef<str>) {
        self.send(
            conn,
            json!({"type":"line","kind":kind,"text":text.as_ref()}),
        );
    }
}

#[cfg(test)]
pub mod simulation;
