use super::population::{Rect, Spawn, Species};
use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet, BinaryHeap, VecDeque},
    sync::Mutex,
};

const MAX_SIDE: usize = 384;

#[derive(Clone, Copy, Debug, Default, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Tile {
    pub x: i16,
    pub z: i16,
    #[serde(default, skip_serializing_if = "ground_floor")]
    pub floor: u8,
}

fn ground_floor(floor: &u8) -> bool {
    *floor == 0
}

impl Tile {
    pub const fn new(x: i16, z: i16) -> Self {
        Self { x, z, floor: 0 }
    }

    pub fn on(self, floor: u8) -> Self {
        Self { floor, ..self }
    }

    pub fn offset(self, dx: i16, dz: i16) -> Self {
        Self::new(self.x + dx, self.z + dz).on(self.floor)
    }

    pub fn distance(self, other: Self) -> u16 {
        if self.floor != other.floor {
            return u16::MAX;
        }
        self.x.abs_diff(other.x).max(self.z.abs_diff(other.z))
    }

    fn cost(self, other: Self) -> u32 {
        let x = u32::from(self.x.abs_diff(other.x));
        let z = u32::from(self.z.abs_diff(other.z));
        10 * x.max(z) + 4 * x.min(z)
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Tree,
    Rock,
    Bush,
    Wall,
    Spruce,
    Fir,
    Aspen,
    Snag,
    FireTree,
    OldCrossing,
    BridgeBrace,
    StoneHead,
    Corn,
    Stump,
    Boulder,
    Cabin,
    Lodge,
    Forge,
    Weavery,
    Joinery,
    Tanyard,
    Store,
    Clinic,
    Hall,
    GreatHall,
    Bank,
    Bakery,
    Stall,
    Well,
    Lamp,
    Fence,
    Sign,
    Barrel,
    Bench,
    Crate,
    Woodpile,
    Cart,
    Sawbench,
    Tannery,
    Leatherbench,
    Anvil,
    Loom,
    Oven,
    Mill,
    Hearth,
    Wheat,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Object {
    kind: Kind,
    x: i16,
    z: i16,
    #[serde(skip_serializing_if = "Option::is_none")]
    facing: Option<u8>,
}

impl Object {
    fn site(&self) -> Option<&'static str> {
        Some(match self.kind {
            Kind::Sawbench => "sawbench",
            Kind::Tannery => "tannery",
            Kind::Leatherbench => "leatherbench",
            Kind::Anvil => "anvil",
            Kind::Loom => "loom",
            Kind::Oven => "oven",
            Kind::Mill => "mill",
            Kind::Hearth => "hearth",
            Kind::Wheat => "wheat",
            _ => return None,
        })
    }

    fn radius(&self) -> i16 {
        match self.kind {
            Kind::GreatHall => 7,
            Kind::Forge
            | Kind::Lodge
            | Kind::Bakery
            | Kind::Weavery
            | Kind::Joinery
            | Kind::Tanyard => 5,
            Kind::Store | Kind::Hall => 4,
            Kind::Clinic | Kind::Bank => 3,
            Kind::Cabin => 2,
            Kind::Stall | Kind::Well | Kind::StoneHead => 1,
            _ => 0,
        }
    }

    fn upstairs(&self) -> bool {
        matches!(self.kind, Kind::GreatHall | Kind::Store | Kind::Lodge)
    }

    fn benches(&self) -> Option<[&'static str; 2]> {
        Some(match self.kind {
            Kind::Joinery => ["sawbench", "sawbench"],
            Kind::Weavery => ["loom", "loom"],
            Kind::Tanyard => ["tannery", "leatherbench"],
            Kind::Forge => ["anvil", "hearth"],
            Kind::Bakery => ["oven", "mill"],
            _ => return None,
        })
    }

    fn local(&self, x: i16, z: i16) -> Tile {
        let (dx, dz) = [(x, z), (z, -x), (-x, -z), (-z, x)][self.facing.unwrap_or(0) as usize];
        Tile::new(self.x + dx, self.z + dz)
    }

    fn front(&self, d: i16) -> Tile {
        self.local(0, d)
    }

    fn service(&self) -> Option<(&'static str, Tile)> {
        let label = match self.kind {
            Kind::Lodge => "Inn",
            Kind::Forge => "Forge",
            Kind::Weavery => "Weaving hall",
            Kind::Joinery => "Joinery",
            Kind::Tanyard => "Tannery hall",
            Kind::Store => "General store",
            Kind::Clinic => "Clinic",
            Kind::Hall => "Town hall",
            Kind::GreatHall => "Great hall",
            Kind::Bank => "Bank",
            Kind::Bakery => "Bakery",
            Kind::Stall => "Market",
            _ => return None,
        };
        Some((label, self.front(self.radius() + 1)))
    }
}

#[derive(Clone, Copy)]
pub(super) struct Door {
    pub center: Tile,
    pub inside: Tile,
    pub threshold: Tile,
    pub outside: Tile,
    pub stairs: Option<[Tile; 2]>,
    workshop: bool,
}

impl Door {
    pub fn interior(self, tile: Tile) -> bool {
        self.center.distance(tile.on(0)) <= self.center.distance(self.inside)
    }

