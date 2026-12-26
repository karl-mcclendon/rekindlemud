use super::{
    Activity, Actor, Equipment, Gear, Goal, Grid, Ground, Inventory, Lot, Player, Stats, Swing,
    TICK_MS, Tile, Vitals, crafting::Pile, gathering::Corpse,
};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, btree_map::Entry};

const CELL: f64 = 32.0;
const ACROSS: f64 = 40.0;
const DOWN: f64 = 24.0;
const RETAIN: f64 = 2.0;

#[derive(Clone, Copy)]
struct Projected {
    across: f64,
    down: f64,
}

impl Projected {
    fn new(grid: &Grid, tile: Tile) -> Self {
        Self {
            across: f64::from(tile.x - tile.z),
            down: f64::from(tile.x + tile.z) - std::f64::consts::SQRT_2 * grid.elevation(tile),
        }
    }

    fn cell(self) -> (i16, i16) {
        (bucket(self.across), bucket(self.down))
    }

    fn contains(self, other: Self, known: bool) -> bool {
        let extra = if known { RETAIN } else { 0.0 };
        (self.across - other.across).abs() <= ACROSS + extra
            && (self.down - other.down).abs() <= DOWN + extra
    }
}

fn bucket(value: f64) -> i16 {
    (value / CELL).floor() as i16
}

#[derive(Default)]
struct Sector<'a> {
    actors: Vec<usize>,
    actors_changed: bool,
    ground_changed: bool,
    corpses: Vec<&'a Corpse>,
    drops: Vec<&'a Pile>,
    campfires: Vec<&'a Tile>,
    depleted: Vec<&'a Tile>,
    axes: Vec<&'a Tile>,
    stumps: Vec<&'a Tile>,
}

#[derive(Clone, Copy, PartialEq, Serialize)]
struct NextStep {
    #[serde(flatten)]
    tile: Tile,
    running: bool,
    step_ms: u64,
}

fn next_step(player: &Player, grid: &Grid, tick: u64) -> Option<NextStep> {
    let tile = *player.plan.path.front()?;
    let from = player.position();
    if tick >= player.step_at
        || tile.floor != from.floor
        || !grid.can_step(from, tile)
        || grid.occupied(tile)
        || grid
            .doors
            .iter()
            .any(|door| door.contains(from) != door.contains(tile))
    {
        return None;
    }
    Some(NextStep {
        tile,
        running: player.plan.running,
        step_ms: player.plan.step_ticks() * TICK_MS,
    })
}

#[derive(Serialize)]
struct State<'a> {
    #[serde(rename = "type")]
    kind: &'static str,
    tick: u64,
    me: &'a str,
    actors: Vec<&'a Actor<'a>>,
    training: &'a super::Training,
    stats: &'a Stats,
    skills: BTreeMap<&'a str, f32>,
    skill_cap: u16,
    area: &'a str,
    goal: Option<Goal>,
    next_step: Option<NextStep>,
    inventory: &'a Inventory,
    lots: &'a BTreeMap<String, Vec<Lot>>,
    worn: &'a Equipment,
    coins: u32,
    vitals: Vitals,
    stamina: u16,
    max_stamina: u16,
    activity: Option<Activity>,
    hunting: bool,
    grave: Option<Tile>,
    corpses: Vec<&'a Corpse>,
    drops: Vec<&'a Pile>,
    campfires: Vec<&'a Tile>,
    depleted: Vec<&'a Tile>,
    axes: Vec<&'a Tile>,
    stumps: Vec<&'a Tile>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    doors: Vec<&'a Tile>,
}

#[derive(Serialize)]
struct Movement<'a>(&'a str, i16, i16, u8, i16, i16, u64, bool);

#[derive(Serialize)]
struct Effect<'a>(&'a str, Gear, Option<Vitals>, u64);

