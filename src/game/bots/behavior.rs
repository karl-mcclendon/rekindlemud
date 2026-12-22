use super::*;
use serde::de::IgnoredAny;
use setup::Rng;

#[derive(Deserialize)]
struct Actor {
    id: String,
    name: String,
    kind: Option<String>,
    x: i16,
    z: i16,
    #[serde(default)]
    axe: bool,
}

#[derive(Deserialize)]
struct Vitals {
    hp: u16,
}

#[derive(Deserialize)]
struct Corpse {
    id: u64,
    x: i16,
    z: i16,
}

fn goal<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<bool>, D::Error> {
    Ok(Some(Option::<IgnoredAny>::deserialize(d)?.is_some()))
}

type Movement = (
    String,
    i16,
    i16,
    u8,
    IgnoredAny,
    IgnoredAny,
    IgnoredAny,
    IgnoredAny,
);

#[derive(Default, Deserialize)]
#[serde(default)]
struct Frame {
    #[serde(rename = "type")]
    kind: String,
    text: String,
    me: String,
    actors: Vec<Actor>,
    added: Vec<Actor>,
    removed: Vec<String>,
    moves: Vec<Movement>,
    vitals: Option<Vitals>,
    hands: Vec<(String, bool, IgnoredAny)>,
    coins: Option<u32>,
    inventory: Option<Inventory>,
    corpses: Option<Vec<Corpse>>,
    #[serde(deserialize_with = "goal")]
    goal: Option<bool>,
    base: u64,
    tick: u64,
}

#[derive(Default, Serialize)]
pub struct Progress {
    pub bots: u64,
    pub actions: u64,
    pub moves: u64,
    pub attempts: u64,
    pub failed: u64,
    pub depleted: u64,
    pub rejected: u64,
    pub collected: u64,
    pub sales: u64,
    pub coins: u64,
    pub blocked_ticks: u64,
    pub actor_entries: u64,
    pub actor_exits: u64,
    pub movement_updates: u64,
}

pub struct Bot {
    pub id: i64,
    pub role: Role,
    pub tile: Tile,
    pub axe: bool,
    pub inventory: Inventory,
    pub coins: u32,
    pub tick: u64,
    pub equipped: Option<u64>,
    pub healed: Vec<(u64, i32)>,
    pub progress: Progress,
    pub rejoined_ms: Option<f64>,
    pub followup: Option<u64>,
    me: String,
    hp: u16,
    busy: bool,
    rng: Rng,
    residents: BTreeMap<String, (Tile, bool)>,
    corpses: Vec<Corpse>,
    target: Option<Tile>,
    avoid: BTreeMap<Tile, u64>,
    blocked_until: u64,
    selling: bool,
}

impl Bot {
    pub fn new(id: i64, role: Role, seed: u64) -> Self {
        Self {
            id,
            role,
            me: format!("p{id}"),
            tile: Tile::default(),
            axe: false,
            inventory: Inventory::default(),
            coins: 0,
            tick: 0,
            equipped: None,
            healed: vec![],
            progress: Progress {
                bots: 1,
                ..Default::default()
            },
            rejoined_ms: None,
            followup: None,
            hp: 0,
            busy: false,
            rng: Rng(seed.wrapping_add(id as u64).max(1)),
            residents: BTreeMap::new(),
            corpses: vec![],
            target: None,
            avoid: BTreeMap::new(),
            blocked_until: 0,
            selling: false,
        }
    }

    fn goods(&self) -> Option<(&'static str, u32)> {
        let items: &[&str] = match self.role {
            Role::Miner => &["ore"],
            Role::Lumberjack => &["logs", "bark"],
            Role::Fighter => &["hide", "meat"],
            _ => &[],
        };
        items.iter().find_map(|&item| {
            self.inventory
                .stacks()
                .find(|(id, _)| *id == item)
                .map(|(_, n)| (item, n))
        })
    }