    pub fn contains(self, tile: Tile) -> bool {
        self.interior(tile) || self.threshold == tile
    }
}

#[derive(Clone, Copy, Deserialize, Serialize)]
#[serde(rename_all = "kebab-case")]
enum JoinMode {
    NwSe,
    NeSw,
    Square,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Join {
    x: i16,
    z: i16,
    mode: JoinMode,
}

#[derive(Default)]
struct Search {
    cost: Vec<u32>,
    previous: Vec<Tile>,
    touched: Vec<usize>,
    frontier: BinaryHeap<(Reverse<u32>, u32, Reverse<Tile>)>,
}

impl Search {
    fn reset(&mut self, size: usize) {
        self.cost.resize(size, u32::MAX);
        self.previous.resize(size, Tile::default());
        for i in self.touched.drain(..) {
            self.cost[i] = u32::MAX;
            self.previous[i] = Tile::default();
        }
        self.frontier.clear();
    }
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Grid {
    version: u8,
    pub name: String,
    pub spawn: Tile,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arrival: Option<Rect>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub spawns: Vec<Spawn>,
    #[serde(skip)]
    pub starts: Vec<(usize, Tile)>,
    terrain: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    heights: Option<Vec<Vec<f64>>>,
    objects: Vec<Object>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub axes: Vec<Tile>,
    #[serde(skip)]
    pub trees: BTreeSet<Tile>,
    #[serde(skip)]
    pub sites: BTreeMap<Tile, &'static str>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    joins: Vec<Join>,
    #[serde(skip)]
    blocked: Vec<bool>,
    #[serde(skip)]
    occupied: Vec<bool>,
    #[serde(skip)]
    corners: Vec<Option<JoinMode>>,
    #[serde(skip)]
    regions: Vec<u32>,
    #[serde(skip)]
    pub doors: Vec<Door>,
    #[serde(skip)]
    pub tellers: Vec<Tile>,
    #[serde(skip)]
    treads: BTreeMap<Tile, [Tile; 2]>,
    #[serde(skip)]
    search: Mutex<Search>,
}

impl Grid {
    pub fn parse(data: Value) -> Result<Self> {
        ensure!(
            data["spawn"].is_object() && data["spawn"].get("floor").is_none(),
            "Expected a spawn coordinate object"
        );
        ensure!(
            data["objects"]
                .as_array()
                .is_some_and(|items| items.iter().all(|item| item["kind"].is_string()
                    && item.get("facing").is_none_or(Value::is_number))),
            "Expected a list of objects with a kind"
        );
        ensure!(
            data.get("arrival").is_none_or(Value::is_object),
            "Expected an arrival rectangle"
        );
        ensure!(
            data.get("heights").is_none_or(Value::is_array),
            "Expected a grid of corner heights"
        );
        if let Some(axes) = data.get("axes") {
            ensure!(
                axes.as_array().is_some_and(|tiles| tiles
                    .iter()
                    .all(|tile| tile.is_object() && tile.get("floor").is_none())),
                "Expected a list of axe coordinates"
            );
        }
        if let Some(spawns) = data.get("spawns") {
            ensure!(
                spawns
                    .as_array()
                    .is_some_and(|items| items.iter().all(|item| {
                        item["kind"].is_string()
                            && item["area"].is_object()
                            && item["range"].is_object()
                    })),
                "Expected a list of spawns with an area and range"
            );
        }
        if let Some(joins) = data.get("joins") {
            ensure!(
                joins
                    .as_array()
                    .is_some_and(|items| items.iter().all(|item| item["mode"].is_string())),
                "Expected a list of terrain joins with a mode"
            );
        }
        let mut grid: Self = serde_json::from_value(data)?;
        ensure!(
            grid.version == 1,
            "Unsupported world version {}",
            grid.version
        );
        ensure!(
            grid.name.trim() == grid.name && (1..=48).contains(&grid.name.chars().count()),
            "World name must contain 1 to 48 characters without leading or trailing whitespace"
        );
        ensure!(
            (8..=MAX_SIDE).contains(&grid.terrain.len()),
            "Terrain must have 8 to {MAX_SIDE} rows"
        );
        let width = grid.width();
        ensure!(
            (8..=MAX_SIDE).contains(&width),
            "Terrain must be 8 to {MAX_SIDE} tiles wide"
        );
        for (z, row) in grid.terrain.iter().enumerate() {
            ensure!(row.len() == width, "Terrain row {z} has the wrong width");
            for (x, tile) in row.bytes().enumerate() {
                ensure!(
                    matches!(tile, b'g' | b'd' | b'p' | b's' | b'w' | b'm'),
                    "Unknown terrain at ({x}, {z})"
                );
                grid.blocked.push(matches!(tile, b'w' | b'm'));
            }
        }
        for obj in &grid.objects {
            let tile = Tile::new(obj.x, obj.z);
            if let Some(site) = obj.site() {
                grid.sites.insert(tile, site);
            }
            if matches!(
                obj.kind,
                Kind::Tree | Kind::Spruce | Kind::Fir | Kind::Aspen | Kind::Snag
            ) {
                grid.trees.insert(tile);
            }
            ensure!(
                grid.open(tile) && obj.facing.unwrap_or(0) < 4,
                "Invalid object position or facing at ({}, {})",
                obj.x,
                obj.z
            );
            let r = obj.radius();
            for z in obj.z - r..=obj.z + r {
                for x in obj.x - r..=obj.x + r {
                    let part = Tile::new(x, z);
                    ensure!(
                        grid.open(part),
                        "Object at ({}, {}) overlaps blocked ground at ({x}, {z})",
                        obj.x,
                        obj.z
                    );
                    let i = grid.index(part);
                    grid.blocked[i] = true;
                }
            }
        }
        grid.validate_heights()?;
        ensure!(grid.open(grid.spawn), "Spawn must be on open ground");
        let mut axes = BTreeSet::new();
        for &tile in &grid.axes {
            ensure!(
                grid.open(tile) && axes.insert(tile),
                "Each axe needs its own open tile at ({}, {})",
                tile.x,
                tile.z
            );
        }
        grid.occupied.resize(grid.blocked.len(), false);
        let bounds = grid.bounds();
        if let Some(area) = grid.arrival {
            ensure!(
                bounds.encloses(area) && area.contains(grid.spawn),
                "Arrival must be in bounds and include spawn"
            );
        }
        grid.corners.resize(grid.blocked.len(), None);
        for &Join { x, z, mode } in &grid.joins {
            ensure!(
                (1..width as i16).contains(&x) && (1..grid.terrain.len() as i16).contains(&z),
                "Terrain join ({x}, {z}) must be an interior corner"
            );
            let corner = Tile::new(x, z);
            let i = grid.index(corner);
            ensure!(
                grid.corners[i].is_none(),
                "Duplicate terrain join at ({x}, {z})"
            );
            let nw = grid.ground(corner.offset(-1, -1));
            let ne = grid.ground(corner.offset(0, -1));
            let sw = grid.ground(corner.offset(-1, 0));
            let se = grid.ground(corner);
            let matching = match mode {
                JoinMode::NwSe => nw == se,
                JoinMode::NeSw => ne == sw,
                JoinMode::Square => nw == se || ne == sw,
            };
            ensure!(
                matching && (nw != ne || nw != sw || nw != se),
                "Invalid terrain join at ({x}, {z}) for the surrounding tiles"
            );
            grid.corners[i] = Some(mode);
        }
        if grid.objects.iter().any(Object::upstairs) {
            grid.blocked.resize(grid.blocked.len() * 2, true);
        }
        for house in grid.objects.iter().filter(|obj| obj.radius() >= 2) {
            let r = house.radius();
            let far = if matches!(house.facing, Some(1 | 2)) {
                r - 1
            } else {
                1 - r
            };
            if let Some([left, right]) = house.benches() {
                grid.sites.insert(house.local(-2, -1), left);
                grid.sites.insert(house.local(2, -1), right);
            }
            if matches!(house.kind, Kind::Lodge) {
                grid.sites.insert(house.local(0, 1 - r), "fireplace");
            } else if matches!(house.kind, Kind::Bakery | Kind::Forge) {
                grid.sites.insert(house.local(far, 0), "fireplace");
            }
            if matches!(house.kind, Kind::Forge) {
                grid.sites.insert(house.local(2, r), "fireplace");
            }
            let stairs = if house.upstairs() {
                let mut path = [2, 1, 0, -1, -2, -3].map(|z| house.local(far, z));
                path[5].floor = 1;
                for step in path.windows(3) {
                    grid.treads.insert(step[1], [step[0], step[2]]);
                }
                Some([path[0], path[5]])
            } else {
                None
            };
            if matches!(house.kind, Kind::Bank) {
                grid.tellers.push(house.local(0, -1));
            }
            grid.doors.push(Door {
                center: Tile::new(house.x, house.z),
                inside: house.front(r - 1),
                threshold: house.front(r),
                outside: house.front(r + 1),
                workshop: house.benches().is_some(),
                stairs,
            });
            for z in 1 - r..r {
                for x in 1 - r..r {
                    let tile = house.local(x, z);
                    let i = grid.index(tile);
                    grid.blocked[i] = match house.kind {
                        Kind::Bank => z == -1 && x.abs() <= 1,
                        Kind::Lodge => x.abs() == 2 && z.abs() <= 1,
                        Kind::GreatHall => {
                            ((2..=4).contains(&x.abs()) && z.abs() <= 2)
                                || (x.abs() <= 2 && z <= -5)
                        }
                        _ => grid
                            .sites
                            .get(&tile)
                            .is_some_and(|&site| site != "fireplace"),
                    };
                    if stairs.is_some() {
                        let j = grid.index(tile.on(1));
                        grid.blocked[j] = grid.treads.contains_key(&tile)
                            || match house.kind {
                                Kind::Lodge => matches!(x.abs(), 2 | 3) && matches!(z, -2 | 0 | 2),
                                _ => z == 0 && x.abs() <= 1,
                            };
                    }
                }
            }
        }
        for (index, spawn) in grid.spawns.iter().enumerate() {
            spawn.validate(bounds)?;
            ensure!(
                grid.starts.len() + spawn.count <= 120,
                "Population exceeds 120"
            );
            for member in 0..spawn.count {
                let tile = spawn
                    .area
                    .tiles(index * 37 + member * 17)
                    .find(|&t| {
                        t != grid.spawn
                            && grid.open(t)
                            && !grid.occupied(t)
                            && grid
                                .room(t)
                                .is_none_or(|room| room.workshop && spawn.kind == Species::Villager)
                    })
                    .ok_or_else(|| anyhow::anyhow!("Not enough open tiles for {}", spawn.name))?;
                grid.starts.push((index, tile));
                let i = grid.index(tile);
                grid.occupied[i] = true;
            }
        }
        grid.regions = grid.connected_regions();
        Ok(grid)
    }