#[derive(Serialize)]
struct Delta<'a> {
    #[serde(rename = "type")]
    kind: &'static str,
    base: u64,
    tick: u64,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    added: Vec<&'a Actor<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    removed: Vec<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    slain: Vec<&'a str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    moves: Vec<Movement<'a>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    hands: Vec<(&'a str, bool, Option<Swing>)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    inventory: Option<&'a Inventory>,
    #[serde(skip_serializing_if = "Option::is_none")]
    lots: Option<&'a BTreeMap<String, Vec<Lot>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    worn: Option<&'a Equipment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    coins: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stats: Option<Stats>,
    #[serde(skip_serializing_if = "Option::is_none")]
    training: Option<&'a super::Training>,
    #[serde(skip_serializing_if = "Option::is_none")]
    skills: Option<BTreeMap<&'a str, f32>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    effects: Vec<Effect<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    vitals: Option<Vitals>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stamina: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_stamina: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activity: Option<Option<Activity>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hunting: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    grave: Option<Option<Tile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    goal: Option<Option<Goal>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    next_step: Option<Option<NextStep>>,
    #[serde(flatten)]
    ground: GroundDelta<'a>,
}

#[derive(Serialize)]
struct Patch<T> {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    put: Vec<T>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    remove: Vec<Tile>,
}

fn initial<T>(patch: Option<Patch<T>>) -> Vec<T> {
    patch.map(|p| p.put).unwrap_or_default()
}

#[derive(Default, Serialize)]
struct GroundDelta<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    corpses: Option<Vec<&'a Corpse>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    drops: Option<Patch<&'a Pile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    campfires: Option<Patch<&'a Tile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    depleted: Option<Patch<&'a Tile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    axes: Option<Patch<&'a Tile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stumps: Option<Patch<&'a Tile>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    doors: Option<Patch<&'a Tile>>,
}

impl GroundDelta<'_> {
    fn is_empty(&self) -> bool {
        self.corpses.is_none()
            && self.drops.is_none()
            && self.campfires.is_none()
            && self.depleted.is_none()
            && self.axes.is_none()
            && self.stumps.is_none()
            && self.doors.is_none()
    }
}

type Layer<T> = BTreeMap<Tile, (u64, T)>;

fn patch<'a, T: Clone>(
    layer: &mut Layer<T>,
    tick: u64,
    items: impl Iterator<Item = &'a T>,
    at: impl Fn(&T) -> Tile,
    same: impl Fn(&T, &T) -> bool,
) -> Option<Patch<&'a T>> {
    let mut put = Vec::new();
    let mut remove = Vec::new();
    let mut visible = 0;
    for item in items {
        let tile = at(item);
        visible += 1;
        match layer.entry(tile) {
            Entry::Occupied(mut entry) => {
                let (seen, old) = entry.get_mut();
                *seen = tick;
                if same(old, item) {
                    continue;
                }
                old.clone_from(item);
            }
            Entry::Vacant(entry) => {
                entry.insert((tick, item.clone()));
            }
        }
        put.push(item);
    }
    if layer.len() > visible {
        layer.retain(|tile, (seen, _)| {
            if *seen != tick {
                remove.push(tile.on(0));
            }
            *seen == tick
        });
    }
    (!put.is_empty() || !remove.is_empty()).then_some(Patch { put, remove })
}

fn tiles<'a>(
    layer: &mut Layer<Tile>,
    tick: u64,
    items: impl Iterator<Item = &'a Tile>,
) -> Option<Patch<&'a Tile>> {
    patch(layer, tick, items, |tile| *tile, |_, _| true)
}

#[derive(Clone, Copy)]
struct Seen {
    tick: u64,
    pose: (Tile, i16, i16),
    hands: (bool, Option<Swing>),
    effect: (Gear, Option<Vitals>, u64),
}

#[derive(Default)]
pub(super) struct Actors(HashMap<String, Seen>);

struct Update<'a> {
    actor: Actor<'a>,
    projected: Projected,
    moved: bool,
    equipped: bool,
    effect: bool,
}

#[derive(Default)]
pub(super) struct Frame<'a> {
    actors: Vec<Update<'a>>,
    sectors: HashMap<(i16, i16), Sector<'a>>,
}

impl<'a> Frame<'a> {
    fn nearby(&self, center: Projected) -> Vec<&Sector<'a>> {
        let range = |v: f64, r: f64| bucket(v - r - RETAIN)..=bucket(v + r + RETAIN);
        range(center.across, ACROSS)
            .flat_map(|x| range(center.down, DOWN).map(move |z| (x, z)))
            .filter_map(|key| self.sectors.get(&key))
            .collect()
    }
}

