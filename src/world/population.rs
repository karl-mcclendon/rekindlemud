use super::{
    Actor, Gear, Grid, Look, RUN_TICKS, TICK_MS, Tile, Vitals, WALK_TICKS, World, combat::Combat,
    market::Shop,
};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Rect {
    pub x: i16,
    pub z: i16,
    pub w: i16,
    pub h: i16,
}

impl Rect {
    pub fn contains(self, t: Tile) -> bool {
        (self.x..self.x + self.w).contains(&t.x) && (self.z..self.z + self.h).contains(&t.z)
    }

    pub fn encloses(self, other: Self) -> bool {
        other.w > 0
            && other.h > 0
            && other.x >= self.x
            && other.z >= self.z
            && other
                .x
                .checked_add(other.w)
                .is_some_and(|end| end <= self.x + self.w)
            && other
                .z
                .checked_add(other.h)
                .is_some_and(|end| end <= self.z + self.h)
    }

    pub fn tiles(self, offset: usize) -> impl Iterator<Item = Tile> {
        let width = self.w as usize;
        let len = width * self.h as usize;
        (0..len).map(move |n| {
            let i = (n + offset) % len;
            Tile::new(self.x + (i % width) as i16, self.z + (i / width) as i16)
        })
    }
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(super) enum Species {
    Villager,
    Deer,
    Sheep,
    Wolf,
    Boar,
    Bear,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Spawn {
    pub kind: Species,
    pub name: String,
    pub count: usize,
    pub area: Rect,
    pub range: Rect,
}

impl Spawn {
    pub fn validate(&self, bounds: Rect) -> Result<()> {
        ensure!(
            self.name == self.name.trim()
                && (1..=40).contains(&self.name.chars().count())
                && !self.name.bytes().any(|b| b.is_ascii_control()),
            "Spawn names must have 1 to 40 characters without controls or surrounding whitespace"
        );
        ensure!(
            (1..=12).contains(&self.count) && (self.kind != Species::Villager || self.count == 1),
            "Invalid count for {}",
            self.name
        );
        ensure!(
            bounds.encloses(self.range) && self.range.encloses(self.area),
            "The range of {} must be in bounds and contain its spawn area",
            self.name
        );
        Ok(())
    }

    pub fn display(&self) -> &str {
        match self.kind {
            Species::Villager => &self.name,
            Species::Deer => "Deer",
            Species::Sheep => "Sheep",
            Species::Wolf => "Wolf",
            Species::Boar => "Boar",
            Species::Bear => "Bear",
        }
    }
}

pub(super) struct Resident {
    pub id: String,
    pub group: usize,
    pub tile: Tile,
    pub shop: Option<Shop>,
    pub hp: u16,
    pub fleece_at: u64,
    pub combat: Combat,
    pub target: Option<i64>,
    next_at: u64,
    pub facing: Tile,
    look: Look,
    pub step_at: u64,
    stride: u64,
    remaining: u32,
    seed: u32,
}

impl Resident {
    pub fn new(index: usize, group: usize, tile: Tile, spawn: &Spawn) -> Self {
        let hash = spawn
            .name
            .bytes()
            .fold(0u32, |h, b| h.wrapping_mul(31).wrapping_add(u32::from(b)));
        let seed = hash.wrapping_add(index as u32);
        let hairstyle = hash / 30 % 3;
        Self {
            id: format!("n{}", index + 1),
            group,
            tile,
            shop: if spawn.kind == Species::Villager {
                match spawn
                    .name
                    .split_whitespace()
                    .last()
                    .unwrap_or_default()
                    .to_ascii_lowercase()
                    .as_str()
                {
                    "trader" | "merchant" => Some(Shop::General),
                    "tanner" => Some(Shop::Tanner),
                    _ => None,
                }
            } else {
                None
            },
            hp: spawn.kind.max_hp(),
            fleece_at: 0,
            combat: Combat::default(),
            target: None,
            next_at: 12 + u64::from(seed % 72),
            facing: match spawn.kind {
                Species::Villager => [Tile::new(0, 1), Tile::new(1, 1), Tile::new(1, 0)][index % 3],
                _ if index.is_multiple_of(2) => Tile::new(1, 0),
                _ => Tile::new(0, 1),
            },
            look: Look {
                cloak: (hash % 6) as u8,
                skin: (hash / 6 % 5) as u8,
                style: u8::from(hairstyle == 2),
                hood: hairstyle == 0,
                ..Look::default()
            },
            step_at: 0,
            stride: match spawn.kind {
                Species::Villager => WALK_TICKS,
                Species::Deer => 7,
                Species::Sheep => 12,
                Species::Wolf => 6,
                Species::Boar => 9,
                Species::Bear => 10,
            },
            remaining: 0,
            seed,
        }
    }

    pub fn alive(&self) -> bool {
        self.hp > 0
    }

    pub fn actor<'a>(&'a self, spawn: &'a Spawn, now: u64) -> Actor<'a> {
        Actor {
            id: &self.id,
            name: spawn.display(),
            kind: Some(spawn.kind),
            look: self.look,
            tile: self.tile,
            dx: self.facing.x,
            dz: self.facing.z,
            running: self.target.is_some() && now < self.step_at,
            step_ms: self.step_at.saturating_sub(now) * TICK_MS,
            axe: false,
            swing: None,
            gear: Gear::default(),
            vitals: (spawn.kind != Species::Villager).then_some(Vitals {
                hp: self.hp,
                max_hp: spawn.kind.max_hp(),
                shorn: self.fleece_at > now,
            }),
            strike: self.combat.strike,
        }
    }

    pub fn greet(&mut self, listener: Tile, now: u64) {
        self.facing = Tile::new(listener.x - self.tile.x, listener.z - self.tile.z);
        self.pause(now);
    }

    pub fn pause(&mut self, now: u64) {
        self.remaining = 0;
        self.next_at = now
            + if self.shop.is_some() {
                60_000 / TICK_MS
            } else {
                160
            };
    }

    fn random(&mut self, upper: u32) -> u32 {
        self.seed = self.seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.seed >> 8) % upper
    }

    pub fn advance(&mut self, now: u64, next: Tile) {
        self.facing = Tile::new(next.x - self.tile.x, next.z - self.tile.z);
        self.tile = next;
        self.step_at = now
            + if self.target.is_some() {
                RUN_TICKS + 2
            } else {
                self.stride
            };
        self.next_at = self.step_at;
    }

    fn walk(&mut self, grid: &Grid, now: u64, free: impl Fn(Tile) -> bool) -> Option<Tile> {
        let range = grid.spawns[self.group].range;
        let forward = self.tile.offset(self.facing.x, self.facing.z);
        let continuing = self.remaining > 0;
        let mut choice = None;
        for (index, tile) in grid
            .neighbors(self.tile)
            .filter(|&t| !continuing || t == forward)
            .filter(|&t| {
                range.contains(t)
                    && t != grid.spawn
                    && grid.roaming_tile(t)
                    && !grid.occupied(t)
                    && free(t)
            })
            .enumerate()
        {
            if self.random(index as u32 + 1) == 0 {
                choice = Some(tile);
            }
        }
        if let Some(next) = choice {
            if self.remaining == 0 {
                self.remaining = 1 + self.random(5);
            }
            self.remaining -= 1;
            self.advance(now, next);
        } else {
            self.remaining = 0;
        }
        if self.remaining == 0 {
            self.next_at = self.step_at.max(now) + 35 + u64::from(self.random(110));
        }
        choice
    }
}

impl World {
    pub(super) fn wander(&mut self) {
        for i in 0..self.residents.len() {
            if self.residents[i].fleece_at == self.now {
                self.actors_changed = true;
            }
            if self.wildlife(i) {
                continue;
            }
            let resident = &mut self.residents[i];
            if self.now < resident.next_at
                || self.players.values().any(|p| {
                    p.plan.talk == Some(i)
                        || p.plan.activity.is_some()
                            && p.plan.job.is_some_and(|j| j.work == super::Work::Shear(i))
                })
            {
                continue;
            }
            let from = resident.tile;
            if let Some(to) = resident.walk(&self.grid, self.now, |tile| {
                !self.players.values().any(|p| {
                    p.position() == tile
                        || p.plan.path.front() == Some(&tile)
                        || p.plan.path.back() == Some(&tile)
                })
            }) {
                self.grid.move_resident(from, to);
                self.actors_changed = true;
            }
        }
    }
}