    fn water_mask(&self) -> Vec<bool> {
        let bounds = self.bounds();
        let mut water: Vec<_> = self
            .terrain
            .iter()
            .flat_map(|row| row.bytes().map(|b| b == b'w'))
            .collect();
        for (along, across, vertical) in [(bounds.w, bounds.h, false), (bounds.h, bounds.w, true)] {
            let tile = |u, v| {
                if vertical {
                    Tile::new(v, u)
                } else {
                    Tile::new(u, v)
                }
            };
            for v in 2..across - 2 {
                let paved = |u| (v - 1..=v + 1).all(|j| self.ground(tile(u, j)) == b'p');
                let crossing = |u| {
                    paved(u)
                        && self.ground(tile(u, v - 2)) == b'w'
                        && self.ground(tile(u, v + 2)) == b'w'
                };
                let mut u = 0;
                while u < along {
                    if !crossing(u) {
                        u += 1;
                        continue;
                    }
                    let start = u;
                    while u < along && crossing(u) {
                        u += 1;
                    }
                    if u - start >= 2 && start > 0 && u < along && paved(start - 1) && paved(u) {
                        for i in start..u {
                            for j in v - 1..=v + 1 {
                                water[self.index(tile(i, j))] = true;
                            }
                        }
                    }
                }
            }
        }
        water
    }

