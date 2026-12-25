use super::*;

pub struct Terrain {
    pub name: String,
    pub spawn: Tile,
    pub reconnect: Vec<Tile>,
    pub starts: Vec<Tile>,
    pub trees: Vec<Tile>,
    pub mountains: Vec<Tile>,
    pub approach: BTreeMap<Tile, Tile>,
    pub hunting: Vec<Tile>,
    pub market: Option<Tile>,
}

impl World {
    pub fn terrain(&self) -> Terrain {
        let grid = &self.grid;
        let mut reconnect = Vec::new();
        let mut starts = Vec::new();
        let mut mountains = Vec::new();
        let mut trees = Vec::new();
        let mut approach = BTreeMap::new();
        let mut hunting = Vec::new();
        for t in grid.bounds().tiles(0) {
            if (grid.mountain_face(t) || grid.trees.contains(&t))
                && let Some(near) = [(-1, 0), (0, 1), (1, 0), (0, -1)]
                    .into_iter()
                    .map(|(dx, dz)| t.offset(dx, dz))
                    .find(|&at| grid.reachable_from_spawn(at))
            {
                approach.insert(t, near);
                if grid.trees.contains(&t) {
                    trees.push(t);
                } else {
                    mountains.push(t);
                }
            }
            if t == grid.spawn
                || !grid.outdoors(t)
                || !grid.reachable_from_spawn(t)
                || grid.spawns.iter().any(|s| {
                    let r = s.range;
                    s.kind == Species::Bear
                        && (r.x - 7..r.x + r.w + 7).contains(&t.x)
                        && (r.z - 7..r.z + r.h + 7).contains(&t.z)
                })
            {
                continue;
            }
            starts.push(t);
            let dest = t.offset(1, 0);
            if t.x % 2 == 0
                && dest != grid.spawn
                && grid.reachable_from_spawn(dest)
                && grid.can_step(t, dest)
                && !grid
                    .spawns
                    .iter()
                    .any(|s| s.range.contains(t) || s.range.contains(dest))
            {
                reconnect.push(t);
            }
            if grid
                .spawns
                .iter()
                .any(|s| s.kind == Species::Deer && s.area.contains(t))
            {
                hunting.push(t);
            }
        }
        Terrain {
            name: grid.name.clone(),
            spawn: grid.spawn,
            starts,
            reconnect,
            mountains,
            hunting,
            trees,
            approach,
            market: self
                .residents
                .iter()
                .find(|r| r.shop == Some(super::market::Shop::General))
                .map(|r| r.tile),
        }
    }

    pub fn sight_counts(&self, players: &[Character]) -> Vec<f64> {
        let view = Viewport::new(1440, 900);
        players
            .iter()
            .map(|viewer| {
                players
                    .iter()
                    .filter(|p| p.id != viewer.id && view.sees(&self.grid, viewer.tile, p.tile))
                    .count() as f64
            })
            .collect()
    }

    pub fn dirty_players(&mut self, count: i64) {
        for p in self
            .players
            .values_mut()
            .filter(|p| p.character.id <= count)
        {
            let c = &mut p.character;
            c.coins += 1;
            c.inventory.add("ore", 1);
            c.advance_skill("Mining", 1);
            p.save = true;
            p.needs_state = true;
        }
    }
}