impl Actors {
    pub(super) fn capture<'a>(
        &mut self,
        tick: u64,
        actors: impl Iterator<Item = Actor<'a>>,
        grid: &Grid,
        ground: &'a Ground,
    ) -> Frame<'a> {
        let mut frame = Frame::default();
        let sector = |tile| Projected::new(grid, tile).cell();
        for tile in &ground.changed {
            frame
                .sectors
                .entry(sector(*tile))
                .or_default()
                .ground_changed = true;
        }
        for body in &ground.resources.corpses {
            frame
                .sectors
                .entry(sector(body.tile))
                .or_default()
                .corpses
                .push(body);
        }
        for drop in &ground.drops {
            frame
                .sectors
                .entry(sector(drop.tile))
                .or_default()
                .drops
                .push(drop);
        }
        for fire in &ground.campfires {
            frame
                .sectors
                .entry(sector(fire.tile))
                .or_default()
                .campfires
                .push(&fire.tile);
        }
        for tile in &ground.depleted {
            frame
                .sectors
                .entry(sector(*tile))
                .or_default()
                .depleted
                .push(tile);
        }
        for tile in &ground.axes {
            frame
                .sectors
                .entry(sector(*tile))
                .or_default()
                .axes
                .push(tile);
        }
        for tile in &ground.stumps {
            frame
                .sectors
                .entry(sector(*tile))
                .or_default()
                .stumps
                .push(tile);
        }
        let (min, max) = actors.size_hint();
        frame.actors.reserve(max.unwrap_or(min));
        for actor in actors {
            let seen = Seen {
                tick,
                pose: (actor.tile, actor.dx, actor.dz),
                hands: (actor.axe, actor.swing),
                effect: (actor.gear, actor.vitals, actor.strike),
            };
            let old = if let Some(previous) = self.0.get_mut(actor.id) {
                Some(std::mem::replace(previous, seen))
            } else {
                self.0.insert(actor.id.to_owned(), seen);
                None
            };
            let moved = old.is_some_and(|s| s.pose != seen.pose);
            let equipped = old.is_some_and(|s| s.hands != seen.hands);
            let effect = old.is_some_and(|s| s.effect != seen.effect);
            let projected = Projected::new(grid, actor.tile);
            if moved && let Some(old) = old {
                frame
                    .sectors
                    .entry(sector(old.pose.0))
                    .or_default()
                    .actors_changed = true;
            }
            let cell = frame.sectors.entry(projected.cell()).or_default();
            cell.actors_changed |= old.is_none() || moved || equipped || effect;
            cell.actors.push(frame.actors.len());
            frame.actors.push(Update {
                actor,
                projected,
                moved,
                equipped,
                effect,
            });
        }
        if self.0.len() > frame.actors.len() {
            self.0.retain(|_, seen| {
                if seen.tick == tick {
                    return true;
                }
                frame
                    .sectors
                    .entry(sector(seen.pose.0))
                    .or_default()
                    .actors_changed = true;
                false
            });
        }
        frame
    }
}

#[derive(Default)]
pub(super) struct View {
    tick: u64,
    goal: Option<Goal>,
    next_step: Option<NextStep>,
    viewer: Option<Tile>,
    known: HashMap<String, u64>,
    doors: Layer<Tile>,
    inventory: Inventory,
    worn: Equipment,
    coins: u32,
    stats: Option<Stats>,
    training: super::Training,
    tenths: BTreeMap<String, u16>,
    activity: Option<Activity>,
    hunting: bool,
    vitals: Option<Vitals>,
    stamina: u16,
    grave: Option<Tile>,
    corpses: Vec<u64>,
    drops: Layer<Pile>,
    campfires: Layer<Tile>,
    depleted: Layer<Tile>,
    axes: Layer<Tile>,
    stumps: Layer<Tile>,
}