    fn validate_heights(&self) -> Result<()> {
        let Some(h) = &self.heights else {
            return Ok(());
        };
        let bounds = self.bounds();
        ensure!(
            h.len() == self.terrain.len() + 1 && h.iter().all(|row| row.len() == self.width() + 1),
            "Expected one height per terrain corner"
        );
        for (z, row) in h.iter().enumerate() {
            for (x, &y) in row.iter().enumerate() {
                ensure!(
                    (-6.0..=12.0).contains(&y) && (y * 100.0).round() / 100.0 == y,
                    "Invalid height at ({x}, {z})"
                );
            }
        }
        let level = |t: Tile, y: f64| {
            let (x, z) = (t.x as usize, t.z as usize);
            h[z][x] == y && h[z][x + 1] == y && h[z + 1][x] == y && h[z + 1][x + 1] == y
        };
        let water = self.water_mask();
        let wet = |t| bounds.contains(t) && water[self.index(t)];
        for z in 0..bounds.h {
            for x in 0..bounds.w {
                let t = Tile::new(x, z);
                let shore = (wet(t.offset(-1, 0)) || wet(t.offset(1, 0)))
                    && (wet(t.offset(0, -1)) || wet(t.offset(0, 1)));
                ensure!(
                    !(wet(t) || shore) || level(t, 0.0),
                    "Water, banks and bridges must be at zero at ({x}, {z})"
                );
            }
        }
        for obj in &self.objects {
            let r = obj.radius();
            if r == 0 {
                continue;
            }
            let y = h[obj.z as usize][obj.x as usize];
            for z in obj.z - r..=obj.z + r {
                for x in obj.x - r..=obj.x + r {
                    ensure!(level(Tile::new(x, z), y), "Uneven foundation at ({x}, {z})");
                }
            }
            let entrance = obj.front(r + 1);
            ensure!(
                r < 2 || !bounds.contains(entrance) || level(entrance, y),
                "Uneven entrance at ({}, {})",
                entrance.x,
                entrance.z
            );
        }
        Ok(())
    }

