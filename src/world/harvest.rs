use super::crafting::{Campfire, Pile};
use super::{Activity, Grid, Plan, TICK_MS, Tile, World};
use serde::Serialize;
use std::collections::VecDeque;

const SWING_TICKS: u64 = 900 / TICK_MS;
const THREE_SWING_TICKS: u64 = 2 * SWING_TICKS + 550 / TICK_MS;
const AXE_RETURN: u64 = 60_000 / TICK_MS;
const REGROWTH: u64 = 3_600_000 / TICK_MS;
const EQUIPPED: &str = "Axe equipped.";

#[derive(Clone, Copy, PartialEq, Serialize)]
pub(super) struct Swing {
    #[serde(flatten)]
    target: Tile,
    hit: u8,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    skinning: bool,
    #[serde(skip)]
    next: u64,
}

impl Swing {
    pub fn shear(target: Tile, next: u64) -> Self {
        Self {
            target,
            hit: 1,
            skinning: false,
            next,
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Work {
    Gather,
    Station,
    Shear(usize),
    Craft(super::crafting::Order),
    Take,
    Recover,
    Find,
    Pickup { equip: bool },
    Chop,
    Mine,
    Skin(u64),
}

#[derive(Clone, Copy)]
pub(super) struct Job {
    pub target: Tile,
    pub work: Work,
}

#[derive(Default)]
pub(super) struct Ground {
    pub resources: super::gathering::Resources,
    pub axes: Vec<Tile>,
    pub stumps: Vec<Tile>,
    pub drops: Vec<Pile>,
    pub campfires: Vec<Campfire>,
    pub slain: Vec<String>,
    pub changed: Vec<Tile>,
    pub changed_doors: Vec<Tile>,
    pub depleted: Vec<Tile>,
    pub renewals: VecDeque<(u64, Tile)>,
    returns: VecDeque<(u64, Tile)>,
    regrowth: VecDeque<(u64, Tile)>,
}

impl Ground {
    pub fn new(grid: &Grid) -> Self {
        Self {
            axes: grid.axes.clone(),
            ..Self::default()
        }
    }

    pub fn fell(&mut self, tile: Tile, now: u64) {
        self.stumps.push(tile);
        self.regrowth.push_back((now + REGROWTH, tile));
        self.changed.push(tile);
    }

    fn replenish(&mut self, now: u64) {
        let mut active = |tile, expires| {
            if expires <= now {
                self.changed.push(tile);
            }
            expires > now
        };
        self.resources
            .corpses
            .retain(|body| active(body.tile, body.expires));
        self.drops.retain(|drop| active(drop.tile, drop.expires));
        self.campfires
            .retain(|fire| active(fire.tile, fire.expires));
        while let Some((_, tile)) = self.renewals.pop_front_if(|(at, _)| *at <= now) {
            self.depleted.retain(|t| *t != tile);
            self.changed.push(tile);
        }
        while let Some((_, tile)) = self.returns.pop_front_if(|(at, _)| *at <= now) {
            self.axes.push(tile);
            self.changed.push(tile);
        }
        while let Some((_, tile)) = self.regrowth.pop_front_if(|(at, _)| *at <= now) {
            self.stumps.retain(|&stump| stump != tile);
            self.changed.push(tile);
        }
    }
}

impl World {
    pub(super) fn equip(&mut self, conn: u64, equipped: bool) {
        let p = &self.players[&conn];
        if p.character.axe() == equipped {
            return;
        }
        if equipped && p.character.inventory.axes == 0 {
            self.line(conn, "error", "No axe in your backpack.");
            return;
        }
        let selected = p.character.inventory.lots.get("axes").and_then(|group| {
            let first = group.first()?;
            group
                .iter()
                .all(|piece| piece.condition == first.condition && piece.grade == first.grade)
                .then(|| first.key.clone())
        });
        if equipped && selected.is_none() {
            return self.line(conn, "error", "Choose an axe in your backpack.");
        }
        if p.plan.job.is_some_and(|job| job.work.gathering()) {
            self.plan(conn, Plan::default());
        }
        let p = self.players.get_mut(&conn).unwrap();
        p.save = true;
        self.actors_changed = true;
        if equipped {
            p.character.stow();
            p.character.gear.weapon = p.character.inventory.take(&selected.unwrap(), 1);
            self.line(conn, "system", EQUIPPED);
        } else {
            p.character.stow();
            self.line(conn, "system", "You put the axe in your backpack.");
        }
    }

    pub(super) fn chop_nearby(&mut self, conn: u64) {
        let player = &self.players[&conn];
        let target = self
            .grid
            .trees
            .iter()
            .filter(|t| player.sees(&self.grid, **t) && !self.ground.stumps.contains(t))
            .min_by_key(|t| player.position().distance(**t));
        if let Some(&tile) = target {
            self.request_job(conn, tile, Work::Chop, true);
        } else {
            self.line(conn, "error", "There are no trees nearby.");
        }
    }

    pub(super) fn nearest_axe(&mut self, conn: u64, work: Work, within_sight: bool) {
        let player = &self.players[&conn];
        let from = player.position().on(0);
        let target = self
            .ground
            .axes
            .iter()
            .filter(|t| !within_sight || player.sees(&self.grid, **t))
            .min_by_key(|t| from.distance(**t));
        if let Some(&tile) = target {
            self.request_job(conn, tile, work, true);
        } else if !self.ground.axes.is_empty() {
            self.line(conn, "error", "No axe within sight. Try ‘find axe’.");
        } else if self.grid.axes.is_empty() {
            self.line(
                conn,
                "error",
                "There are no loose axes here. Traders sell them.",
            );
        } else {
            self.line(conn, "error", "All axes have been taken.");
        }
    }

    pub(super) fn request_job(&mut self, conn: u64, target: Tile, work: Work, running: bool) {
        let p = &self.players[&conn];
        let from = p.position();
        if work.gathering() && p.plan.swing.is_some() {
            return;
        }
        if let Some(reason) = self.unavailable(conn, work, target) {
            return self.line(conn, "error", reason);
        }
        if matches!(work, Work::Find | Work::Pickup { .. }) && !self.ground.axes.contains(&target) {
            self.line(conn, "error", "That axe is gone.");
            return;
        }
        if p.plan.swing.is_some_and(|s| s.target == target) {
            return;
        }
        let reachable = |tile: Tile| {
            self.grid.within_reach(tile, target)
                && (!matches!(work, Work::Shear(_)) || self.grid.can_step(tile, target))
                && (tile != target || !matches!(work, Work::Skin(_) | Work::Station))
                && !self.taken(conn, tile)
        };
        let Some(mut path) = self.grid.approach(from, target, 1, reachable) else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "You cannot get close enough.");
            return;
        };
        let beside = |tile: Tile| tile.x - target.x != tile.z - target.z;
        if matches!(work, Work::Find | Work::Chop)
            && !beside(path.back().copied().unwrap_or(from))
            && let Some(clear) = self
                .grid
                .approach(from, target, 1, |tile| beside(tile) && reachable(tile))
        {
            path = clear;
        }
        self.plan(
            conn,
            Plan {
                path,
                running,
                job: Some(Job { target, work }),
                ..Plan::default()
            },
        );
    }

    fn work(&mut self, conn: u64, job: Job) {
        let Job { target, work } = job;
        let timing = match work {
            Work::Station => {
                self.plan(conn, Plan::default());
                self.send(conn, serde_json::json!({"type":"station","at":target}));
                return;
            }
            Work::Craft(..) | Work::Gather | Work::Shear(_) => {
                return self.workshop(conn, job, super::draw);
            }
            Work::Chop => Some(("Chopping wood", THREE_SWING_TICKS)),
            Work::Mine => Some(("Mining", THREE_SWING_TICKS)),
            Work::Skin(_) => Some(("Skinning", 2000 / TICK_MS)),
            Work::Take | Work::Recover => {
                if work == Work::Take {
                    self.take_pile(conn, target)
                } else {
                    self.reclaim(conn)
                }
                self.plan(conn, Plan::default());
                return;
            }
            Work::Find | Work::Pickup { .. } => None,
        };
        let p = self.players.get_mut(&conn).unwrap();
        let from = p.position();
        if let Some((label, duration)) = timing {
            if from.distance(target) != 1 {
                self.plan(conn, Plan::default());
                return self.line(conn, "error", "You cannot reach that.");
            }
            if p.plan.activity.is_some_and(|a| self.now >= a.end) {
                return self.collect(conn, job, super::draw);
            }
            let activity = p.plan.activity.get_or_insert(Activity {
                label,
                start: self.now,
                end: self.now + duration,
                batch: None,
            });
            let skinning = matches!(work, Work::Skin(_));
            p.facing = Tile::new(target.x - from.x, target.z - from.z);
            p.plan.swing = Some(Swing {
                target,
                hit: p.plan.swing.map_or(1, |s| s.hit + 1),
                skinning,
                next: if skinning {
                    activity.end
                } else {
                    self.now + SWING_TICKS
                },
            });
            self.actors_changed = true;
            return;
        } else if let Work::Pickup { equip } = work {
            self.ground.axes.retain(|&tile| tile != target);
            self.ground
                .returns
                .push_back((self.now + AXE_RETURN, target));
            p.save = true;
            p.needs_state = true;
            if equip && !p.character.axe() {
                self.actors_changed = true;
                p.character.stow();
                p.character.gear.weapon = Some(super::Lot::piece("axes", None));
                self.line(conn, "system", EQUIPPED);
            } else {
                p.character.inventory.add("axes", 1);
                self.line(conn, "system", "Axe added to your backpack.");
            }
        } else {
            p.plan.job = None;
            return;
        }
        self.ground.changed.push(target);
        self.plan(conn, Plan::default());
    }

    pub(super) fn harvest(&mut self) {
        self.ground.replenish(self.now);
        let jobs: Vec<_> = self
            .players
            .iter()
            .filter_map(|(&id, p)| Some((id, p.plan.job?)))
            .collect();
        for (conn, job) in jobs {
            let p = &self.players[&conn];
            let missing = match job.work {
                Work::Gather if self.ground.depleted.contains(&job.target) => {
                    Some("Someone else gathered that resource.")
                }
                Work::Take if !self.ground.drops.iter().any(|d| d.tile == job.target) => {
                    Some("That item is gone.")
                }
                Work::Find | Work::Pickup { .. } if !self.ground.axes.contains(&job.target) => {
                    Some("Someone else picked up that axe.")
                }
                _ => self.unavailable(conn, job.work, job.target),
            };
            if let Some(reason) = missing {
                self.plan(conn, Plan::default());
                self.line(conn, "error", reason);
            } else if let Work::Shear(i) = job.work
                && self.residents[i].tile != job.target
            {
                self.request_job(conn, self.residents[i].tile, job.work, true);
            } else if p.plan.path.is_empty()
                && self.now >= p.step_at
                && (p.plan.activity.is_none_or(|a| self.now >= a.end)
                    || p.plan.swing.is_some_and(|s| self.now >= s.next))
            {
                self.work(conn, job);
            }
        }
    }
}

#[test]
fn smith_patrol_never_blocks_the_route_from_the_mountain_to_the_anvil() {
    let mut world =
        World::parse(serde_json::from_str(include_str!("../../data/world.json")).unwrap()).unwrap();
    let anvil = *world
        .grid
        .sites
        .iter()
        .find(|(_, kind)| **kind == "anvil")
        .unwrap()
        .0;
    let forge = world.grid.room(anvil).unwrap();
    let mine = world
        .grid
        .bounds()
        .tiles(0)
        .filter(|&t| world.grid.outdoors(t) && world.grid.mountain_face(t.offset(1, 0)))
        .min_by_key(|t| t.distance(forge.outside))
        .unwrap();
    world.grid.set_door(forge, true);
    let smith = world
        .residents
        .iter()
        .position(|r| world.grid.spawns[r.group].name == "Otis the Smith")
        .unwrap();
    let patrol = world.grid.spawns[world.residents[smith].group].range;
    let mut checked = 0;
    for tile in patrol.tiles(0) {
        if !world.grid.outdoors(tile) || !world.grid.roaming_tile(tile) {
            continue;
        }
        world.grid.move_resident(world.residents[smith].tile, tile);
        world.residents[smith].tile = tile;
        checked += 1;
        let path = world
            .grid
            .route(mine, forge.inside)
            .unwrap_or_else(|| panic!("Smith at {tile:?} blocks forge access from {mine:?}"));
        assert!(path.contains(&forge.threshold));
        assert!(
            world
                .grid
                .approach(forge.inside, anvil, 1, |tile| {
                    world.grid.within_reach(tile, anvil) && !world.grid.occupied(tile)
                })
                .is_some(),
            "Smith at {tile:?} blocks the anvil"
        );
    }
    assert!(checked > 0);
}
