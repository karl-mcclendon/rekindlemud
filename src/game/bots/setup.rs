use super::*;
use crate::world::{Grave, Look, SKILLS};

pub struct Rng(pub u64);
impl Rng {
    pub fn index(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 as usize % n
    }

    fn shuffle<T>(&mut self, list: &mut [T]) {
        for i in (1..list.len()).rev() {
            list.swap(i, self.index(i + 1));
        }
    }

    fn look(&mut self) -> Look {
        Look {
            figure: self.index(2) as u8,
            hair: self.index(10) as u8,
            skin: self.index(5) as u8,
            style: self.index(7) as u8,
            glasses: self.index(3) as u8,
            facial_hair: self.index(6) as u8,
            shirt: self.index(8) as u8,
            pants: self.index(8) as u8,
            cloak: self.index(8) as u8,
            boots: self.index(8) as u8,
            hood: self.index(2) == 1,
        }
    }

    fn randomize(&mut self, c: &mut Character) {
        c.stats.str = 10 + self.index(31) as u8;
        c.stats.int = 10 + self.index(31) as u8;
        c.stats.dex = 10 + self.index(31) as u8;
        c.hp = 60 + 4 * c.stats.str as u16;
        c.stamina = 60 + 4 * c.stats.dex as u16;
        c.coins = self.index(10000) as u32;
        for skill in SKILLS {
            let rank = 1 + self.index(500) as u16;
            c.tenths.insert(
                skill.to_string(),
                if *skill == "Mining" && rank % 50 == 49 {
                    rank - 1
                } else {
                    rank
                },
            );
        }
        for skill in ["Mining", "Lumberjacking", "Skinning"] {
            *c.practice.counter(skill).unwrap() = self.index(20) as u8;
        }
        c.gear.shield = (self.index(2) == 1).then(|| crate::world::Lot::piece("shield", None));
        c.gear.armor[0] = (self.index(2) == 1).then(|| {
            crate::world::Lot::piece(
                "leather_cuirass",
                Some(crate::world::Material::skin(
                    crate::world::items::Species::Deer,
                    35,
                    1000,
                )),
            )
        });
        let mut items:Vec<_>="logs bandage bark boards bread campfire charcoal cloth cooked flour handle hide ingot leather meat pickaxe shield spear straps sword thread wheat wool yarn".split_whitespace().collect();
        self.shuffle(&mut items);
        for &item in items
            .iter()
            .take(6 + self.index(17))
            .chain([&"ore", &"axes"])
        {
            assert!(c.inventory.restore(item, 2 + self.index(60) as u32));
        }
        if self.index(10) == 0 {
            let mut bag = Inventory::default();
            for &item in items.iter().take(4) {
                assert!(bag.restore(item, 1 + self.index(12) as u32));
            }
            c.grave = Some(Box::new(Grave {
                coins: 0,
                tile: c.tile,
                items: bag,
            }));
        }
    }
}

pub struct Player {
    pub account: i64,
    pub role: Role,
    pub token: String,
    pub character: Character,
}

pub async fn create(store: &Store, terrain: Arc<Terrain>, s: Settings) -> Result<Vec<Player>> {
    ensure!(
        terrain.starts.len() >= s.players,
        "Not enough starting tiles"
    );
    let players = store
        .request(move |db| {
            let mut rng = Rng(s.seed);
            let mut roles = s.roles();
            ensure!(
                terrain.market.is_some()
                    || roles
                        .iter()
                        .all(|r| matches!(r, Role::Idle | Role::Wanderer)),
                "Workers require a market"
            );
            rng.shuffle(&mut roles);
            let mut tiles = if s.scenario == Scenario::Reconnect {
                terrain.reconnect.clone()
            } else {
                terrain.starts.clone()
            };
            ensure!(tiles.len() >= s.players, "Insufficient reserved paths");
            rng.shuffle(&mut tiles);
            let mut players = Vec::new();
            for (i, role) in roles.into_iter().enumerate() {
                let (token, digest) = auth::issue();
                let owner = store::register(
                    db,
                    format!("local{i}@example.invalid"),
                    "unused".into(),
                    digest,
                    i64::MAX,
                )?
                .context("Duplicate account")?;
                let name = format!(
                    "Sim{}{}{}",
                    (b'a' + (i / 676) as u8) as char,
                    (b'a' + (i / 26 % 26) as u8) as char,
                    (b'a' + (i % 26) as u8) as char
                );
                let mut c = store::create_character(db, owner.id, 0, name, rng.look())?
                    .context("Duplicate player")?;
                ensure!(c.id == i as i64 + 1, "Expected a fresh database");
                let sites = match role {
                    Role::Miner => Some(&terrain.mountains),
                    Role::Lumberjack => Some(&terrain.trees),
                    Role::Fighter => Some(&terrain.hunting),
                    _ => None,
                };
                c.tile = if let Some(sites) = sites {
                    ensure!(!sites.is_empty(), "No targets for {role:?}");
                    let site = sites[rng.index(sites.len())];
                    let index = tiles
                        .iter()
                        .enumerate()
                        .min_by_key(|(_, t)| t.distance(site))
                        .unwrap()
                        .0;
                    tiles.swap_remove(index)
                } else {
                    tiles.pop().unwrap()
                };
                c.map.clone_from(&terrain.name);
                match s.scenario {
                    Scenario::DirtySave => rng.randomize(&mut c),
                    Scenario::Health => c.hp = 10,
                    Scenario::Equip | Scenario::Reconnect => c.inventory.axes = 1,
                    Scenario::Mixed => {
                        c.coins = s.behavior.starting_coins;
                        if s.behavior.starting_skill > 0 {
                            for skill in ["Mining", "Lumberjacking", "Skinning", "Melee"] {
                                c.tenths.insert(skill.into(), s.behavior.starting_skill);
                            }
                        }
                        match role {
                            Role::Miner => {
                                c.gear.weapon = Some(crate::world::Lot::piece("pickaxe", None))
                            }
                            Role::Lumberjack => {
                                c.gear.weapon = Some(crate::world::Lot::piece("axes", None))
                            }
                            Role::Fighter => {
                                c.gear.weapon = Some(crate::world::Lot::piece("sword", None))
                            }
                            _ => (),
                        }
                    }
                    Scenario::Idle | Scenario::Crowd => (),
                }
                players.push(Player {
                    account: owner.id,
                    token,
                    role,
                    character: c,
                });
            }
            Ok(players)
        })
        .await?;
    store.save(
        players.iter().map(|p| p.character.clone()).collect(),
        vec![],
        vec![],
        || {},
    )?;
    let count = players.len();
    let loaded = store
        .request(move |db| store::load_players(db, count))
        .await?;
    ensure!(
        players.iter().map(|p| &p.character).eq(&loaded),
        "Setup did not round-trip"
    );
    Ok(players)
}

pub fn expected_dirty(before: &[Character]) -> Vec<Character> {
    let mut expected = before.to_vec();
    for c in &mut expected {
        c.coins += 1;
        let ore = c
            .inventory
            .stacks()
            .find(|(item, _)| *item == "ore")
            .unwrap()
            .1;
        assert!(c.inventory.restore("ore", ore + 1));
        *c.tenths.get_mut("Mining").unwrap() += 1;
    }
    expected
}

pub async fn verify(store: &Store, expected: &[Character], stage: &str) -> Result<()> {
    let count = expected.len();
    let loaded = store
        .request(move |db| store::load_players(db, count))
        .await?;
    for (actual, want) in loaded.iter().zip(expected) {
        ensure!(
            actual == want,
            "Character {} differs from SQLite {stage}",
            want.id
        );
    }
    Ok(())
}