    fn width(&self) -> usize {
        self.terrain[0].len()
    }

    pub fn bounds(&self) -> Rect {
        Rect {
            x: 0,
            z: 0,
            w: self.width() as i16,
            h: self.terrain.len() as i16,
        }
    }

    fn index(&self, t: Tile) -> usize {
        (t.floor as usize * self.terrain.len() + t.z as usize) * self.width() + t.x as usize
    }

    pub fn open(&self, t: Tile) -> bool {
        (t.x as usize) < self.width()
            && (t.z as usize) < self.terrain.len()
            && self.blocked.get(self.index(t)) == Some(&false)
    }

    pub fn set_door(&mut self, door: Door, open: bool) {
        let i = self.index(door.threshold);
        self.blocked[i] = !open;
    }

    pub fn within_reach(&self, from: Tile, target: Tile) -> bool {
        from.distance(target) <= 1
            && self
                .room(target)
                .map_or_else(|| self.outdoors(from), |door| door.interior(from))
            && (from.x == target.x
                || from.z == target.z
                || self.open(Tile::new(from.x, target.z))
                || self.open(Tile::new(target.x, from.z)))
    }

    pub fn outdoors(&self, t: Tile) -> bool {
        self.open(t) && !self.doors.iter().any(|door| door.contains(t))
    }

    pub fn reachable_from_spawn(&self, t: Tile) -> bool {
        self.outdoors(t) && self.region(t) == self.region(self.spawn)
    }

    pub fn room(&self, t: Tile) -> Option<Door> {
        self.doors.iter().copied().find(|door| door.interior(t))
    }

    pub fn visible_room(&self, from: Tile) -> Option<Door> {
        self.doors
            .iter()
            .copied()
            .find(|door| door.contains(from) || (from == door.outside && self.open(door.threshold)))
    }

    pub fn same_room(&self, a: Tile, b: Tile) -> bool {
        self.room(a).map(|d| d.center) == self.room(b).map(|d| d.center)
    }

    pub fn elevation(&self, tile: Tile) -> f64 {
        let Some(h) = &self.heights else {
            return 0.0;
        };
        let (x, z) = (tile.x as usize, tile.z as usize);
        (h[z][x + 1] + h[z + 1][x]) * 0.5
    }