    fn journal(&mut self, text: &str, now: u64) {
        if text.starts_with("You fail to ") {
            self.progress.failed += 1;
            return;
        }
        let empty = matches!(
            text,
            "There is no ore left here."
                | "That tree has already been felled."
                | "That carcass is gone."
        );
        if empty {
            self.progress.depleted += 1;
        } else if text.contains("cannot")
            || text.contains("within sight")
            || text.starts_with("Only the hunter")
            || text.starts_with("Move closer")
        {
            self.progress.rejected += 1;
        } else {
            return;
        }
        if let Some(t) = self.target.take() {
            self.avoid.insert(t, now + if empty { 600 } else { 80 });
        }
        self.blocked_until = now + 20;
    }

    pub fn observe(&mut self, text: &[u8], now: u64) -> Result<bool> {
        let f: Frame = serde_json::from_slice(text)?;
        let initial = match f.kind.as_str() {
            "line" => {
                self.journal(&f.text, now);
                return Ok(false);
            }
            "state" => {
                ensure!(
                    f.me == self.me && f.actors.iter().any(|a| a.id == self.me),
                    "Wrong identity for {}",
                    self.id
                );
                self.residents.clear();
                true
            }
            "delta" => {
                ensure!(f.base == self.tick, "Missing delta for {}", self.id);
                false
            }
            _ => return Ok(false),
        };
        self.tick = f.tick;
        if let Some(p) = PROBE.get()
            && p.first
                .get()
                .is_some_and(|first| (*first..*first + p.settings.ticks()).contains(&self.tick))
        {
            self.progress.actor_entries += f.added.len() as u64;
            self.progress.actor_exits += f.removed.len() as u64;
            self.progress.movement_updates += f.moves.len() as u64;
        }
        let old_hp = self.hp;
        let old_axe = self.axe;
        let old_axes = self.inventory.axes;
        for id in f.removed {
            self.residents.remove(&id);
        }
        for a in f.actors.into_iter().chain(f.added) {
            let tile = Tile::new(a.x, a.z);
            if a.id == self.me {
                self.tile = tile;
                self.axe = a.axe;
            } else if a.kind.as_deref() == Some("deer") {
                self.residents.insert(a.id, (tile, false));
            } else if a.kind.as_deref() == Some("villager")
                && a.name.split_whitespace().last().is_some_and(|s| {
                    s.eq_ignore_ascii_case("trader") || s.eq_ignore_ascii_case("merchant")
                })
            {
                self.residents.insert(a.id, (tile, true));
            }
        }
        for (id, x, z, floor, ..) in f.moves {
            let tile = Tile { x, z, floor };
            if id == self.me {
                self.progress.moves += u64::from(self.tile != tile);
                self.tile = tile;
            } else if let Some((at, _)) = self.residents.get_mut(&id) {
                *at = tile;
            }
        }
        for (id, axe, _) in f.hands {
            if id == self.me {
                self.axe = axe;
            }
        }
        ensure!(!initial || f.vitals.is_some(), "Missing private health");
        if let Some(vitals) = f.vitals {
            self.hp = vitals.hp;
        }
        if let Some(busy) = f.goal {
            self.busy = busy;
        }
        if let Some(corpses) = f.corpses {
            self.corpses = corpses;
        }
        let old_coins = self.coins;
        if let Some(coins) = f.coins {
            self.coins = coins;
        }
        if let Some(bag) = f.inventory {
            let previous = std::mem::replace(&mut self.inventory, bag);
            if !initial {
                for (id, n) in self.inventory.stacks() {
                    if matches!(id, "ore" | "logs" | "hide") {
                        let before = previous
                            .stacks()
                            .find(|(key, _)| *key == id)
                            .map_or(0, |(_, v)| v);
                        self.progress.collected += u64::from(n.saturating_sub(before));
                    }
                }
                if self.selling
                    && self.coins > old_coins
                    && previous.stacks().any(|(id, n)| {
                        self.inventory
                            .stacks()
                            .find(|(key, _)| *key == id)
                            .is_none_or(|(_, v)| v < n)
                    })
                {
                    self.progress.sales += 1;
                    self.progress.coins += u64::from(self.coins - old_coins);
                    self.selling = self.goods().is_some();
                }
            }
        }
        if !initial {
            if self.hp != old_hp {
                self.healed
                    .push((self.tick, i32::from(self.hp) - i32::from(old_hp)));
            }
            if !old_axe && self.axe && old_axes == 1 && self.inventory.axes == 0 {
                self.equipped = Some(self.tick);
            }
            if old_axe && !self.axe && old_axes == 0 && self.inventory.axes == 1 {
                self.followup = Some(self.tick);
            }
        }
        Ok(initial)
    }