impl View {
    fn ground<'a>(
        &mut self,
        tick: u64,
        viewer: Tile,
        nearby: &[&Sector<'a>],
        ground: &Ground,
        grid: &'a Grid,
    ) -> GroundDelta<'a> {
        let moved = self.viewer != Some(viewer);
        let center = Projected::new(grid, viewer);
        let within = |t| center.contains(Projected::new(grid, t), false);
        let local = |t: Tile| viewer.floor == t.floor && within(t);
        let mut delta = GroundDelta::default();
        if moved || nearby.iter().any(|cell| cell.ground_changed) {
            let mut bodies: Vec<_> = nearby
                .iter()
                .flat_map(|s| s.corpses.iter().copied())
                .filter(|b| local(b.tile))
                .collect();
            bodies.sort_unstable_by_key(|b| b.id);
            if !self.corpses.iter().copied().eq(bodies.iter().map(|b| b.id)) {
                self.corpses.clear();
                self.corpses.extend(bodies.iter().map(|b| b.id));
                delta.corpses = Some(bodies);
            }
            delta.drops = patch(
                &mut self.drops,
                tick,
                nearby
                    .iter()
                    .flat_map(|s| s.drops.iter().copied())
                    .filter(|d| local(d.tile)),
                |d| d.tile,
                Pile::same_stack,
            );
            let visible = |t: &&Tile| local(**t);
            delta.campfires = tiles(
                &mut self.campfires,
                tick,
                nearby
                    .iter()
                    .flat_map(|s| s.campfires.iter().copied())
                    .filter(visible),
            );
            delta.depleted = tiles(
                &mut self.depleted,
                tick,
                nearby
                    .iter()
                    .flat_map(|s| s.depleted.iter().copied())
                    .filter(visible),
            );
            delta.axes = tiles(
                &mut self.axes,
                tick,
                nearby
                    .iter()
                    .flat_map(|s| s.axes.iter().copied())
                    .filter(visible),
            );
            delta.stumps = tiles(
                &mut self.stumps,
                tick,
                nearby
                    .iter()
                    .flat_map(|s| s.stumps.iter().copied())
                    .filter(visible),
            );
        }
        if moved || !ground.changed_doors.is_empty() {
            let open = grid
                .doors
                .iter()
                .filter(|d| (within(d.center) || within(d.threshold)) && grid.open(d.threshold))
                .map(|d| &d.center);
            delta.doors = tiles(&mut self.doors, tick, open);
        }
        delta
    }

    pub(super) fn encode(
        &mut self,
        tick: u64,
        player: &Player,
        frame: &Frame<'_>,
        ground: &Ground,
        grid: &Grid,
        goal: Option<Goal>,
    ) -> Option<String> {
        let viewer = player.position();
        let center = Projected::new(grid, viewer);
        let nearby = frame.nearby(center);
        let changes = self.ground(tick, viewer, &nearby, ground, grid);
        let moved = self.viewer.replace(viewer) != Some(viewer);
        let mut added = Vec::new();
        let mut removed = Vec::new();
        let mut moves = Vec::new();
        let mut hands = Vec::new();
        let mut effects = Vec::new();
        if moved || nearby.iter().any(|s| s.actors_changed) {
            let mut candidates: Vec<_> = nearby
                .iter()
                .flat_map(|s| s.actors.iter().copied())
                .collect();
            candidates.sort_unstable();
            let mut count = 0;
            for index in candidates {
                let update = &frame.actors[index];
                let actor = &update.actor;
                let seen = self.known.get_mut(actor.id);
                if !center.contains(update.projected, seen.is_some())
                    || !grid.same_floor(viewer, actor.tile)
                {
                    continue;
                }
                count += 1;
                let Some(last) = seen else {
                    self.known.insert(actor.id.to_owned(), tick);
                    added.push(actor);
                    continue;
                };
                *last = tick;
                if update.effect {
                    effects.push(Effect(actor.id, actor.gear, actor.vitals, actor.strike));
                }
                if update.equipped {
                    hands.push((actor.id, actor.axe, actor.swing));
                }
                if update.moved {
                    moves.push(Movement(
                        actor.id,
                        actor.tile.x,
                        actor.tile.z,
                        actor.tile.floor,
                        actor.dx,
                        actor.dz,
                        actor.step_ms,
                        actor.running,
                    ));
                }
            }
            if self.known.len() != count {
                removed.extend(
                    self.known
                        .extract_if(|_, last| *last != tick)
                        .map(|(id, _)| id),
                );
                removed.sort_unstable();
            }
        }
        let base = self.tick;
        let goal_changed = goal != self.goal;
        let next_step = next_step(player, grid, tick);
        let step_changed = next_step != self.next_step;
        let c = &player.character;
        let worn_changed = !self.worn.pieces().eq(c.gear.pieces());
        let inventory_changed = !self.inventory.stacks().eq(c.inventory.stacks());
        let lots_changed = self.inventory.lots != c.inventory.lots;
        let coins_changed = self.coins != c.coins;
        let grave = c.grave.as_ref().map(|g| g.tile);
        let hunting = player.plan.hunt.is_some();
        let activity = player.plan.activity;
        let training_changed = self.training != c.training;
        let skills_changed = self.tenths != c.tenths;
        let stats_changed = self.stats != Some(c.stats);
        let dex_changed = self.stats.is_none_or(|prev| prev.dex != c.stats.dex);
        let grave_changed = self.grave != grave;
        let vitals = Vitals {
            hp: c.hp,
            max_hp: c.max_hp(),
            shorn: false,
        };
        let health_changed = self.vitals != Some(vitals);
        let stamina_changed = self.stamina != c.stamina;
        let activity_changed = self.activity != activity;
        let hunting_changed = self.hunting != hunting;
        if base != 0
            && added.is_empty()
            && moves.is_empty()
            && removed.is_empty()
            && !goal_changed
            && !step_changed
            && changes.is_empty()
            && hands.is_empty()
            && !lots_changed
            && !inventory_changed
            && !worn_changed
            && !coins_changed
            && effects.is_empty()
            && !training_changed
            && !skills_changed
            && !stats_changed
            && !grave_changed
            && !health_changed
            && !stamina_changed
            && !activity_changed
            && !hunting_changed
        {
            return None;
        }
        self.tick = tick;
        self.next_step = next_step;
        if goal_changed {
            self.goal.clone_from(&goal);
        }
        if worn_changed {
            self.worn.clone_from(&c.gear);
        }
        if inventory_changed || lots_changed {
            self.inventory.clone_from(&c.inventory)
        }
        if training_changed {
            self.training.clone_from(&c.training);
        }
        if skills_changed {
            self.tenths.clone_from(&c.tenths)
        }
        self.stats = Some(c.stats);
        self.coins = c.coins;
        self.grave = grave;
        self.vitals = Some(vitals);
        self.stamina = c.stamina;
        self.hunting = hunting;
        self.activity = activity;
        if base == 0 {
            let state = State {
                kind: "state",
                tick,
                me: &player.id,
                actors: added,
                training: &c.training,
                stats: &player.character.stats,
                skills: player.character.skills(),
                skill_cap: super::SKILL_CAP / 10,
                area: &grid.name,
                goal,
                next_step,
                doors: initial(changes.doors),
                inventory: &self.inventory,
                lots: &self.inventory.lots,
                worn: &self.worn,
                coins: self.coins,
                activity,
                hunting,
                grave,
                vitals,
                stamina: c.stamina,
                max_stamina: c.max_stamina(),
                corpses: changes.corpses.unwrap_or_default(),
                drops: initial(changes.drops),
                campfires: initial(changes.campfires),
                depleted: initial(changes.depleted),
                axes: initial(changes.axes),
                stumps: initial(changes.stumps),
            };
            return Some(serde_json::to_string(&state).unwrap());
        }
        let delta = Delta {
            kind: "delta",
            base,
            tick,
            added,
            slain: ground
                .slain
                .iter()
                .filter(|id| removed.binary_search(id).is_ok())
                .map(String::as_str)
                .collect(),
            removed,
            moves,
            hands,
            inventory: inventory_changed.then_some(&self.inventory),
            lots: lots_changed.then_some(&self.inventory.lots),
            worn: worn_changed.then_some(&self.worn),
            coins: coins_changed.then_some(self.coins),
            effects,
            training: training_changed.then_some(&c.training),
            stats: stats_changed.then_some(c.stats),
            skills: skills_changed.then(|| c.skills()),
            activity: activity_changed.then_some(activity),
            hunting: hunting_changed.then_some(hunting),
            grave: grave_changed.then_some(grave),
            vitals: health_changed.then_some(vitals),
            stamina: stamina_changed.then_some(c.stamina),
            max_stamina: dex_changed.then_some(c.max_stamina()),
            goal: goal_changed.then_some(goal),
            next_step: step_changed.then_some(next_step),
            ground: changes,
        };
        Some(serde_json::to_string(&delta).unwrap())
    }
}