    pub fn audible(&self, from: Tile, to: Tile) -> bool {
        if from.distance(to) > 15 {
            return false;
        }
        let room = |tile| self.room(tile).map(|d| d.threshold);
        let (a, b) = (room(from), room(to));
        a == b || (a.is_none_or(|t| self.open(t)) && b.is_none_or(|t| self.open(t)))
    }

    pub fn same_floor(&self, viewer: Tile, other: Tile) -> bool {
        if viewer.floor == 0 {
            other.floor == 0
        } else {
            (other.floor == 1 || self.tread(other))
                && self.room(viewer).is_some_and(|d| d.interior(other))
        }
    }

    pub fn roaming_tile(&self, t: Tile) -> bool {
        !self
            .doors
            .iter()
            .any(|door| door.outside == t || door.threshold == t)
    }

    fn region(&self, t: Tile) -> u32 {
        let anchor = self
            .doors
            .iter()
            .find(|door| door.contains(t) && self.open(door.threshold))
            .map_or(t, |door| door.outside);
        self.regions[self.index(anchor)]
    }

    pub fn occupied(&self, t: Tile) -> bool {
        t.floor == 0 && self.occupied[self.index(t)]
    }

    pub fn set_occupied(&mut self, t: Tile, occupied: bool) {
        let i = self.index(t);
        self.occupied[i] = occupied;
    }

    pub fn move_resident(&mut self, from: Tile, to: Tile) {
        let (from, to) = (self.index(from), self.index(to));
        self.occupied[from] = false;
        self.occupied[to] = true;
    }

    pub fn services(&self) -> impl Iterator<Item = (&'static str, Tile)> {
        self.objects
            .iter()
            .filter_map(Object::service)
            .filter(|&(_, door)| self.outdoors(door))
    }

    pub fn mountain_face(&self, t: Tile) -> bool {
        t.floor == 0
            && self.bounds().contains(t)
            && self.ground(t) == b'm'
            && [(-1, 0), (1, 0), (0, -1), (0, 1)]
                .into_iter()
                .any(|(dx, dz)| self.outdoors(t.offset(dx, dz)))
    }

    fn ground(&self, t: Tile) -> u8 {
        self.terrain[t.z as usize].as_bytes()[t.x as usize]
    }

    fn land_crosses_water(&self, from: Tile, to: Tile) -> bool {
        let land = self.ground(from);
        let x = from.x.min(to.x);
        let z = from.z.min(to.z);
        let mut matching = 0;
        let mut water = 0;
        for row in (z - 1).max(0)..(z + 3).min(self.terrain.len() as i16) {
            for col in (x - 1).max(0)..(x + 3).min(self.width() as i16) {
                let cell = self.ground(Tile::new(col, row));
                if cell == land {
                    matching += 1;
                } else if cell == b'w' {
                    water += 1;
                }
            }
        }
        matching < water || (matching == water && land != b'g')
    }

    fn flat_step(&self, from: Tile, to: Tile) -> bool {
        if !self.open(to) {
            return false;
        }
        if from.x == to.x || from.z == to.z {
            return true;
        }
        let a = Tile::new(from.x, to.z).on(from.floor);
        let b = Tile::new(to.x, from.z).on(from.floor);
        let open_a = self.open(a);
        let open_b = self.open(b);
        if open_a && open_b {
            return true;
        }
        if from.floor != 0 {
            return false;
        }
        if (self.occupied(a) || self.occupied(b))
            && self.doors.iter().any(|door| {
                (door.threshold == from || door.threshold == to)
                    && (door.outside == a || door.outside == b)
                    && self.occupied(door.outside)
            })
        {
            return true;
        }
        if self.ground(from) != self.ground(to)
            || (!open_a && self.ground(a) != b'w')
            || (!open_b && self.ground(b) != b'w')
        {
            return false;
        }
        let corner = Tile::new(from.x.max(to.x), from.z.max(to.z));
        let nw_se = (from.x < to.x) == (from.z < to.z);
        match self.corners[self.index(corner)] {
            Some(JoinMode::NwSe) => nw_se,
            Some(JoinMode::NeSw) => !nw_se,
            Some(JoinMode::Square) => false,
            None => open_a || open_b || self.land_crosses_water(from, to),
        }
    }

    pub fn tread(&self, tile: Tile) -> bool {
        self.treads.contains_key(&tile)
    }