    fn travel(t: Tile) -> Input {
        Input::Move {
            x: t.x,
            z: t.z,
            run: true,
        }
    }

    fn nearest(&self, trader: bool) -> Option<(String, Tile)> {
        self.residents
            .iter()
            .filter(|(_, (_, is_trader))| *is_trader == trader)
            .min_by_key(|(_, (at, _))| self.tile.distance(*at))
            .map(|(id, (at, _))| (id.clone(), *at))
    }

    pub fn decide(&mut self, terrain: &Terrain, b: &Behavior, now: u64) -> Option<Input> {
        if self.role == Role::Idle || self.busy {
            return None;
        }
        if self.blocked_until > now {
            self.progress.blocked_ticks += b.think_ticks;
            return None;
        }
        self.avoid.retain(|_, until| *until > now);
        if let Some((item, count)) = self.goods()
            && (self.selling || count >= b.sell_at)
        {
            self.selling = true;
            if let Some((id, t)) = self.nearest(true) {
                if self.tile.distance(t) <= 4 {
                    return Some(Input::Trade {
                        id,
                        item: item.into(),
                        count,
                        buy: false,
                    });
                }
                return Some(Self::travel(t));
            }
            return terrain.market.map(Self::travel);
        }
        match self.role {
            Role::Idle => None,
            Role::Wanderer => Some(Self::travel(
                terrain.starts[self.rng.index(terrain.starts.len())],
            )),
            Role::Miner | Role::Lumberjack => {
                let mining = self.role == Role::Miner;
                let sites = if mining {
                    &terrain.mountains
                } else {
                    &terrain.trees
                };
                let t = self.target.or_else(|| {
                    sites
                        .iter()
                        .filter(|t| !self.avoid.contains_key(t))
                        .min_by_key(|&&t| self.tile.distance(t))
                        .copied()
                })?;
                self.target = Some(t);
                if self.tile.distance(t) > 5 {
                    return Some(Self::travel(terrain.approach[&t]));
                }
                self.progress.attempts += 1;
                Some(if mining {
                    Input::Gather { x: t.x, z: t.z }
                } else {
                    Input::Chop {
                        x: t.x,
                        z: t.z,
                        run: true,
                    }
                })
            }
            Role::Fighter => {
                if let Some(c) = self
                    .corpses
                    .iter()
                    .filter(|c| {
                        let t = Tile::new(c.x, c.z);
                        self.tile.distance(t) <= 5 && !self.avoid.contains_key(&t)
                    })
                    .min_by_key(|c| self.tile.distance(Tile::new(c.x, c.z)))
                {
                    self.target = Some(Tile::new(c.x, c.z));
                    self.progress.attempts += 1;
                    return Some(Input::Skin { id: c.id });
                }
                if let Some((id, t)) = self.nearest(false) {
                    return Some(if self.tile.distance(t) <= 5 {
                        Input::Attack { id }
                    } else {
                        Self::travel(t)
                    });
                }
                self.progress.blocked_ticks += b.think_ticks;
                self.blocked_until = now + 60;
                let site = terrain.hunting[self.rng.index(terrain.hunting.len())];
                Some(Self::travel(site))
            }
        }
    }
}