    fn neighbor(&self, from: Tile, dx: i16, dz: i16) -> Option<Tile> {
        let to = from.offset(dx, dz);
        if let Some(ends) = self.treads.get(&from) {
            return ends.iter().copied().find(|next| next.on(from.floor) == to);
        }
        if let Some(ends) = self.treads.get(&to.on(0)) {
            return ends.contains(&from).then_some(to.on(0));
        }
        self.flat_step(from, to).then_some(to)
    }

    pub fn can_step(&self, from: Tile, to: Tile) -> bool {
        self.neighbor(from, to.x - from.x, to.z - from.z) == Some(to)
    }

    pub fn step(&self, from: Tile, dx: i16, dz: i16) -> Option<Tile> {
        if !(-1..=1).contains(&dx) || !(-1..=1).contains(&dz) {
            return None;
        }
        [(dx, dz), (dx, 0), (0, dz)]
            .into_iter()
            .filter_map(|(x, z)| self.neighbor(from, x, z))
            .find(|&next| next != from && !self.occupied(next))
    }

    pub fn neighbors(&self, from: Tile) -> impl Iterator<Item = Tile> {
        [
            (-1, 1),
            (1, -1),
            (0, 1),
            (0, -1),
            (-1, 0),
            (1, 0),
            (-1, -1),
            (1, 1),
        ]
        .into_iter()
        .filter_map(move |(dx, dz)| self.neighbor(from, dx, dz))
    }

    fn connected_regions(&self) -> Vec<u32> {
        let mut regions = vec![0; self.blocked.len()];
        let mut region = 0;
        let mut pending = Vec::new();
        for start in self.bounds().tiles(0) {
            if !self.open(start) || regions[self.index(start)] != 0 {
                continue;
            }
            region += 1;
            regions[self.index(start)] = region;
            pending.push(start);
            while let Some(tile) = pending.pop() {
                for next in self.neighbors(tile) {
                    let label = &mut regions[self.index(next)];
                    if *label == 0 {
                        *label = region;
                        pending.push(next);
                    }
                }
            }
        }
        regions
    }

    pub fn nearest(&self, start: Tile, free: impl Fn(Tile) -> bool) -> Option<Tile> {
        if !self.open(start) {
            return None;
        }
        if free(start) {
            return Some(start);
        }
        let mut seen = vec![false; self.blocked.len()];
        let mut queue = VecDeque::from([start]);
        seen[self.index(start)] = true;
        while let Some(current) = queue.pop_front() {
            for next in self.neighbors(current) {
                if std::mem::replace(&mut seen[self.index(next)], true) {
                    continue;
                }
                if free(next) {
                    return Some(next);
                }
                queue.push_back(next);
            }
        }
        None
    }

    pub fn route(&self, from: Tile, to: Tile) -> Option<VecDeque<Tile>> {
        self.approach(from, to, 0, |_| true)
    }

    pub fn approach(
        &self,
        from: Tile,
        to: Tile,
        within: u16,
        free: impl Fn(Tile) -> bool,
    ) -> Option<VecDeque<Tile>> {
        if !self.bounds().contains(to)
            || (within == 0 && (!self.open(to) || self.region(from) != self.region(to)))
        {
            return None;
        }
        let mut search = self.search.lock().unwrap();
        search.reset(self.blocked.len());
        let start = self.index(from);
        search.cost[start] = 0;
        search.touched.push(start);
        search
            .frontier
            .push((Reverse(from.cost(to)), 0, Reverse(from)));
        while let Some((_, spent, Reverse(tile))) = search.frontier.pop() {
            if tile.distance(to) <= within && free(tile) {
                let mut path = VecDeque::new();
                let mut cursor = tile;
                while cursor != from {
                    path.push_front(cursor);
                    cursor = search.previous[self.index(cursor)];
                }
                return Some(path);
            }
            if spent > search.cost[self.index(tile)] {
                continue;
            }
            for next in self.neighbors(tile) {
                if self.occupied(next) {
                    continue;
                }
                let price = spent + tile.cost(next);
                let i = self.index(next);
                if price < search.cost[i] {
                    if search.cost[i] == u32::MAX {
                        search.touched.push(i);
                    }
                    search.cost[i] = price;
                    search.previous[i] = tile;
                    search
                        .frontier
                        .push((Reverse(price + next.cost(to)), price, Reverse(next)));
                }
            }
        }
        None
    }
}
