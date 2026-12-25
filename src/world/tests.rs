use super::*;
use std::collections::BTreeSet;

fn map() -> Value {
    json!({
        "version":1,
        "name":"Meadow",
        "spawn":{"x":4,"z":4},
        "terrain":vec!["gggggggggggg"; 12],
        "objects":[]
    })
}

fn wide_map() -> Value {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(256); 12]);
    file
}

fn parse(value: &Value) -> Result<Grid> {
    Grid::parse(value.clone())
}

#[test]
fn terrain_heights_round_trip_by_corner() {
    let mut file = map();
    assert!(json!(parse(&file).unwrap()).get("heights").is_none());
    file["terrain"] = json!(vec!["gggggggggggg"; 8]);
    file["heights"] = json!(vec![vec![0.0; 13]; 9]);
    file["heights"][0][0] = json!(-6.0);
    file["heights"][4][5] = json!(2.47);
    file["heights"][8][12] = json!(12.0);
    assert_eq!(parse(&file).unwrap().elevation(Tile::new(4, 4)), 1.235);
    assert_eq!(json!(parse(&file).unwrap())["heights"], file["heights"]);
    for bad in [
        json!(-6.01),
        json!(12.01),
        json!(1.001),
        json!("3"),
        Value::Null,
    ] {
        file["heights"][8][12] = bad;
        assert!(parse(&file).is_err());
    }
    file["heights"][8] = json!(vec![0; 12]);
    assert!(parse(&file).is_err());
    file["heights"] = json!(vec![vec![0; 13]; 8]);
    assert!(parse(&file).is_err());
    file["heights"] = Value::Null;
    assert!(parse(&file).is_err());
}

#[test]
fn terrain_keeps_foundations_and_entries_level() {
    let mut file = map();
    file["objects"] = json!([{"kind":"cabin","x":8,"z":7,"facing":3}]);
    file["heights"] = json!(vec![vec![2; 13]; 13]);
    parse(&file).unwrap();
    file["heights"][7][5] = json!(1);
    assert!(parse(&file).is_err());
    file["heights"][7][5] = json!(2);
    file["heights"][10][11] = json!(1);
    assert!(parse(&file).is_err());
}

#[test]
fn terrain_keeps_the_cut_across_a_shore_corner_level() {
    let mut file = map();
    file["terrain"][1] = json!("ggwggggggggg");
    file["terrain"][2] = json!("gwwwgggggggg");
    file["heights"] = json!(vec![vec![0; 13]; 13]);
    file["heights"][1][5] = json!(1);
    parse(&file).unwrap();
    file["heights"][1][4] = json!(1);
    assert!(parse(&file).is_err());
}

#[test]
fn terrain_keeps_water_and_bridge_spans_at_zero() {
    for vertical in [false, true] {
        let mut file = map();
        let mut rows = vec![vec![b'g'; 12]; 12];
        for i in 2..10 {
            for j in 4..=8 {
                let tile = if j > 4 && j < 8 {
                    b'p'
                } else if i > 2 && i < 9 {
                    b'w'
                } else {
                    b'g'
                };
                if vertical {
                    rows[i][j] = tile
                } else {
                    rows[j][i] = tile
                }
            }
        }
        file["terrain"] = json!(
            rows.into_iter()
                .map(|row| String::from_utf8(row).unwrap())
                .collect::<Vec<_>>()
        );
        file["spawn"] = json!({"x":1,"z":1});
        file["heights"] = json!(vec![vec![0; 13]; 13]);
        parse(&file).unwrap();
        for i in [4, 6] {
            file["heights"][i][i] = json!(1);
            assert!(parse(&file).is_err());
            file["heights"][i][i] = json!(0);
        }
    }
}

fn character(id: i64) -> Character {
    Character::new(id, format!("Player{id}"), Look::default())
}

fn start() -> World {
    let mut world = World::new(parse(&map()).unwrap());
    world.join(1, character(1));
    world.tick();
    world
}

fn settle(world: &mut World) -> Vec<Output> {
    let mut outputs = Vec::new();
    for _ in 0..512 {
        outputs.extend(world.tick());
        if world.players.values().all(|p| p.plan.path.is_empty()) {
            return outputs;
        }
    }
    panic!("Route did not finish");
}

fn command(world: &mut World, text: &str) -> Vec<Output> {
    world.input(1, Input::Command { text: text.into() });
    settle(world)
}

fn messages(outputs: &[Output], conn: u64) -> Vec<Value> {
    outputs
        .iter()
        .filter_map(|item| match item {
            Output::Send(to, text) if *to == conn => Some(serde_json::from_str(text).unwrap()),
            _ => None,
        })
        .collect()
}

fn has_line(outputs: &[Output], conn: u64, needle: &str) -> bool {
    messages(outputs, conn)
        .iter()
        .any(|m| m["type"] == "line" && m["text"].as_str().unwrap().contains(needle))
}

#[test]
fn a_kit_must_be_placed_and_the_fire_can_be_shared_and_reused() {
    let mut world = start();
    let fire = Tile::new(5, 4);
    let mut other = character(2);
    other.inventory.add("logs", 1);
    other.tenths.insert("Carpentry".into(), 300);
    world
        .players
        .get_mut(&1)
        .unwrap()
        .character
        .tenths
        .insert("Cooking".into(), 450);
    world.join_at(2, other, Some((5, 5)));
    let bag = &mut world.players.get_mut(&1).unwrap().character.inventory;
    bag.add("campfire", 2);
    bag.add("meat", 6);
    world.craft(1, "cooked", None);
    assert!(world.players[&1].plan.job.is_none());
    for tile in [
        Tile::new(4, 4),
        Tile::new(5, 5),
        Tile::new(8, 4),
        Tile::new(i16::MIN, 4),
    ] {
        world.place(1, "campfire", tile);
    }
    world.place(1, "meat", fire);
    assert!(world.ground.campfires.is_empty());
    world.place(1, "campfire", fire);
    world.place(1, "campfire", fire);
    assert_eq!(world.ground.campfires.len(), 1);
    assert_eq!(world.players[&1].character.inventory.count("campfire"), 1);
    world.craft(2, "charcoal", Some(fire));
    for _ in 0..2 {
        world.craft(1, "cooked", Some(fire));
        for _ in 0..30 {
            world.tick();
        }
    }
    assert_eq!(world.players[&2].character.inventory.count("charcoal"), 2);
    assert_eq!(world.players[&1].character.inventory.count("cooked"), 4);
    world.craft(1, "cooked", Some(fire));
    world.tick();
    assert!(world.players[&1].plan.activity.is_some());
    world.now = world.ground.campfires[0].expires - 1;
    world.tick();
    assert!(world.ground.campfires.is_empty());
    let p = &world.players[&1];
    assert!(p.plan.job.is_none());
    assert_eq!(p.character.inventory.count("meat"), 2);
    assert_eq!(p.character.inventory.count("campfire"), 1);
}

#[test]
fn roasting_uses_the_chosen_heat_source_and_consumes_only_meat() {
    for (kind, tile, start) in [
        ("hearth", (8, 7), (8, 8)),
        ("oven", (8, 7), (8, 8)),
        ("forge", (10, 12), (10, 13)),
        ("forge", (4, 7), (5, 7)),
        ("lodge", (8, 3), (8, 4)),
        ("bakery", (4, 7), (5, 7)),
    ] {
        let mut file = map();
        file["terrain"] = json!(vec!["g".repeat(16); 16]);
        file["spawn"]["x"] = json!(2);
        file["objects"] = json!([{"kind":kind,"x":8,"z":7},{"kind":"sawbench","x":2,"z":5}]);
        let mut world = World::new(parse(&file).unwrap());
        let mut hunter = character(1);
        hunter.inventory.add("meat", 2);
        hunter.tenths.insert("Cooking".into(), 450);
        world.join_at(1, hunter, Some(start));
        world.craft(1, "cooked", Some(Tile::new(2, 5)));
        assert!(world.players[&1].plan.job.is_none());
        let target = Tile::new(tile.0, tile.1);
        world.craft(1, "cooked", Some(target));
        for _ in 0..96 {
            world.tick();
        }
        let p = &world.players[&1];
        assert_eq!(
            p.character.inventory.count("cooked"),
            2,
            "{kind} {target:?}"
        );
        assert_eq!(p.character.inventory.count("meat"), 0);
        assert_eq!(p.position().distance(target), 1);
    }
}

#[test]
fn map_limits_use_unicode_for_text_and_ascii_for_terrain() {
    for (width, height) in [
        (8, 8),
        (384, 8),
        (8, 384),
        (192, 192),
        (256, 256),
        (384, 384),
    ] {
        let mut file = map();
        file["name"] = json!("é".repeat(48));
        file["terrain"] = json!(vec!["g".repeat(width); height]);
        let world = World::new(parse(&file).unwrap());
        assert_eq!(
            serde_json::from_str::<Value>(&world.frame()).unwrap(),
            json!({"type":"world","world":file})
        );
    }
}

#[test]
fn routes_and_spawn_ranges_use_the_full_map() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(384); 384]);
    file["spawn"] = json!({"x":0,"z":0});
    file["arrival"] = rect(0, 0, 384, 384);
    file["spawns"] = json!([resident(
        "deer",
        "Herd",
        1,
        rect(383, 382, 1, 1),
        rect(0, 0, 384, 384)
    )]);
    let grid = parse(&file).unwrap();
    let corner = Tile::new(383, 383);
    assert_eq!(grid.bounds().tiles(0).last(), Some(corner));
    assert!(grid.occupied(Tile::new(383, 382)));
    assert_eq!(grid.step(corner, 0, -1), None);
    assert_eq!(grid.step(corner, 1, 0), None);
    for goal in [corner, Tile::new(383, 255)] {
        let path = grid.route(grid.spawn, goal).unwrap();
        assert_eq!(path.len(), 383);
        assert_eq!(path.back(), Some(&goal));
    }
    file["terrain"][256] = json!("m".repeat(384));
    let grid = parse(&file).unwrap();
    assert!(grid.route(grid.spawn, corner).is_none());
}

#[test]
fn a_new_arrival_can_reap_wheat_and_buy_a_spare_axe_in_the_valley() {
    let mut world = World::load(std::path::Path::new("data/world.json")).unwrap();
    assert!(world.ground.axes.is_empty());
    world.join(1, character(1));
    let wheat: Vec<_> = world
        .grid
        .sites
        .iter()
        .filter_map(|(&tile, &kind)| (kind == "wheat").then_some(tile))
        .take(8)
        .collect();
    assert_eq!(wheat.len(), 8);
    for (i, tile) in wheat.into_iter().enumerate() {
        world.gather(1, tile);
        for _ in 0..2048 {
            if world.players[&1].plan.job.is_none() {
                break;
            }
            world.tick();
        }
        assert_eq!(
            world.players[&1].character.inventory.count("wheat"),
            (i as u32 + 1) * 2
        );
    }
    let trader = world
        .residents
        .iter()
        .position(|r| r.shop == Some(super::market::Shop::General))
        .unwrap();
    let id = world.residents[trader].id.clone();
    world.approach(1, trader);
    for _ in 0..2048 {
        if world.players[&1].plan.path.is_empty() {
            break;
        }
        world.tick();
    }
    world.trade(1, &id, "wheat", false, 16);
    world.trade(1, &id, "axes", true, 1);
    assert_eq!(world.players[&1].character.inventory.axes, 2);
}

#[test]
fn invalid_maps_rejected_before_simulation() {
    for (field, value) in [
        ("version", json!(2)),
        ("name", json!("")),
        ("name", json!("   ")),
        ("name", json!(" trailing ")),
        ("name", json!("é".repeat(49))),
        ("terrain", json!([])),
        ("terrain", json!(vec!["ggggggg"; 8])),
        ("terrain", json!(vec!["gggggggg"; 7])),
        ("terrain", json!(vec!["gggggggg"; 385])),
        ("terrain", json!(vec!["g".repeat(385); 8])),
        ("terrain", json!(vec!["ggggggxg"; 8])),
        ("terrain", json!(vec!["ggggggé"; 8])),
        ("terrain", json!(vec!["wwwwwwww"; 8])),
        ("spawn", json!([1, 2])),
        ("spawn", json!({"x":-1,"z":0})),
        ("spawn", json!({"x":12,"z":0})),
        ("spawn", json!({"x":0,"z":12})),
        ("spawn", json!({"x":1.5,"z":0})),
        ("spawn", json!({"x":0,"z":0,"extra":1})),
        ("objects", json!([{"kind":"stone","x":0,"z":0}])),
        ("objects", json!([["tree", 1, 2]])),
        ("objects", json!([{"kind":{"tree":null},"x":1,"z":2}])),
        ("objects", json!([{"kind":"rock","x":0,"z":12}])),
        ("objects", json!([{"kind":"bush","x":4,"z":4}])),
        ("objects", json!([{"kind":"tree","x":0,"z":0,"extra":1}])),
        (
            "objects",
            json!([{"kind":"wall","x":1,"z":0},{"kind":"rock","x":1,"z":0}]),
        ),
        ("description", json!("Old location text.")),
        ("extra", json!(1)),
        ("blocked", json!([])),
    ] {
        let mut file = map();
        file[field] = value;
        assert!(
            parse(&file).is_err(),
            "Unexpectedly accepted {field} = {}",
            file[field]
        );
    }
    let mut file = map();
    file["terrain"][0] = json!("gggggggg");
    assert!(parse(&file).is_err());
    file["terrain"][0] = json!("wwwwwwwwwwww");
    file["objects"] = json!([{"kind":"bush","x":0,"z":0}]);
    assert!(parse(&file).is_err());
    for field in ["version", "name", "spawn", "terrain", "objects"] {
        let mut file = map();
        file.as_object_mut().unwrap().remove(field);
        assert!(parse(&file).is_err());
    }
}

#[test]
fn appearance_limits() {
    let maximum = json!({
        "skin":4, "style":6, "figure":1, "hair":9, "facialHair":5, "glasses":2,
        "hood":true, "shirt":21, "pants":21, "boots":21, "cloak":21,
    });
    let look: Look = serde_json::from_value(maximum.clone()).unwrap();
    assert_eq!(json!(look), maximum);
    for figure in 0..=1 {
        for style in 0..=look.style {
            assert!(
                Look {
                    figure,
                    style,
                    ..look
                }
                .valid()
            );
        }
    }
    for (key, value) in maximum.as_object().unwrap() {
        if let Some(limit) = value.as_u64() {
            let mut invalid = maximum.clone();
            invalid[key] = json!(limit + 1);
            assert!(
                !serde_json::from_value::<Look>(invalid).unwrap().valid(),
                "{key}"
            );
        }
    }
}

#[test]
fn removing_clothing_preserves_combat_gear_and_empty_slots_across_reload() {
    let mut world = World::new(parse(&map()).unwrap());
    let mut avatar = Character::new(
        1,
        "Birch".into(),
        Look {
            cloak: 4,
            ..Look::default()
        },
    );
    avatar.gear.weapon = Some(crate::world::Lot::piece("spear", None));
    avatar.gear.armor[0] = Some(crate::world::Lot::piece(
        "leather_cuirass",
        Some(crate::world::Material::skin(
            crate::world::items::Species::Deer,
            35,
            1000,
        )),
    ));
    avatar.gear.shield = Some(crate::world::Lot::piece("shield", None));
    world.join(1, avatar);
    for item in ["shirt:0", "pants:0", "boots:0", "cloak:4"] {
        world.use_item(1, item);
    }
    let saved = world.leave(1).unwrap();
    world.join(1, saved);
    let c = &world.players[&1].character;
    assert_eq!(
        json!(c.gear.appearance()),
        json!({"armor":{"torso":"leather_cuirass"}, "shield":true, "weapon":"spear", "clothes":{}})
    );
    assert_eq!(
        json!(c.inventory),
        json!({"axes":1, "knife":1, "logs":0, "shirt:0":1, "pants:0":1, "boots:0":1, "cloak:4":1})
    );
}

#[test]
fn changing_shirts_swaps_the_exact_dye_and_updates_nearby_players() {
    let mut world = start();
    let other = Character::new(
        2,
        "Oren".into(),
        Look {
            shirt: 2,
            ..Look::default()
        },
    );
    world.join_at(2, other, Some((5, 4)));
    world.tick();
    for item in ["shirt:1", "shirt:22", "shirt:02", "shirt"] {
        world.use_item(2, item);
        let out = world.tick();
        assert!(has_line(&out, 2, "item") || has_line(&out, 2, "material"));
        assert!(messages(&out, 1).is_empty());
    }
    world.use_item(2, "shirt:2");
    let removed = world.tick();
    assert!(has_line(&removed, 2, "Stowed Ochre shirt."));
    let observer = &messages(&removed, 1)[0];
    assert_eq!(
        observer["effects"][0][1]["clothes"],
        json!({"pants":0, "boots":0, "cloak":0})
    );
    assert!(observer.get("inventory").is_none());
    world.give(2, "p1", "shirt:2", 1);
    world.use_item(1, "shirt:2");
    let changed = world.tick();
    assert!(has_line(&changed, 1, "Equipped Ochre shirt."));
    assert_eq!(
        json!(world.players[&2].character.inventory),
        json!(Inventory::starter())
    );
    let c = &world.players[&1].character;
    assert_eq!(
        json!(c.inventory),
        json!({"axes":1, "knife":1, "logs":0, "shirt:0":1})
    );
    assert_eq!(json!(c.gear.appearance())["clothes"]["shirt"], 2);
    world.drop_item(1, "shirt:0", 1);
    world.input(2, Input::Take { x: 4, z: 4 });
    world.tick();
    assert_eq!(world.players[&2].character.inventory.count("shirt:0"), 1);
}

#[test]
fn defeat_and_reload_keep_each_garment_in_the_grave_until_recovered() {
    let mut world = World::new(parse(&map()).unwrap());
    let look = Look {
        shirt: 3,
        pants: 4,
        boots: 5,
        cloak: 6,
        ..Look::default()
    };
    world.join(1, Character::new(1, "Rowan".into(), look));
    world.use_item(1, "boots:5");
    world.defeat(1);
    let saved = world.leave(1).unwrap();
    world.join(1, saved);
    let c = &world.players[&1].character;
    assert_eq!(json!(c.gear.appearance())["clothes"], json!({}));
    assert_eq!(c.inventory, Inventory::default());
    world.reclaim(1);
    for item in ["shirt:3", "pants:4", "boots:5", "cloak:6"] {
        assert_eq!(world.players[&1].character.inventory.count(item), 1);
        world.use_item(1, item);
    }
    let c = &world.players[&1].character;
    assert_eq!(c.gear.clothes, look.into());
    assert_eq!(json!(c.inventory), json!(Inventory::starter()));
}

#[test]
fn water_and_scenery_block_paths_and_diagonal_corner_cutting() {
    let mut file = map();
    file["terrain"][0] = json!("gdpswwwwwwww");
    file["objects"] = json!([
        {"kind":"tree","x":5,"z":4},
        {"kind":"rock","x":4,"z":5},
        {"kind":"wall","x":5,"z":3},
        {"kind":"bush","x":6,"z":4}
    ]);
    let grid = parse(&file).unwrap();
    for x in 0..4 {
        assert!(grid.open(Tile::new(x, 0)));
    }
    for t in [
        Tile::new(4, 0),
        Tile::new(5, 4),
        Tile::new(4, 5),
        Tile::new(5, 3),
        Tile::new(6, 4),
        Tile::new(-1, 0),
        Tile::new(i16::MAX, i16::MIN),
    ] {
        assert!(grid.route(grid.spawn, t).is_none());
    }
    assert_eq!(grid.step(grid.spawn, 1, 1), None);
    assert_eq!(grid.step(grid.spawn, i16::MIN, i16::MAX), None);
    assert_eq!(grid.step(grid.spawn, 1, -1), Some(Tile::new(4, 3)));
    let goal = Tile::new(5, 5);
    let path = grid.route(grid.spawn, goal).unwrap();
    assert!(path.len() > 2);
    let mut t = grid.spawn;
    for next in path {
        assert_eq!(grid.step(t, next.x - t.x, next.z - t.z), Some(next));
        t = next;
    }
    assert_eq!(t, goal);
    file["terrain"][7] = json!("wwwwwwwwwwww");
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, character(1));
    world.input(
        1,
        Input::Move {
            x: 1,
            z: 2,
            run: false,
        },
    );
    for (x, z) in [(4, 8), (5, 4), (0, 7), (-1, 2)] {
        world.input(1, Input::Move { x, z, run: true });
        assert!(has_line(&world.tick(), 1, "cannot reach"));
        assert_eq!(world.players[&1].position(), world.grid.spawn);
    }
}

#[test]
fn editing_the_map_cannot_strand_a_grave() {
    let mut original = start();
    let death = Tile::new(4, 9);
    let c = &mut original.players.get_mut(&1).unwrap().character;
    c.tile = death;
    assert!(c.inventory.restore("leather_cuirass", 1));
    original.defeat(1);
    let saved = original.leave(1).unwrap();
    for row in [None, Some(7_usize), Some(9)] {
        let mut file = map();
        if let Some(row) = row {
            file["terrain"][row] = json!("wwwwwwwwwwww");
        }
        let mut world = World::new(parse(&file).unwrap());
        world.join(1, saved.clone());
        let grave = world.players[&1].character.grave.as_ref().unwrap();
        let expected = if row.is_none() {
            death
        } else {
            world.grid.spawn
        };
        assert_eq!(grave.tile, expected);
        world.recover(1);
        settle(&mut world);
        for _ in 0..=RUN_TICKS {
            world.tick();
        }
        let c = &world.players[&1].character;
        assert!(c.grave.is_none());
        assert_eq!(c.inventory.count("leather_cuirass"), 1);
    }
}

#[test]
fn diagonal_land_and_water_strips_connect_in_all_four_directions() {
    for (dx, dz) in [(-1, -1), (-1, 1), (1, -1), (1, 1)] {
        let start = Tile::new(if dx > 0 { 0 } else { 7 }, if dz > 0 { 0 } else { 7 });
        let end = start.offset(7 * dx, 7 * dz);
        let crossing = start.offset(3 * dx, 3 * dz);
        let mut file = map();
        file["spawn"] = json!(start);
        let mut land = vec!["w".repeat(8); 8];
        let mut water = vec!["g".repeat(8); 8];
        for i in 0..8 {
            let tile = start.offset(i * dx, i * dz);
            let x = tile.x as usize;
            land[tile.z as usize].replace_range(x..=x, "g");
            water[7 - tile.z as usize].replace_range(x..=x, "w");
        }
        file["terrain"] = json!(land);
        let grid = parse(&file).unwrap();
        let mut current = start;
        let path = grid.route(start, end).unwrap();
        assert_eq!(path.len(), 7);
        for next in path {
            assert_eq!(grid.step(current, dx, dz), Some(next));
            current = next;
        }
        assert_eq!(current, end);
        file["terrain"] = json!(water);
        let grid = parse(&file).unwrap();
        assert_eq!(grid.step(crossing, dx, dz), None);
        assert!(grid.route(start, end).is_none());
    }
}

#[test]
fn equal_land_and_water_counts_favor_paving_dirt_and_sand() {
    let mut file = map();
    for ground in ['g', 'p', 'd', 's'] {
        let rows: Vec<String> = (0..8)
            .map(|z| {
                (0..8)
                    .map(|x| if (x + z) % 2 == 0 { ground } else { 'w' })
                    .collect()
            })
            .collect();
        file["terrain"] = json!(rows);
        let grid = parse(&file).unwrap();
        let next = grid.spawn.offset(1, 1);
        let linked = ground != 'g';
        assert_eq!(grid.step(grid.spawn, 1, 1), linked.then_some(next));
        assert_eq!(
            grid.route(grid.spawn, next).is_some_and(|p| p.len() == 1),
            linked
        );
    }
}

#[test]
fn a_single_water_flank_requires_matching_ground_and_no_scenery() {
    let mut file = map();
    file["terrain"][4] = json!("gggggwgggggg");
    let grid = parse(&file).unwrap();
    let to = Tile::new(5, 5);
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(to));
    assert_eq!(grid.route(grid.spawn, to).unwrap().len(), 1);
    file["terrain"][5] = json!("gggggdgggggg");
    let grid = parse(&file).unwrap();
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(Tile::new(4, 5)));
    assert_eq!(grid.route(grid.spawn, to).unwrap().len(), 2);
    file["terrain"][5] = json!("gggggggggggg");
    for kind in ["wall", "rock", "tree", "bush"] {
        file["objects"] = json!([{"kind":kind,"x":4,"z":5}]);
        let grid = parse(&file).unwrap();
        assert_eq!(grid.step(grid.spawn, 1, 1), None);
        assert!(grid.route(grid.spawn, to).unwrap().len() > 1);
    }
}

#[test]
fn terrain_joins_round_trip_only_when_present() {
    let mut file = map();
    file["joins"] = json!([]);
    let world = World::new(parse(&file).unwrap());
    assert_eq!(
        serde_json::from_str::<Value>(&world.frame()).unwrap()["world"],
        map()
    );
    for z in 0..12 {
        file["terrain"][z] = json!(if z % 2 == 0 {
            "pg".repeat(6)
        } else {
            "gp".repeat(6)
        });
    }
    file["joins"] = json!([
        {"x":11,"z":11,"mode":"nw-se"},
        {"x":1,"z":1,"mode":"ne-sw"},
        {"x":5,"z":3,"mode":"square"}
    ]);
    let world = World::new(parse(&file).unwrap());
    assert_eq!(
        serde_json::from_str::<Value>(&world.frame()).unwrap()["world"],
        file
    );
}

#[test]
fn terrain_joins_require_unique_interior_corners_and_matching_diagonals() {
    let mut file = map();
    file["terrain"][4] = json!("ggggdpgggggg");
    file["terrain"][5] = json!("ggggsdgggggg");
    for joins in [
        json!(null),
        json!({}),
        json!([[5, 5, "square"]]),
        json!([{"x":5,"z":5,"mode":{"square":null}}]),
        json!([{"x":5,"z":5,"mode":"automatic"}]),
        json!([{"x":5,"z":5,"mode":"ne-sw"}]),
        json!([{"x":5,"z":5,"mode":"square","extra":1}]),
        json!([{"x":5,"z":5,"mode":"square"},{"x":5,"z":5,"mode":"nw-se"}]),
        json!([{"x":5,"z":5.5,"mode":"nw-se"}]),
        json!([{"x":0,"z":5,"mode":"square"}]),
        json!([{"x":5,"z":0,"mode":"square"}]),
        json!([{"x":12,"z":5,"mode":"square"}]),
        json!([{"x":5,"z":12,"mode":"square"}]),
    ] {
        file["joins"] = joins;
        assert!(parse(&file).is_err(), "Accepted {}", file["joins"]);
    }
    file["joins"] = json!([{"x":5,"z":5,"mode":"square"}]);
    assert!(parse(&file).is_ok());
    file["terrain"][5] = json!("ggggswgggggg");
    assert!(parse(&file).is_err());
    file["terrain"][5] = json!("ggggddgggggg");
    let grid = parse(&file).unwrap();
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(Tile::new(5, 5)));
    file["terrain"][5] = json!("ggggdpgggggg");
    assert!(parse(&file).is_err());
    file["terrain"][5] = json!("ggggpsgggggg");
    file["joins"] = json!([{"x":5,"z":5,"mode":"nw-se"}]);
    assert!(parse(&file).is_err());
    file["joins"] = json!([{"x":5,"z":5,"mode":"ne-sw"}]);
    assert!(parse(&file).is_ok());
    let mut flat = map();
    for mode in ["nw-se", "ne-sw", "square"] {
        flat["joins"] = json!([{"x":5,"z":5,"mode":mode}]);
        assert!(parse(&flat).is_err());
    }
}

#[test]
fn pond_corners_allow_only_the_matching_diagonal_or_square() {
    let nw = Tile::new(4, 4);
    let ne = Tile::new(5, 4);
    let sw = Tile::new(4, 5);
    let se = Tile::new(5, 5);
    for (diagonal, opposite, a, b, shore, pond) in [
        ("nw-se", "ne-sw", nw, se, sw, ne),
        ("nw-se", "ne-sw", nw, se, ne, sw),
        ("ne-sw", "nw-se", ne, sw, se, nw),
        ("ne-sw", "nw-se", ne, sw, nw, se),
    ] {
        let mut file = map();
        file["spawn"] = json!(a);
        let mut rows = vec!["g".repeat(12); 12];
        let x = pond.x as usize;
        rows[pond.z as usize].replace_range(x..=x, "w");
        file["terrain"] = json!(rows);
        file["joins"] = json!([{"x":5,"z":5,"mode":opposite}]);
        assert!(parse(&file).is_err());
        for mode in [diagonal, "square"] {
            file["joins"][0]["mode"] = json!(mode);
            let grid = parse(&file).unwrap();
            for (from, to) in [(a, b), (b, a)] {
                let step = if mode == diagonal { to } else { shore };
                assert_eq!(grid.step(from, to.x - from.x, to.z - from.z), Some(step));
                let path = grid.route(from, to).unwrap();
                assert_eq!(path.front(), Some(&step));
                assert_eq!(path.len(), if mode == diagonal { 1 } else { 2 });
                assert_eq!(grid.step(from, pond.x - from.x, pond.z - from.z), None);
                assert!(grid.route(from, pond).is_none());
            }
        }
        rows[pond.z as usize].replace_range(x..=x, "g");
        for tile in [a, b, shore] {
            let x = tile.x as usize;
            rows[tile.z as usize].replace_range(x..=x, "w");
        }
        file["terrain"] = json!(rows);
        file["spawn"] = json!(pond);
        for mode in [diagonal, "square"] {
            file["joins"][0]["mode"] = json!(mode);
            let grid = parse(&file).unwrap();
            for water in [a, b, shore] {
                assert_eq!(grid.step(pond, water.x - pond.x, water.z - pond.z), None);
                assert!(grid.route(pond, water).is_none());
            }
        }
    }
}

#[test]
fn explicit_water_crossings_override_automatic_connections_in_both_directions() {
    for (dry, wet, a, b) in [
        ("nw-se", "ne-sw", Tile::new(4, 4), Tile::new(5, 5)),
        ("ne-sw", "nw-se", Tile::new(5, 4), Tile::new(4, 5)),
    ] {
        for background in ["w", "g"] {
            let mut file = map();
            let mut rows = vec![background.repeat(12); 12];
            for t in [a, b] {
                rows[t.z as usize].replace_range(4..6, if t.x == 4 { "gw" } else { "wg" });
            }
            file["terrain"] = json!(rows);
            file["spawn"] = json!(a);
            for (mode, linked) in [
                (None, background == "w"),
                (Some(dry), true),
                (Some(wet), false),
                (Some("square"), false),
            ] {
                if let Some(mode) = mode {
                    file["joins"] = json!([{"x":5,"z":5,"mode":mode}]);
                }
                let grid = parse(&file).unwrap();
                for (from, to) in [(a, b), (b, a)] {
                    assert_eq!(
                        grid.step(from, to.x - from.x, to.z - from.z),
                        linked.then_some(to)
                    );
                    let route = grid.route(from, to);
                    assert_eq!(route.as_ref().is_some_and(|path| path.len() == 1), linked);
                    assert_eq!(route.is_some(), linked || background == "g");
                }
            }
        }
    }
}

#[test]
fn square_blocks_water_shortcuts_but_land_remains_open_and_props_block_every_mode() {
    let mut file = map();
    let to = Tile::new(5, 5);
    file["terrain"][4] = json!("gggggwgggggg");
    file["terrain"][5] = json!("ggggpggggggg");
    file["joins"] = json!([{"x":5,"z":5,"mode":"square"}]);
    let grid = parse(&file).unwrap();
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(Tile::new(4, 5)));
    assert_eq!(grid.route(grid.spawn, to).unwrap().len(), 2);
    file["terrain"][4] = json!("gggggdgggggg");
    let grid = parse(&file).unwrap();
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(to));
    assert_eq!(grid.route(grid.spawn, to).unwrap().len(), 1);
    file["terrain"][4] = json!("gggggwgggggg");
    file["joins"][0]["mode"] = json!("nw-se");
    let grid = parse(&file).unwrap();
    assert_eq!(grid.step(grid.spawn, 1, 1), Some(to));
    for kind in ["tree", "bush", "rock", "wall"] {
        file["objects"] = json!([{"kind":kind,"x":4,"z":5}]);
        let grid = parse(&file).unwrap();
        assert_eq!(grid.step(grid.spawn, 1, 1), None);
        assert!(grid.route(grid.spawn, to).unwrap().len() > 1);
    }
}

#[test]
fn sixteen_travelers_share_one_map_and_start_untrained_on_distinct_tiles() {
    let mut world = World::new(parse(&map()).unwrap());
    for id in 1..=16 {
        world.join(id, character(id as i64));
    }
    assert_eq!(world.players[&1].position(), world.grid.spawn);
    let spawn: BTreeSet<_> = world.players.values().map(Player::position).collect();
    assert_eq!(spawn.len(), 16);
    let out = world.tick();
    let first = &messages(&out, 1)[0];
    let last = &messages(&out, 16)[0];
    assert_eq!(first["actors"], last["actors"]);
    assert_eq!(first["actors"].as_array().unwrap().len(), 16);
    assert_eq!(first["area"], "Meadow");
    assert_eq!(first["me"], "p1");
    assert_eq!(first["stats"], json!({"str":10,"int":10,"dex":10}));
    assert_eq!(first["skills"].as_object().unwrap().len(), SKILLS.len());
    for skill in SKILLS {
        assert_eq!(first["skills"][*skill], 0.0);
    }
    for id in 1..=16 {
        assert_eq!(
            messages(&out, id)[0]["inventory"],
            json!({"axes":1,"knife":1,"logs":0})
        );
    }
    assert_eq!(first["axes"], json!([]));
    assert_eq!(first["stumps"], json!([]));
    assert_eq!(first["stamina"], 100);
    assert_eq!(first["max_stamina"], 100);
    assert_eq!(first["vitals"], json!({"hp":100,"max_hp":100}));
    assert_eq!(first["grave"], Value::Null);
    assert_eq!(first["drops"], json!([]));
    assert_eq!(first["campfires"], json!([]));
    assert_eq!(first["depleted"], json!([]));
    assert_eq!(first["activity"], Value::Null);
    assert_eq!(first["hunting"], false);
    assert_eq!(first["coins"], 0);
    assert_eq!(first["corpses"], json!([]));
    assert_eq!(first.get("next_step"), Some(&Value::Null));
    assert_eq!(first["training"], json!({}));
    assert_eq!(first.as_object().unwrap().len(), 26);
    assert!(world.tick().is_empty());
}

#[test]
fn map_edits_preserve_progress_and_relocate_blocked_characters() {
    let mut avatar = Character::new(
        77,
        "Birch".into(),
        Look {
            cloak: 3,
            ..Look::default()
        },
    );
    avatar.stats = Stats {
        str: 11,
        int: 12,
        dex: 13,
    };
    avatar.tenths.insert("Carpentry".into(), 7);
    let mut world = World::new(parse(&map()).unwrap());
    world.join(1, avatar);
    let out = world.tick();
    let first = &messages(&out, 1)[0];
    assert_eq!(first["me"], "p77");
    assert_eq!(first["actors"][0]["name"], "Birch");
    assert_eq!(first["actors"][0]["cloak"], 3);
    assert_eq!(first["stats"], json!({"str":11,"int":12,"dex":13}));
    assert!((first["skills"]["Carpentry"].as_f64().unwrap() - 0.7).abs() < 0.001);
    assert_eq!(world.players[&1].position(), world.grid.spawn);
    assert!(
        out.iter()
            .any(|o| matches!(o,Output::Save(c) if c.tile==world.grid.spawn))
    );
    command(&mut world, "go 7, 8");
    let saved = world.leave(1).unwrap();
    world.join(2, saved.clone());
    assert_eq!(world.players[&2].position(), Tile::new(7, 8));
    let mut file = map();
    file["objects"] = json!([{"kind":"wall","x":7,"z":8}]);
    let mut changed = World::new(parse(&file).unwrap());
    changed.join(1, saved.clone());
    assert_eq!(changed.players[&1].position(), changed.grid.spawn);
    file["name"] = json!("Glade");
    file["objects"] = json!([]);
    let mut renamed = World::new(parse(&file).unwrap());
    renamed.join(1, saved);
    assert_eq!(renamed.players[&1].position(), renamed.grid.spawn);
}

#[test]
fn giving_items_saves_both_players_and_supersedes_pending_steps() {
    let mut world = start();
    let mut giver = character(2);
    giver.inventory.logs = 2;
    world.join_at(2, giver, Some((3, 5)));
    world.tick();
    world.command(1, "east");
    world.command(2, "east");
    assert!(!world.tick().iter().any(|o| matches!(o, Output::Save(_))));

    world.input(
        2,
        Input::Give {
            to: "p1".into(),
            item: "logs".into(),
            count: 1,
        },
    );
    let saves: Vec<_> = world
        .tick()
        .into_iter()
        .filter_map(|o| match o {
            Output::Save(c) => Some((c.id, c.tile, c.inventory.logs)),
            _ => None,
        })
        .collect();
    assert_eq!(saves, [(1, Tile::new(5, 4), 1), (2, Tile::new(4, 5), 1)]);
    assert!(world.take_position_changes().next().is_none());
}

#[test]
fn held_movement_buffers_one_step_and_interrupts_travel_without_losing_a_tap() {
    let mut world = start();
    let pos = |w: &World| w.players[&1].position();
    let walk = || Input::Step {
        dx: 1,
        dz: 0,
        run: false,
    };
    world.input(1, walk());
    world.input(1, Input::Stop);
    let moved = world.tick();
    assert_eq!(pos(&world), Tile::new(5, 4));
    assert_eq!(messages(&moved, 1)[0]["moves"][0][6], 400);
    for _ in 0..10 {
        world.input(1, walk());
    }
    let queued = world.tick();
    assert_eq!(
        messages(&queued, 1)[0]["next_step"],
        json!({"x":6,"z":4,"step_ms":400,"running":false})
    );
    for _ in 0..WALK_TICKS - 2 {
        world.input(1, walk());
        assert!(messages(&world.tick(), 1).is_empty());
        assert_eq!(pos(&world), Tile::new(5, 4));
    }
    assert_eq!(
        messages(&world.tick(), 1)[0].get("next_step"),
        Some(&Value::Null)
    );
    assert_eq!(pos(&world), Tile::new(6, 4));
    assert!(world.players[&1].plan.path.is_empty());
    world.command(1, "go 0 0");
    world.input(
        1,
        Input::Step {
            dx: 1,
            dz: 1,
            run: true,
        },
    );
    let ran = settle(&mut world);
    assert_eq!(pos(&world), Tile::new(7, 5));
    let last = messages(&ran, 1).pop().unwrap();
    assert_eq!(last["moves"][0][6], 200);
    assert_eq!(last["moves"][0][7], true);
    assert!(messages(&ran, 1).iter().all(|m| m.get("goal").is_none()));
}

#[test]
fn switching_between_a_click_and_a_step_on_the_same_tile_updates_the_marker() {
    let mut world = start();
    world.command(1, "east");
    world.tick();
    let target = Tile::new(6, 4);
    world.move_to(1, target, false);
    assert_eq!(messages(&world.tick(), 1)[0]["goal"], json!(target));
    world.step(1, 1, 0, false);
    assert_eq!(
        messages(&world.tick(), 1)[0].get("goal"),
        Some(&Value::Null)
    );
    world.move_to(1, target, false);
    assert_eq!(messages(&world.tick(), 1)[0]["goal"], json!(target));
}

#[test]
fn planned_destinations_avoid_occupied_and_reserved_tiles() {
    let mut world = start();
    world.join(2, character(2));
    world.join(3, character(3));
    let dest = Tile::new(9, 9);
    for conn in [1, 2, 3] {
        world.input(
            conn,
            Input::Move {
                x: dest.x,
                z: dest.z,
                run: true,
            },
        );
    }
    let targets: BTreeSet<_> = world
        .players
        .values()
        .map(|p| p.plan.path.back().copied().unwrap())
        .collect();
    assert_eq!(targets.len(), 3);
    assert!(targets.contains(&dest));
    settle(&mut world);
    let positions: BTreeSet<_> = world.players.values().map(Player::position).collect();
    assert_eq!(positions.len(), 3);
    let saved = world.leave(1).unwrap();
    let original = saved.tile;
    world.join(4, saved);
    assert_eq!(world.players[&4].position(), original);
}

#[test]
fn recall_cancels_the_route_and_saves_near_spawn() {
    let mut world = start();
    world.command(1, "go 11 11");
    world.tick();
    world.join(2, character(2));
    let out = command(&mut world, "recall");
    let tile = world.players[&1].position();
    assert_ne!(world.players[&2].position(), tile);
    assert!(tile.x.abs_diff(4) <= 1 && tile.z.abs_diff(4) <= 1);
    assert!(messages(&out, 1).iter().any(|m| m["sound"] == "recall"));
    assert!(
        out.iter()
            .any(|o| matches!(o,Output::Save(c) if c.tile==tile))
    );
    assert!(world.players[&1].plan.path.is_empty());
}

#[test]
fn world_chat_commands_and_limits_survive_tab_replacement() {
    let mut world = start();
    world.join(2, character(2));
    world.command(2, "go 11 11");
    settle(&mut world);
    assert!(has_line(
        &command(&mut world, "look"),
        1,
        "No villagers nearby."
    ));
    assert!(has_line(
        &command(&mut world, "where"),
        1,
        "Meadow · (4, 4)"
    ));
    assert!(has_line(&command(&mut world, "who"), 1, "Player2"));
    assert!(has_line(&command(&mut world, "help"), 1, "recall"));
    assert!(has_line(&command(&mut world, "'Hello"), 2, "Hello"));
    assert!(has_line(&command(&mut world, ",waves"), 2, "waves"));
    for _ in 0..6 {
        world.command(1, "say fast");
    }
    let previous = world.leave(1).unwrap();
    world.join(1, previous);
    assert!(has_line(
        &command(&mut world, "say hello"),
        1,
        "Wait a moment"
    ));
    assert!(has_line(
        &command(&mut world, "/missing"),
        1,
        "Unknown command"
    ));
    assert!(has_line(&command(&mut world, &"x".repeat(241)), 1, "240"));
}

fn rect(x: i16, z: i16, w: i16, h: i16) -> Value {
    json!({"x":x,"z":z,"w":w,"h":h})
}

fn resident(kind: &str, name: &str, count: usize, area: Value, range: Value) -> Value {
    json!({"kind":kind,"name":name,"count":count,"area":area,"range":range})
}

fn house() -> Value {
    let mut file = map();
    file["spawn"] = json!({"x":1,"z":1});
    file["objects"] = json!([{"kind":"cabin","x":6,"z":6}]);
    file
}

fn door(open: bool) -> Input {
    serde_json::from_value(json!({"type":"door","x":6,"z":6,"open":open,"run":true})).unwrap()
}

fn hall_door(open: bool) -> Input {
    serde_json::from_value(json!({"type":"door","x":9,"z":9,"open":open,"run":true})).unwrap()
}

fn great_hall(facing: u8) -> Value {
    let mut file = house();
    file["terrain"] = json!(vec!["g".repeat(19); 19]);
    file["objects"] = json!([{"kind":"greathall","x":9,"z":9,"facing":facing}]);
    file
}

#[test]
fn route_searches_recheck_doors_and_stairs_after_success_and_failure() {
    fn assert_shared<T: Send + Sync>() {}
    assert_shared::<World>();
    let mut grid = parse(&great_hall(0)).unwrap();
    let door = grid.doors[0];
    let [bottom, top] = door.stairs.unwrap();
    grid.set_door(door, true);
    let original = grid.route(door.outside, top).unwrap();
    assert!(original.contains(&door.threshold) && original.contains(&bottom));

    grid.set_occupied(bottom, true);
    assert!(grid.route(door.outside, top).is_none());
    grid.set_occupied(bottom, false);
    assert_eq!(grid.route(door.outside, top).unwrap(), original);
    grid.set_door(door, false);
    assert!(grid.route(top, door.outside).is_none());
    grid.set_door(door, true);
    assert!(grid.route(top, door.outside).unwrap().contains(&bottom));
    assert!(grid.route(top, top).unwrap().is_empty());
    assert_eq!(grid.route(door.outside, top).unwrap(), original);
}

#[test]
fn step_previews_wait_at_room_and_floor_boundaries_in_both_directions() {
    let mut world = World::new(parse(&great_hall(0)).unwrap());
    let door = world.grid.doors[0];
    world.grid.set_door(door, true);
    let outside = Tile::new(9, 18);
    let upstairs = Tile::new(3, 11).on(1);
    world.join_at(1, character(1), Some((outside.x, outside.z)));
    world.tick();
    for destination in [upstairs, outside] {
        world.go(1, destination, false);
        let mut transitions = 0;
        let mut preview = Value::Null;
        for _ in 0..400 {
            let output = world.tick();
            for frame in messages(&output, 1) {
                if let Some(next) = frame.get("next_step") {
                    preview = next.clone();
                }
            }
            let player = &world.players[&1];
            let Some(&to) = player.plan.path.front() else {
                break;
            };
            let from = player.position();
            if from.floor != to.floor
                || from == door.outside && to == door.threshold
                || from == door.threshold && to == door.outside
            {
                assert!(preview.is_null());
                if player.step_at == world.now + 1 {
                    transitions += 1;
                }
            } else {
                assert_eq!(preview["x"], to.x);
                assert_eq!(preview["z"], to.z);
            }
        }
        assert_eq!(world.players[&1].position(), destination);
        assert_eq!(transitions, 2);
        assert!(preview.is_null());
    }
}

#[test]
fn great_hall_rotates_its_walls_stairs_and_furnished_floors_together() {
    for (facing, outside, bottom, top) in [
        (0, (9, 17), (3, 11), (3, 6)),
        (1, (17, 9), (11, 3), (6, 3)),
        (2, (9, 1), (3, 7), (3, 12)),
        (3, (1, 9), (7, 3), (12, 3)),
    ] {
        let file = great_hall(facing);
        let grid = parse(&file).unwrap();
        let outside = Tile::new(outside.0, outside.1);
        let bottom = Tile::new(bottom.0, bottom.1);
        let top = Tile::new(top.0, top.1).on(1);
        assert_eq!(
            grid.services().collect::<Vec<_>>(),
            [("Great hall", outside)]
        );
        assert_eq!(grid.doors[0].stairs, Some([bottom, top]));
        let center = Tile::new(9, 9);
        assert!(grid.route(outside, center).is_none());
        assert!(grid.route(outside, top).is_none());
        let mut counts = [0; 2];
        for floor in [0, 1] {
            for x in 2..=16 {
                for z in 2..=16 {
                    let t = Tile::new(x, z).on(floor);
                    if grid.open(t) {
                        assert!(center.distance(t.on(0)) <= 6);
                        assert!(
                            grid.route(center, t).is_some(),
                            "Unreachable tile {t:?}, facing {facing}"
                        );
                        counts[floor as usize] += 1;
                    }
                }
            }
        }
        assert_eq!(counts, [129, 162]);
        assert!(grid.open(bottom.on(1)) && grid.open(top.on(0)));
        let dx = (top.x - bottom.x).signum();
        let dz = (top.z - bottom.z).signum();
        let mut path = vec![bottom];
        path.extend(grid.route(bottom, top).unwrap());
        assert_eq!(path.len(), 6);
        assert_eq!(path[5], top);
        for pair in path.windows(2) {
            assert_eq!(grid.step(pair[0], dx, dz), Some(pair[1]));
            assert_eq!(grid.step(pair[1], -dx, -dz), Some(pair[0]));
        }
        for &t in &path[1..5] {
            assert_eq!(t.floor, 0);
            assert_eq!(grid.neighbors(t).count(), 2);
            assert!(!grid.open(t.on(1)));
            assert_eq!(grid.step(t, dz, -dx), None);
            assert_eq!(grid.step(t, -dz, dx), None);
        }
        assert_eq!(grid.step(top.on(0), -dx, -dz), None);
        let mut world = World::new(grid);
        world.join(1, character(1));
        world.input(1, hall_door(true));
        settle(&mut world);
        assert_eq!(world.players[&1].position(), outside);
        let path = world.grid.route(outside, top).unwrap();
        assert!(path.contains(&world.grid.doors[0].threshold));
        assert!(path.contains(&bottom));
        assert_eq!(
            serde_json::from_str::<Value>(&world.frame()).unwrap()["world"],
            file
        );
    }
}

#[test]
fn stairs_follow_real_steps_and_only_ground_occupants_can_operate_doors() {
    let mut world = World::new(parse(&great_hall(0)).unwrap());
    world.join_at(1, character(1), Some((9, 17)));
    assert!(has_line(&command(&mut world, "up"), 1, "no stairs"));
    command(&mut world, "open");
    command(&mut world, "north");
    assert!(has_line(&command(&mut world, "stairs"), 1, "no stairs"));
    command(&mut world, "go 9 9");
    assert!(has_line(&command(&mut world, "go 6 8"), 1, "cannot reach"));
    command(&mut world, "go 3 11");
    command(&mut world, "north");
    command(&mut world, "east");
    assert_eq!(world.players[&1].position(), Tile::new(3, 10));
    command(&mut world, "down");
    assert_eq!(world.players[&1].position(), Tile::new(3, 11));
    command(&mut world, "north");
    world.input(
        1,
        serde_json::from_value(json!({"type":"stairs","run":true})).unwrap(),
    );
    let ascent = messages(&settle(&mut world), 1);
    assert_eq!(ascent[0]["goal"], json!({"x":3,"z":6,"floor":1}));
    let top = &ascent.last().unwrap()["moves"][0];
    assert_eq!(top[3], 1);
    assert_eq!(top[6], 200);
    assert_eq!(world.players[&1].position(), Tile::new(3, 6).on(1));
    assert!(has_line(&command(&mut world, "go 9 9"), 1, "cannot reach"));
    world.input(
        1,
        Input::Move {
            x: 3,
            z: 11,
            run: false,
        },
    );
    settle(&mut world);
    assert_eq!(world.players[&1].position(), Tile::new(3, 11).on(1));
    command(&mut world, "go 9 15");
    assert!(has_line(&command(&mut world, "close"), 1, "within reach"));
    world.input(1, hall_door(false));
    assert!(world.players[&1].plan.path.contains(&Tile::new(3, 6).on(1)));
    settle(&mut world);
    assert_eq!(world.players[&1].position(), Tile::new(9, 15));
    assert!(!world.grid.open(Tile::new(9, 16)));
}

#[test]
fn upper_floor_visibility_reservations_and_saved_positions_are_independent() {
    let file = great_hall(0);
    let mut world = World::new(parse(&file).unwrap());
    world.join_at(1, character(1), Some((3, 11)));
    command(&mut world, "up");
    let upper = messages(&command(&mut world, "go 9 10"), 1);
    world.join_at(2, character(2), Some((9, 10)));
    let separate = world.tick();
    assert!(messages(&separate, 1).iter().all(|m| m["type"] == "line"));
    let lower = messages(&separate, 2);
    let moved = &upper.last().unwrap()["moves"][0];
    assert_eq!(moved[0], "p1");
    assert_eq!(moved[3], 1);
    let actors = lower[0]["actors"].as_array().unwrap();
    assert_eq!(actors.len(), 1);
    assert_eq!(actors[0]["id"], "p2");
    assert!(actors[0].get("floor").is_none());
    assert_eq!(world.players[&1].position(), Tile::new(9, 10).on(1));
    assert_eq!(world.players[&2].position(), Tile::new(9, 10));
    assert!(messages(&command(&mut world, "say Hello"), 2).is_empty());
    world.command(2, "go 3 9");
    let approaching = messages(&settle(&mut world), 1);
    assert_eq!(approaching[0]["added"][0]["id"], "p2");
    world.command(2, "stairs");
    settle(&mut world);
    world.command(2, "go 9 10");
    settle(&mut world);
    assert_eq!(
        world.players[&2]
            .position()
            .distance(world.players[&1].position()),
        1
    );
    let saved = world.leave(1).unwrap();
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, saved.clone());
    assert_eq!(world.players[&1].position(), Tile::new(9, 10).on(1));
    assert!(has_line(&command(&mut world, "go 9 17"), 1, "cannot reach"));
    command(&mut world, "recall");
    assert_eq!(world.players[&1].position(), world.grid.spawn);
    let mut removed = World::new(parse(&map()).unwrap());
    removed.join(1, saved);
    assert_eq!(removed.players[&1].position(), removed.grid.spawn);
}

#[test]
fn teleport_requires_a_gm_and_an_open_unoccupied_destination() {
    let mut file = wide_map();
    file["terrain"][6] = json!("w".repeat(256));
    let mut world = World::parse(file).unwrap();
    world.join(1, character(1));
    let mut gm = character(2);
    gm.gm = true;
    world.join_at(2, gm, Some((5, 4)));
    world.tick();

    world.input(1, Input::Teleport { x: 200, z: 9 });
    assert!(has_line(&world.tick(), 1, "GM character required"));
    assert_eq!(world.players[&1].position(), Tile::new(4, 4));
    for (x, z) in [(-1, 0), (256, 4), (5, 6), (4, 4)] {
        world.input(2, Input::Teleport { x, z });
        assert!(has_line(&world.tick(), 2, "blocked or occupied"));
        assert_eq!(world.players[&2].position(), Tile::new(5, 4));
    }

    world.command(2, "go 20 4");
    world.tick();
    assert!(!world.players[&2].plan.path.is_empty());
    world.input(2, Input::Teleport { x: 200, z: 9 });
    let output = world.tick();
    let destination = Tile::new(200, 9);
    assert_eq!(world.players[&2].position(), destination);
    assert!(world.players[&2].plan.path.is_empty());
    assert_eq!(messages(&output, 1)[0]["removed"], json!(["p2"]));
    assert!(
        output
            .iter()
            .any(|o| matches!(o, Output::Save(p) if p.id == 2 && p.tile == destination))
    );
}

#[test]
fn movement_and_recall_refresh_both_ends_without_exposing_distant_players() {
    let mut world = World::parse(wide_map()).unwrap();
    world.join(1, character(1));
    world.join_at(2, character(2), Some((127, 4)));
    world.join_at(3, character(3), Some((146, 4)));
    world.tick();

    world.input(
        1,
        Input::Viewport {
            width: 16384,
            height: 16384,
        },
    );
    assert!(has_line(&command(&mut world, "look Player2"), 1, "no one"));
    world.command(2, "say Goodbye");
    world.command(2, "east");
    let crossed = world.tick();
    assert!(messages(&crossed, 1).is_empty());
    assert!(messages(&crossed, 2)[0].get("removed").is_none());
    assert_eq!(messages(&crossed, 3)[0]["moves"][0][1], 128);
    assert!(has_line(&command(&mut world, "look Player2"), 1, "no one"));

    world.command(2, "recall");
    let returned = world.tick();
    assert_eq!(messages(&returned, 1)[0]["added"][0]["id"], "p2");
    assert_eq!(messages(&returned, 2)[0]["added"][0]["id"], "p1");
    assert_eq!(messages(&returned, 2)[0]["removed"], json!(["p3"]));
    assert_eq!(messages(&returned, 3)[0]["removed"], json!(["p2"]));
    assert!(returned.iter().any(
        |o| matches!(o, Output::Save(p) if p.id == 2 && p.tile == world.players[&2].position())
    ));

    world.leave(2);
    let left = world.tick();
    assert_eq!(messages(&left, 1)[0]["removed"], json!(["p2"]));
    assert!(messages(&left, 3).is_empty());
    assert_eq!(messages(&left, 1).len(), 1);
}

#[test]
fn resizing_changes_look_and_targeting_without_changing_live_actors_or_action_reach() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(80); 80]);
    file["spawns"] = json!([
        resident("villager", "Zoe", 1, rect(50, 23, 1, 1), rect(50, 23, 1, 1)),
        resident("deer", "Creek", 1, rect(50, 24, 1, 1), rect(50, 24, 1, 1))
    ]);
    let mut world = World::parse(file).unwrap();
    world.join_at(1, character(1), Some((36, 36)));
    world.join_at(2, character(2), Some((50, 22)));
    world.join_at(3, character(3), Some((51, 21)));
    let joined = world.tick();
    assert_eq!(
        messages(&joined, 1)[0]["actors"].as_array().unwrap().len(),
        5
    );
    assert!(has_line(&command(&mut world, "look Player2"), 1, "no one"));
    assert!(has_line(
        &command(&mut world, "talk Zoe"),
        1,
        "within sight"
    ));
    assert!(has_line(
        &command(&mut world, "attack n2"),
        1,
        "within sight"
    ));
    world.command(2, "say Hello");
    assert!(has_line(&world.tick(), 1, "Hello"));

    world.input(
        1,
        Input::Viewport {
            width: 3840,
            height: 2160,
        },
    );
    assert!(world.tick().is_empty());
    assert!(has_line(&command(&mut world, "look Player2"), 1, "is at"));
    assert!(has_line(&command(&mut world, "look Player3"), 1, "no one"));
    world.command(2, "say Hello again");
    let spoken = world.tick();
    assert_eq!(messages(&spoken, 1)[0]["speaker"], "p2");
    assert!(has_line(&command(&mut world, "say Welcome"), 2, "Welcome"));

    world.command(1, "talk Zoe");
    assert_eq!(world.players[&1].plan.talk, Some(0));
    assert!(!world.players[&1].plan.path.is_empty());
    world.command(1, "stop");
    let hp = world.residents[1].hp;
    world.input(1, Input::Attack { id: "n2".into() });
    assert_eq!(world.players[&1].plan.hunt, Some(1));
    world.tick();
    assert_eq!(world.residents[1].hp, hp);
    world.command(1, "stop");
    world.input(
        1,
        Input::Viewport {
            width: 1440,
            height: 900,
        },
    );
    assert!(has_line(&command(&mut world, "look Player2"), 1, "no one"));
}

#[test]
fn simultaneous_crossings_compare_old_and_new_positions_for_both_participants() {
    let mut world = World::parse(wide_map()).unwrap();
    world.join_at(1, character(1), Some((127, 4)));
    world.join_at(2, character(2), Some((103, 4)));
    world.join_at(3, character(3), Some((153, 4)));
    world.join_at(4, character(4), Some((152, 4)));
    world.tick();

    world.command(1, "east");
    world.command(2, "east");
    world.command(3, "west");
    world.leave(4);
    let crossed = world.tick();
    let update = &messages(&crossed, 1)[0];
    assert_eq!(update["moves"].as_array().unwrap().len(), 2);
    assert_eq!(update["moves"][0][0], "p1");
    assert_eq!(update["moves"][1][0], "p2");
    assert_eq!(update["added"].as_array().unwrap().len(), 1);
    assert_eq!(update["added"][0]["id"], "p3");
    assert_eq!(update["added"][0]["x"], 152);
    assert!(update.get("removed").is_none());

    world.leave(2);
    world.join_at(5, character(4), Some((152, 4)));
    let exchanged = world.tick();
    assert_eq!(messages(&exchanged, 1)[0]["removed"], json!(["p2"]));
    assert_eq!(messages(&exchanged, 1)[0]["added"][0]["id"], "p4");
    assert_eq!(messages(&exchanged, 5)[0]["type"], "state");
}

#[test]
fn deltas_skip_idle_ticks_and_use_each_viewers_last_delivered_tick() {
    let mut world = start();
    world.join_at(2, character(2), Some((2, 1)));
    let joined = world.tick();
    let added = &messages(&joined, 1)[0];
    assert_eq!(added["base"], 1);
    assert_eq!(added["added"][0]["id"], "p2");
    assert_eq!(messages(&joined, 2)[0]["type"], "state");

    world.command(1, "east");
    let step = world.tick();
    let expected = json!({
        "type":"delta", "base":2, "tick":3,
        "moves":[["p1",5,4,0,1,0,400,false]]
    });
    for conn in [1, 2] {
        assert_eq!(messages(&step, conn), std::slice::from_ref(&expected));
    }
    world.command(1, "go 9 4");
    world.command(1, "stop");
    assert!(world.tick().is_empty());
    assert!(world.tick().is_empty());

    world.command(1, "go 9 4");
    let planned = world.tick();
    assert_eq!(
        messages(&planned, 1),
        [json!({
            "type":"delta", "base":3, "tick":6, "goal":{"x":9,"z":4},
            "next_step":{"x":6,"z":4,"step_ms":200,"running":true}
        })]
    );
    assert!(messages(&planned, 2).is_empty());
    world.command(2, "east");
    let next = world.tick();
    for (conn, base) in [(1, 6), (2, 3)] {
        assert_eq!(
            messages(&next, conn),
            [json!({
                "type":"delta", "base":base, "tick":7,
                "moves":[["p2",3,1,0,1,0,400,false]]
            })]
        );
    }
}

#[test]
fn held_step_replacements_and_cancellations_are_private() {
    let mut world = start();
    world.join_at(2, character(2), Some((2, 1)));
    world.tick();
    world.command(1, "east");
    world.tick();
    for (dx, dz, run) in [(1, 0, false), (0, 1, false), (0, 1, true)] {
        world.step(1, dx, dz, run);
        let output = world.tick();
        assert!(messages(&output, 2).is_empty());
        let frame = &messages(&output, 1)[0];
        assert!(frame.get("moves").is_none() && frame.get("goal").is_none());
        assert_eq!(
            frame["next_step"],
            json!({
                "x":5+dx,"z":4+dz,"running":run,"step_ms":if run { 200 } else { 400 }
            })
        );
    }
    world.grid.set_occupied(Tile::new(5, 5), true);
    let blocked = settle(&mut world);
    assert_eq!(
        messages(&blocked, 1)[0].get("next_step"),
        Some(&Value::Null)
    );
    assert!(messages(&blocked, 2).is_empty());
    assert_eq!(world.players[&1].position(), Tile::new(5, 4));
}

#[test]
fn a_private_goal_only_updates_its_owner_until_they_move() {
    let mut world = start();
    world.join(2, character(2));
    world.command(1, "east");
    world.tick();
    world.command(1, "go 9 4");
    let planned = world.tick();
    assert_eq!(messages(&planned, 1)[0]["goal"]["x"], 9);
    assert_eq!(messages(&planned, 1)[0]["next_step"]["x"], 6);
    assert!(messages(&planned, 2).is_empty());
    world.command(1, "stop");
    let stopped = world.tick();
    assert_eq!(messages(&stopped, 1)[0].get("goal"), Some(&Value::Null));
    assert_eq!(
        messages(&stopped, 1)[0].get("next_step"),
        Some(&Value::Null)
    );
    assert!(messages(&stopped, 2).is_empty());
    assert!(world.tick().is_empty());
}

#[test]
fn action_goal_tracks_the_resource_from_approach_to_completion_only_for_its_owner() {
    let mut file = map();
    file["objects"] = json!([{"kind":"tree","x":9,"z":4},{"kind":"wheat","x":9,"z":6}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut cutter = character(1);
    cutter.gear.weapon = Some(crate::world::Lot::piece("axes", None));
    cutter.tenths.insert("Lumberjacking".into(), 1000);
    world.join_at(1, cutter, Some((4, 4)));
    world.join_at(2, character(2), Some((3, 4)));
    world.tick();
    let tree = Tile::new(9, 4);
    world.input(
        1,
        Input::Chop {
            x: 9,
            z: 4,
            run: true,
        },
    );
    let mut changes = Vec::new();
    for _ in 0..90 {
        let frame = world.tick();
        assert!(messages(&frame, 2).iter().all(|m| m.get("goal").is_none()));
        for message in messages(&frame, 1) {
            if let Some(goal) = message.get("goal") {
                changes.push(goal.clone());
            }
        }
    }
    assert_eq!(
        changes,
        [
            json!({"target": tree, "working":false}),
            json!({"target": tree, "working":true}),
            Value::Null,
        ]
    );
    assert!(world.ground.stumps.is_empty());
    assert_eq!(
        world.ground.resources.timber[&tree] + world.players[&1].character.inventory.logs,
        3
    );

    let wheat = Tile::new(9, 6);
    world.gather(1, wheat);
    let mut started = false;
    for _ in 0..20 {
        let frame = world.tick();
        if world.players[&1].plan.activity.is_some() {
            assert_eq!(
                messages(&frame, 1)[0]["goal"],
                json!({"target":wheat,"working":true})
            );
            started = true;
            break;
        }
    }
    assert!(started);
    world.input(1, Input::Stop);
    assert_eq!(
        messages(&world.tick(), 1)[0].get("goal"),
        Some(&Value::Null)
    );
    assert!(world.ground.depleted.is_empty());
}

#[test]
fn a_door_change_cancels_a_distant_approach_without_waking_bystanders() {
    let mut file = house();
    file["terrain"] = json!(vec!["g".repeat(160); 36]);
    let mut world = World::new(parse(&file).unwrap());
    world.join_at(1, character(1), Some((6, 9)));
    world.join_at(2, character(2), Some((132, 9)));
    world.join_at(3, character(3), Some((133, 9)));
    world.join_at(4, character(4), Some((6, 32)));
    world.tick();
    world.input(2, door(true));
    assert!(messages(&world.tick(), 2)[0]["goal"].is_object());
    world.input(1, door(true));
    let opened = world.tick();
    assert_eq!(
        messages(&opened, 1)[0]["doors"],
        json!({"put":[{"x":6,"z":6}]})
    );
    assert_eq!(messages(&opened, 2)[0].get("goal"), Some(&Value::Null));
    assert!(messages(&opened, 2)[0].get("doors").is_none());
    assert!(messages(&opened, 3).is_empty());
    assert_eq!(
        messages(&opened, 4)[0]["doors"],
        json!({"put":[{"x":6,"z":6}]})
    );
}

#[test]
fn doors_are_replicated_when_either_center_or_threshold_is_in_range() {
    let mut file = house();
    file["terrain"] = json!(vec!["g".repeat(12); 226]);
    file["objects"][0]["z"] = json!(127);
    let mut world = World::new(parse(&file).unwrap());
    world.join_at(1, character(1), Some((6, 130)));
    world.join_at(2, character(2), Some((6, 153)));
    world.join_at(3, character(3), Some((7, 153)));
    world.join_at(6, character(6), Some((6, 103)));
    world.tick();

    let doors = json!([{"x":6,"z":127}]);
    let opened = command(&mut world, "open");
    assert_eq!(messages(&opened, 2)[0]["doors"], json!({"put":doors}));
    assert!(messages(&opened, 3).is_empty());
    assert_eq!(messages(&opened, 6)[0]["doors"], json!({"put":doors}));

    world.join_at(4, character(4), Some((5, 154)));
    world.join_at(5, character(5), Some((5, 155)));
    let joined = world.tick();
    assert_eq!(messages(&joined, 4)[0]["doors"], doors);
    assert!(messages(&joined, 5)[0].get("doors").is_none());

    world.command(2, "south");
    world.command(3, "north");
    let moved = world.tick();
    assert_eq!(messages(&moved, 2)[0]["doors"], json!({"remove":doors}));
    assert_eq!(messages(&moved, 3)[0]["doors"], json!({"put":doors}));
    assert!(messages(&moved, 4)[0].get("doors").is_none());
}

#[test]
fn diagonal_steps_exchange_projected_edges_and_keep_actors_during_small_reversals() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(243); 247]);
    let mut world = World::parse(file).unwrap();
    let west = Tile::new(115, 115);
    let east = Tile::new(140, 140);
    let edge = Tile::new(242, 246);
    world.ground.axes = vec![west, east, edge];
    world.join_at(1, character(1), Some((127, 127)));
    world.join_at(2, character(2), Some((115, 115)));
    world.join_at(3, character(3), Some((140, 140)));
    world.join_at(4, character(4), Some((242, 246)));
    let joined = world.tick();
    assert_eq!(messages(&joined, 1)[0]["axes"], json!([west]));
    assert_eq!(messages(&joined, 4)[0]["axes"], json!([edge]));
    let moved = command(&mut world, "southeast");
    let delta = &messages(&moved, 1)[0];
    assert_eq!(delta["axes"], json!({"remove":[west], "put":[east]}));
    assert!(delta.get("removed").is_none());
    assert_eq!(delta["added"][0]["id"], "p3");
    assert_eq!(messages(&moved, 2)[0]["moves"][0][0], "p1");
    assert_eq!(messages(&moved, 3)[0]["added"][0]["id"], "p1");
    let back = command(&mut world, "northwest");
    for frame in messages(&back, 1) {
        assert!(frame.get("added").is_none());
        assert!(frame.get("removed").is_none());
    }
    let out = command(&mut world, "northwest");
    assert_eq!(messages(&out, 3)[0]["removed"], json!(["p1"]));
    assert_eq!(messages(&out, 1).last().unwrap()["removed"], json!(["p3"]));
    assert!(messages(&out, 4).is_empty());
}

#[test]
fn crossing_the_view_boundary_swaps_only_the_departing_and_arriving_ground_items() {
    let mut world = World::parse(wide_map()).unwrap();
    for x in [103, 152] {
        world.ground.axes.push(Tile::new(x, 4));
        world.ground.stumps.push(Tile::new(x - 1, 5));
        world.ground.depleted.push(Tile::new(x - 2, 6));
        world.ground.campfires.push(crafting::Campfire {
            tile: Tile::new(x - 3, 7),
            expires: 3,
        });
    }
    world.join_at(1, character(1), Some((127, 4)));
    let joined = world.tick();
    let moved = command(&mut world, "east");
    for (field, z) in [
        ("axes", 4),
        ("stumps", 5),
        ("depleted", 6),
        ("campfires", 7),
    ] {
        assert_eq!(messages(&joined, 1)[0][field], json!([{"x":107-z,"z":z}]));
        assert_eq!(
            messages(&moved, 1)[0][field],
            json!({
                "remove":[{"x":107-z,"z":z}], "put":[{"x":156-z,"z":z}]
            })
        );
    }
    let expired = world.tick();
    let frame = &messages(&expired, 1)[0];
    assert_eq!(frame["campfires"], json!({"remove":[{"x":149,"z":7}]}));
    assert!(frame.get("axes").is_none());
    assert!(frame.get("stumps").is_none());
    assert!(frame.get("depleted").is_none());
}

#[test]
fn picking_up_an_axe_across_the_view_boundary_updates_each_subscription_independently() {
    let mut file = wide_map();
    file["axes"] = json!([{"x":128,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    world.join_at(1, character(1), Some((127, 4)));
    world.join_at(2, character(2), Some((103, 4)));
    world.join_at(3, character(3), Some((152, 4)));
    world.tick();
    world.input(
        1,
        Input::Pickup {
            x: 128,
            z: 4,
            run: true,
            equip: true,
        },
    );
    let picked = world.tick();
    let actor = &messages(&picked, 2)[0];
    assert_eq!(actor["hands"], json!([["p1", true, null]]));
    assert!(actor.get("axes").is_none());
    let ground = &messages(&picked, 3)[0];
    assert_eq!(ground["axes"], json!({"remove":[{"x":128,"z":4}]}));
    assert!(ground.get("hands").is_none());
}

#[test]
fn dropping_and_taking_in_one_tick_updates_both_backpacks_without_a_pile() {
    let mut world = World::new(parse(&map()).unwrap());
    let mut giver = character(1);
    giver.inventory.logs = 2;
    world.join_at(1, giver, Some((4, 4)));
    world.join_at(2, character(2), Some((5, 4)));
    world.join_at(3, character(3), Some((6, 4)));
    world.tick();
    world.input(
        1,
        Input::Drop {
            item: "logs".into(),
            count: 2,
        },
    );
    world.input(2, Input::Take { x: 4, z: 4 });
    let out = world.tick();
    assert!(world.ground.drops.is_empty());
    for (id, logs) in [(1, 0), (2, 2)] {
        let frame = &messages(&out, id)[0];
        assert_eq!(frame["inventory"], json!({"axes":1,"knife":1,"logs":logs}));
        assert!(frame.get("drops").is_none());
    }
    assert!(messages(&out, 3).is_empty());
}

#[test]
fn replacing_a_pile_updates_only_its_visible_contents_for_nearby_players() {
    let mut world = World::parse(wide_map()).unwrap();
    let mut giver = character(1);
    giver.inventory.logs = 2;
    world.join_at(1, giver, Some((128, 10)));
    world.drop_item(1, "logs", 1);
    world.join_at(2, character(2), Some((104, 10)));
    world.join_at(3, character(3), Some((103, 10)));
    let joined = world.tick();
    let pile = |count| json!({"x":128,"z":10,"item":"logs","count":count,"lot":{"key":"logs","count":count}});
    assert_eq!(messages(&joined, 2)[0]["drops"], json!([pile(1)]));
    assert_eq!(messages(&joined, 3)[0]["drops"], json!([]));

    let tile = Tile::new(128, 10);
    world.take_pile(1, tile);
    world.drop_item(1, "logs", 2);
    let changed = world.tick();
    assert_eq!(messages(&changed, 2)[0]["drops"], json!({"put":[pile(2)]}));
    assert!(messages(&changed, 3).is_empty());

    world.take_pile(1, tile);
    world.drop_item(1, "logs", 2);
    let renewed = world.tick();
    assert!(messages(&renewed, 2).is_empty());
    assert!(messages(&renewed, 3).is_empty());

    world.take_pile(1, tile);
    let taken = world.tick();
    assert_eq!(
        messages(&taken, 2)[0]["drops"],
        json!({"remove":[{"x":128,"z":10}]})
    );
    assert!(messages(&taken, 3).is_empty());
}

#[test]
fn floor_is_never_authored_or_supplied_as_a_movement_target() {
    let mut file = great_hall(0);
    file["spawn"]["floor"] = json!(0);
    assert!(parse(&file).is_err());
    let mut file = great_hall(0);
    file["objects"][0]["x"] = json!(3);
    assert!(parse(&file).is_err());
    assert!(
        serde_json::from_value::<Input>(json!({"type":"move","x":6,"z":7,"run":true,"floor":1}))
            .is_err()
    );
    let mut file = house();
    file["objects"][0]["kind"] = json!("hall");
    let grid = parse(&file).unwrap();
    assert_eq!(
        grid.services().collect::<Vec<_>>(),
        [("Town hall", Tile::new(6, 11))]
    );
    assert!(!grid.open(Tile::new(6, 6).on(1)));
    assert!(grid.doors[0].stairs.is_none());
}

#[test]
fn every_house_has_a_walkable_room_with_one_rotated_door() {
    for (kind, radius) in [
        ("cabin", 2),
        ("lodge", 5),
        ("forge", 5),
        ("store", 4),
        ("clinic", 3),
        ("hall", 4),
        ("bank", 3),
        ("bakery", 5),
        ("weavery", 5),
        ("joinery", 5),
        ("tanyard", 5),
    ] {
        for (facing, dx, dz) in [(0, 0, 1), (1, 1, 0), (2, 0, -1), (3, -1, 0)] {
            let mut file = great_hall(facing);
            file["objects"][0]["kind"] = json!(kind);
            let mut world = World::new(parse(&file).unwrap());
            let center = Tile::new(9, 9);
            let outside = center.offset(dx * (radius + 1), dz * (radius + 1));
            let threshold = center.offset(dx * radius, dz * radius);
            assert!(world.grid.route(outside, center).is_none());
            assert_eq!(world.grid.step(outside, -dx, -dz), None);
            world.join(1, character(1));
            world.input(1, hall_door(true));
            assert_eq!(world.players[&1].plan.path.back(), Some(&outside));
            assert!(world.players[&1].plan.running);
            assert!(!world.grid.open(threshold));
            settle(&mut world);
            assert_eq!(world.players[&1].position(), outside);
            assert_eq!(world.grid.step(outside, -dx, -dz), Some(threshold));
            let stairs = world.grid.doors[0].stairs;
            assert_eq!(stairs.is_some(), matches!(kind, "lodge" | "store"));
            for z in -radius..=radius {
                for x in -radius..=radius {
                    let tile = center.offset(x * dz + z * dx, z * dz - x * dx);
                    let inside = tile.distance(center) < radius as u16;
                    let station =
                        matches!(kind, "weavery" | "joinery" | "tanyard" | "forge" | "bakery")
                            && x.abs() == 2
                            && z == -1;
                    let table = (kind == "lodge" && x.abs() == 2 && z.abs() <= 1)
                        || (kind == "bank" && z == -1 && x.abs() <= 1);
                    let walkable = (inside && !station && !table) || tile == threshold;
                    assert_eq!(world.grid.open(tile), walkable, "{kind} {tile:?}");
                    if walkable {
                        assert!(
                            world
                                .grid
                                .route(outside, tile)
                                .unwrap()
                                .contains(&threshold)
                        );
                    }
                    let furnished = match kind {
                        "lodge" => matches!(x.abs(), 2 | 3) && matches!(z, -2 | 0 | 2),
                        "store" => x.abs() <= 1 && z == 0,
                        _ => false,
                    };
                    let upper = tile.on(1);
                    let accessible =
                        stairs.is_some() && inside && !furnished && !world.grid.tread(tile);
                    assert_eq!(world.grid.open(upper), accessible, "{kind} {upper:?}");
                    if accessible {
                        let path = world.grid.route(outside, upper).unwrap();
                        assert!(stairs.unwrap().iter().all(|step| path.contains(step)));
                    }
                }
            }
            command(&mut world, "go 9 9");
            assert_eq!(world.players[&1].position(), center);
            world.input(1, hall_door(false));
            settle(&mut world);
            assert_eq!(
                world.players[&1].position(),
                center.offset(dx * (radius - 1), dz * (radius - 1))
            );
            assert!(!world.grid.open(threshold));
            assert!(world.grid.route(center, outside).is_none());
            command(&mut world, "door");
            assert!(world.grid.route(center, outside).is_some());
            assert_eq!(
                serde_json::from_str::<Value>(&world.frame()).unwrap()["world"],
                file
            );
        }
    }
}

#[test]
fn six_workers_can_finish_orders_in_each_crafting_hall() {
    for (kind, orders) in [
        ("weavery", ["yarn", "yarn"]),
        ("joinery", ["boards", "boards"]),
        ("tanyard", ["leather", "straps"]),
        ("forge", ["ingot", "charcoal"]),
        ("bakery", ["bread", "flour"]),
    ] {
        let mut file = great_hall(0);
        file["objects"][0]["kind"] = json!(kind);
        let mut world = World::new(parse(&file).unwrap());
        let benches = [Tile::new(7, 8), Tile::new(11, 8)];
        for i in 0..6 {
            let id = i as u64 + 1;
            let mut worker = character(id as i64);
            for skill in [
                "Spinning",
                "Carpentry",
                "Tanning",
                "Leatherworking",
                "Smelting",
                "Baking",
                "Milling",
            ] {
                worker.tenths.insert(skill.into(), 600);
            }
            let item = orders[i / 3];
            for material in [
                "wool", "logs", "hide", "bark", "leather", "ore", "charcoal", "wheat", "flour",
            ] {
                if item != material {
                    assert!(worker.inventory.restore(material, 2));
                }
            }
            let bench = benches[i / 3];
            world.join_at(id, worker, Some((bench.x + i as i16 % 3 - 1, bench.z + 1)));
            world.craft(id, item, Some(bench));
        }
        for _ in 0..128 {
            world.tick();
        }
        for i in 0..6 {
            let worker = &world.players[&(i as u64 + 1)];
            let item = orders[i / 3];
            let tile = worker.position();
            assert!(worker.character.inventory.count(item) > 0, "{kind}");
            assert_eq!(tile.distance(benches[i / 3]), 1, "{kind}");
            assert!(!world.grid.occupied(tile), "{kind} {tile:?}");
            world.grid.set_occupied(tile, true);
        }
        let door = world.grid.doors[0];
        world.grid.set_door(door, true);
        world.join_at(7, character(7), Some((9, 5)));
        world.move_to(7, door.outside, true);
        settle(&mut world);
        assert_eq!(world.players[&7].position(), door.outside, "{kind}");
    }
}

#[test]
fn shared_doors_recheck_routes_and_protect_occupied_thresholds() {
    let mut world = World::new(parse(&house()).unwrap());
    world.join_at(1, character(1), Some((6, 9)));
    world.join_at(2, character(2), Some((5, 9)));
    let threshold = Tile::new(6, 8);
    let opened = command(&mut world, "open");
    for id in [1, 2] {
        assert_eq!(messages(&opened, id)[0]["doors"], json!([{"x":6,"z":6}]));
    }
    world.command(1, "go 6 6");
    assert!(world.players[&1].plan.path.contains(&threshold));
    world.command(2, "close");
    let stopped = settle(&mut world);
    assert_eq!(world.players[&1].position(), Tile::new(6, 9));
    assert_eq!(
        messages(&stopped, 1)[0]["doors"],
        json!({"remove":[{"x":6,"z":6}]})
    );
    assert!(has_line(&stopped, 1, "cannot reach"));
    command(&mut world, "open");
    command(&mut world, "go 6 8");
    assert_eq!(world.players[&1].position(), threshold);
    for id in [1, 2] {
        world.command(id, "close");
        assert!(has_line(&world.tick(), id, "in the doorway"));
        assert!(world.grid.open(threshold));
    }
    command(&mut world, "north");
    world.command(2, "close");
    assert!(!world.grid.open(threshold));
    assert!(has_line(&command(&mut world, "go 6 9"), 1, "cannot reach"));
    command(&mut world, "open");
    command(&mut world, "go 6 9");
    assert_eq!(world.players[&1].position(), Tile::new(6, 9));
}

#[test]
fn leaving_a_room_with_an_occupied_landing_finishes_outdoors() {
    let mut world = World::new(parse(&house()).unwrap());
    world.join_at(1, character(1), Some((6, 7)));
    world.join_at(2, character(2), Some((6, 9)));
    command(&mut world, "open");
    command(&mut world, "go 6 9");
    let position = world.players[&1].position();
    assert!(world.grid.outdoors(position));
    assert_eq!(position.distance(Tile::new(6, 9)), 1);
    world.command(2, "close");
    assert!(!world.grid.open(Tile::new(6, 8)));
}

#[test]
fn door_requests_are_cancelled_by_new_intent_and_other_players() {
    let mut world = World::new(parse(&house()).unwrap());
    world.join(1, character(1));
    assert!(has_line(&command(&mut world, "door"), 1, "within reach"));
    for input in [
        Input::Stop,
        door(false),
        Input::Step {
            dx: 1,
            dz: 0,
            run: false,
        },
    ] {
        world.input(1, door(true));
        world.tick();
        world.input(1, input);
        settle(&mut world);
        assert!(world.players[&1].plan.door.is_none());
        assert!(!world.grid.open(Tile::new(6, 8)));
    }
    world.input(1, door(true));
    world.join_at(2, character(2), Some((5, 9)));
    world.command(2, "open");
    world.command(2, "close");
    settle(&mut world);
    assert!(!world.grid.open(Tile::new(6, 8)));
    assert!(world.players[&1].plan.door.is_none());
}

#[test]
fn saved_interiors_survive_a_closed_door_and_recall_returns_outside() {
    let mut world = World::new(parse(&house()).unwrap());
    world.join_at(1, character(1), Some((6, 6)));
    world.input(1, door(true));
    settle(&mut world);
    assert!(world.grid.open(Tile::new(6, 8)));
    let saved = world.leave(1).unwrap();
    let mut world = World::new(parse(&house()).unwrap());
    world.join(1, saved);
    assert_eq!(world.players[&1].position(), Tile::new(6, 7));
    assert!(!world.grid.open(Tile::new(6, 8)));
    command(&mut world, "recall");
    assert_eq!(world.players[&1].position(), world.grid.spawn);
    world.join_at(2, character(2), Some((4, 6)));
    assert_eq!(world.players[&2].position(), Tile::new(3, 6));
    let mut blocked = house();
    blocked["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!({"x":6,"z":9,"kind":"rock"}));
    let mut world = World::new(parse(&blocked).unwrap());
    world.join_at(1, character(1), Some((6, 6)));
    world.input(1, door(true));
    assert!(has_line(&world.tick(), 1, "recall"));
    command(&mut world, "recall");
    assert_eq!(world.players[&1].position(), world.grid.spawn);
}

#[test]
fn authored_footprints_stay_reserved_and_residents_do_not_block_open_doors() {
    let mut file = house();
    for (x, z) in [(6, 6), (5, 5), (6, 8)] {
        let mut invalid = house();
        invalid["spawn"] = json!({"x":x,"z":z});
        assert!(parse(&invalid).is_err());
        let tile = rect(x, z, 1, 1);
        file["spawns"] = json!([resident("deer", "Herd", 1, tile.clone(), tile)]);
        assert!(parse(&file).is_err());
    }
    let step = rect(6, 9, 1, 1);
    file["spawns"] = json!([resident("villager", "Nia", 1, step.clone(), step)]);
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, character(1));
    world.input(1, door(true));
    settle(&mut world);
    command(&mut world, "go 6 6");
    assert_eq!(world.players[&1].position(), Tile::new(6, 6));
    command(&mut world, "go 6 10");
    assert_eq!(world.players[&1].position(), Tile::new(6, 10));
    file["spawns"] = json!([resident(
        "deer",
        "Herd",
        1,
        rect(6, 10, 1, 1),
        rect(6, 5, 1, 6)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    world.join_at(1, character(1), Some((5, 9)));
    command(&mut world, "open");
    for _ in 0..500 {
        world.tick();
        assert_eq!(world.residents[0].tile, Tile::new(6, 10));
    }
}

#[test]
fn village_footprints_block_paths_and_only_clear_doors_give_directions() {
    for (facing, door) in [(0, (10, 16)), (1, (16, 10)), (2, (10, 4)), (3, (4, 10))] {
        let mut file = map();
        file["terrain"] = json!(vec!["g".repeat(18); 18]);
        file["objects"] = json!([
            {"kind":"lodge","x":10,"z":10,"facing":facing},
            {"kind":"well","x":2,"z":2},
            {"kind":"aspen","x":5,"z":4}
        ]);
        file["terrain"][0] = json!("ggggggmmmmmmmmmmmm");
        let grid = parse(&file).unwrap();
        let door = Tile::new(door.0, door.1);
        assert_eq!(grid.services().collect::<Vec<_>>(), [("Inn", door)]);
        assert!(grid.route(grid.spawn, door).is_some());
        for t in [
            Tile::new(5, 5),
            Tile::new(15, 15),
            Tile::new(3, 3),
            Tile::new(8, 0),
        ] {
            assert!(!grid.open(t));
        }
        let world = World::new(grid);
        assert_eq!(
            serde_json::from_str::<Value>(&world.frame()).unwrap()["world"],
            file
        );
        file["objects"][2] = json!({"kind":"rock","x":door.x,"z":door.z});
        assert_eq!(parse(&file).unwrap().services().count(), 0);
        file["objects"][2]["x"] = json!(10);
        file["objects"][2]["z"] = json!(9);
        assert!(parse(&file).is_err());
    }
    for obj in [
        json!({"kind":"wall","x":1,"z":0,"facing":4}),
        json!({"kind":"lamp","x":1,"z":0,"facing":null}),
        json!({"kind":"forge","x":1,"z":2}),
        json!({"kind":"cabin","x":6,"z":6}),
        json!({"kind":"stall","x":3,"z":3}),
        json!({"kind":"clinic","x":6,"z":2}),
        json!({"kind":"stump","x":8,"z":0}),
    ] {
        let mut file = map();
        file["terrain"][0] = json!("ggggggmmmmmm");
        file["objects"] = json!([obj]);
        assert!(parse(&file).is_err(), "Accepted {obj}");
    }
}

#[test]
fn invalid_ranges_names_capacities_and_overlaps_fail_at_load() {
    let mut file = map();
    for area in [
        json!(null),
        json!([4, 4, 1, 1]),
        rect(5, 4, 2, 2),
        rect(4, 4, 0, 2),
        rect(4, 4, 32767, 1),
    ] {
        file["arrival"] = area;
        assert!(parse(&file).is_err());
    }
    file["arrival"] = rect(4, 4, 1, 1);
    let group = resident(
        "deer",
        "North slope",
        2,
        rect(3, 4, 3, 1),
        rect(0, 0, 12, 12),
    );
    file["spawns"] = json!([group]);
    assert!(parse(&file).is_ok());
    for (key, bad) in [
        ("kind", json!("wolf")),
        ("kind", json!("villager")),
        ("kind", json!({"bear":null})),
        ("name", json!("")),
        ("name", json!(" Herd")),
        ("name", json!("Bad\nname")),
        ("name", json!("ø".repeat(41))),
        ("count", json!(0)),
        ("count", json!(3)),
        ("area", json!([3, 4, 3, 1])),
        ("area", rect(-1, 4, 3, 1)),
        ("area", rect(3, 4, 3, 0)),
        ("range", rect(4, 4, 3, 1)),
        ("range", rect(1, 0, 12, 12)),
        ("range", rect(1, 0, 32767, 1)),
        ("extra", json!(1)),
    ] {
        file["spawns"][0] = group.clone();
        file["spawns"][0][key] = bad;
        assert!(parse(&file).is_err(), "Accepted {}", file["spawns"]);
    }
    file["spawns"] = json!([group, group]);
    assert!(parse(&file).is_err());
    let pack = resident("bear", "Winter", 12, rect(0, 0, 12, 12), rect(0, 0, 12, 12));
    file["spawns"] = json!(vec![pack.clone(); 10]);
    assert_eq!(parse(&file).unwrap().starts.len(), 120);
    file["spawns"] = json!(vec![pack.clone(); 11]);
    assert!(parse(&file).is_err());
    file["spawns"] = json!([pack]);
    file["spawns"][0]["count"] = json!(13);
    assert!(parse(&file).is_err());
}

#[test]
fn arrivals_prefer_the_authored_strip_and_spill_over_only_when_full() {
    let mut file = map();
    file["arrival"] = rect(4, 4, 5, 1);
    file["objects"] = json!([{"kind":"bench","x":5,"z":4}]);
    file["spawns"] = json!([resident(
        "villager",
        "Pia",
        1,
        rect(6, 4, 1, 1),
        rect(6, 4, 1, 1)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    for id in 1..=4 {
        world.join(id, character(id as i64));
    }
    for (id, x) in [(1, 4), (2, 7), (3, 8)] {
        assert_eq!(world.players[&id].position(), Tile::new(x, 4));
    }
    let occupied: BTreeSet<_> = world.players.values().map(Player::position).collect();
    assert_eq!(occupied.len(), 4);
    assert!(!occupied.contains(&Tile::new(6, 4)));
    world.leave(2);
    world.command(4, "recall");
    assert_eq!(world.players[&4].position(), Tile::new(7, 4));
    world.command(4, "w");
    settle(&mut world);
    assert_eq!(world.players[&4].position(), Tile::new(7, 4));
    world.command(4, "go 3 4");
    settle(&mut world);
    assert_eq!(world.players[&4].position(), Tile::new(3, 4));
}

#[test]
fn an_occupied_target_is_reached_from_the_accessible_side() {
    let mut file = map();
    file["terrain"] = json!(vec!["mmmmmmmmmmmm"; 12]);
    file["terrain"][4] = json!("gggggggggggg");
    file["spawn"] = json!({"x":10,"z":4});
    file["spawns"] = json!([resident(
        "villager",
        "Kai",
        1,
        rect(7, 4, 1, 1),
        rect(7, 4, 1, 1)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, character(1));
    command(&mut world, "go 7 4");
    assert_eq!(world.players[&1].position(), Tile::new(8, 4));
}

#[test]
fn two_travelers_can_reach_and_use_a_staffed_doorway() {
    let mut file = map();
    file["objects"] = json!([{"kind":"bank","x":8,"z":3}]);
    file["spawns"] = json!([resident(
        "villager",
        "Kai the Banker",
        1,
        rect(8, 7, 1, 1),
        rect(8, 7, 1, 1)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    let door = Tile::new(8, 7);
    for conn in 1..=2 {
        world.join(conn, character(conn as i64));
        world.input(
            conn,
            Input::Move {
                x: door.x,
                z: door.z,
                run: true,
            },
        );
    }
    settle(&mut world);
    assert_ne!(world.players[&1].position(), world.players[&2].position());
    for conn in 1..=2 {
        assert_eq!(world.players[&conn].position().distance(door), 1);
        world.command(conn, "talk");
        assert!(has_line(&world.tick(), conn, "Welcome to the bank"));
    }
}

#[test]
fn arrival_and_recall_are_quiet_until_the_player_looks_around() {
    let mut file = map();
    file["spawns"] = json!([resident(
        "villager",
        "Nia",
        1,
        rect(5, 5, 1, 1),
        rect(5, 5, 1, 1)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    let frame: Value = serde_json::from_str(&world.frame()).unwrap();
    assert_eq!(frame["world"], file);
    world.join(1, character(1));
    let arrival = messages(&world.tick(), 1);
    assert!(arrival.iter().all(|m| m["type"] == "state"));
    let recall = messages(&command(&mut world, "recall"), 1);
    assert!(recall.iter().all(|m| m["kind"] != "look"));
    let look = messages(&command(&mut world, "look around"), 1);
    assert_eq!(look[0]["text"], "Nearby · Nia");
}

#[test]
fn villagers_can_be_approached_by_name_role_or_id_and_offer_local_directions() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(16); 16]);
    file["objects"] = json!([{"kind":"forge","x":10,"z":5}]);
    file["spawns"] = json!([
        resident(
            "villager",
            "Nia the Trader",
            1,
            rect(11, 11, 1, 1),
            rect(8, 8, 4, 4)
        ),
        resident("bear", "Winter", 1, rect(0, 0, 1, 1), rect(0, 0, 1, 1))
    ]);
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, character(1));
    let frame = messages(&world.tick(), 1);
    let actors = &frame[0]["actors"];
    assert!(actors[0].get("kind").is_none());
    assert_eq!(actors[1]["kind"], "villager");
    assert_eq!(actors[2]["name"], "Bear");
    assert!(has_line(
        &command(&mut world, "look trader"),
        1,
        "Nia the Trader"
    ));
    assert!(has_line(
        &command(&mut world, "directions"),
        1,
        "Forge (10, 11)"
    ));
    assert!(has_line(&command(&mut world, "talk n2"), 1, "animal"));
    world.command(1, "talk Nia");
    assert!(!world.players[&1].plan.path.is_empty());
    assert_eq!(
        messages(&world.tick(), 1)[0]["goal"],
        json!({"target":"n1","working":false})
    );
    world.command(1, "stop");
    assert!(world.players[&1].plan.talk.is_none());
    for target in ["n1", "Trader", "nia the trader", ""] {
        let out = command(&mut world, &format!("talk {target}"));
        assert!(
            messages(&out, 1)
                .iter()
                .any(|m| m["speaker"] == "n1" && m["kind"] == "say")
        );
        assert!(
            messages(&out, 1)
                .iter()
                .any(|m| m["destination"] == json!({"label":"Forge","x":10,"z":11}))
        );
        assert!(
            world.players[&1]
                .position()
                .distance(world.residents[0].tile)
                <= 4
        );
    }
    assert!(has_line(
        &command(&mut world, "talk nobody"),
        1,
        "within sight"
    ));
}

#[test]
fn residents_pause_before_turning_at_the_edge_of_a_small_range() {
    let mut file = map();
    file["spawns"] = json!([resident(
        "villager",
        "Nia",
        1,
        rect(1, 1, 1, 1),
        rect(1, 1, 2, 1)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    let mut last_step = 0;
    let mut tile = world.residents[0].tile;
    for _ in 0..500 {
        world.tick();
        let next = world.residents[0].tile;
        if next != tile {
            assert!(world.now - last_step > WALK_TICKS);
            last_step = world.now;
            tile = next;
        }
    }
    assert!(last_step > 0);
}

#[test]
fn shared_wildlife_roams_on_clear_tiles_inside_its_range_without_stacking() {
    let mut file = map();
    file["terrain"][2] = json!("ggggwmgggggg");
    file["objects"] = json!([{"kind":"boulder","x":6,"z":3}]);
    file["spawns"] = json!([
        resident("deer", "Creek", 3, rect(3, 2, 4, 2), rect(2, 1, 7, 6)),
        resident("bear", "Lake", 1, rect(5, 3, 2, 2), rect(2, 1, 7, 6)),
        resident("villager", "Ana", 1, rect(1, 1, 1, 1), rect(1, 1, 1, 1))
    ]);
    let mut world = World::new(parse(&file).unwrap());
    assert_eq!(
        world.grid.starts,
        [
            (0, Tile::new(3, 2)),
            (0, Tile::new(6, 2)),
            (0, Tile::new(3, 3)),
            (1, Tile::new(5, 4)),
            (2, Tile::new(1, 1))
        ]
    );
    world.join(1, character(1));
    world.join(2, character(2));
    let mut previous: Vec<_> = world.residents.iter().map(|r| r.tile).collect();
    let mut moves = [0; 5];
    for i in 0..800 {
        let out = world.tick();
        if !out.is_empty() {
            let field = if i == 0 { "actors" } else { "moves" };
            let first = &messages(&out, 1)[0][field];
            assert!(!first.as_array().unwrap().is_empty());
            assert_eq!(*first, messages(&out, 2)[0][field]);
        }
        let mut taken: BTreeSet<_> = world.players.values().map(Player::position).collect();
        for (i, r) in world.residents.iter().enumerate() {
            assert!(world.grid.spawns[r.group].range.contains(r.tile));
            assert!(world.grid.open(r.tile) && world.grid.occupied(r.tile));
            assert!(taken.insert(r.tile));
            if previous[i] != r.tile {
                assert!(world.grid.neighbors(previous[i]).any(|t| t == r.tile));
                previous[i] = r.tile;
                moves[i] += 1;
            }
        }
    }
    assert!(moves[..4].iter().all(|&n| n > 0));
    assert_eq!(moves[4], 0);
}

#[test]
fn remote_activity_does_not_broadcast_or_allow_remote_conversation() {
    let mut file = wide_map();
    file["spawns"] = json!([resident(
        "villager",
        "Zoe",
        1,
        rect(135, 4, 1, 1),
        rect(131, 2, 8, 6)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    world.join(1, character(1));
    assert_eq!(
        messages(&world.tick(), 1)[0]["actors"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    for _ in 0..300 {
        assert!(world.tick().is_empty());
    }
    assert!(has_line(
        &command(&mut world, "talk Zoe"),
        1,
        "within sight"
    ));
    let out = command(&mut world, "go 120 4");
    assert!(
        messages(&out, 1)
            .iter()
            .any(|m| m["added"][0]["name"] == "Zoe")
    );
}

#[test]
fn a_wounded_animal_reenters_with_current_health_without_false_death_events() {
    let mut file = wide_map();
    file["spawns"] = json!([resident(
        "deer",
        "Nia",
        1,
        rect(28, 4, 1, 1),
        rect(28, 4, 5, 1)
    )]);
    let mut world = World::parse(file).unwrap();
    world.join(1, character(1));
    world.join_at(2, character(2), Some((27, 4)));
    world.tick();
    for x in [29, 30, 31, 30, 29, 28] {
        let deer = &mut world.residents[0];
        deer.tile = Tile::new(x, 4);
        deer.hp = x as u16 - 21;
        world.actors_changed = true;
        let mut out = Vec::new();
        world.now += 1;
        world.snapshot(&mut out);
        let viewer = messages(&out, 1);
        let nearby = messages(&out, 2);
        assert_eq!(nearby[0]["effects"][0][2]["hp"], x - 21);
        if x == 31 {
            assert_eq!(viewer[0]["removed"], json!(["n1"]));
            assert!(viewer[0].get("slain").is_none());
        } else if x == 28 {
            assert_eq!(viewer[0]["added"][0]["vitals"]["hp"], 7);
            assert!(viewer[0].get("effects").is_none());
        } else if nearby[0]["tick"].as_u64().unwrap() < 4 {
            assert_eq!(viewer[0]["moves"][0][0], "n1");
        } else {
            assert!(viewer.is_empty());
        }
    }
}

fn woodlot() -> World {
    let mut file = map();
    file["spawn"] = json!({"x":4,"z":5});
    file["axes"] = json!([{"x":5,"z":4},{"x":6,"z":4}]);
    file["objects"] = json!([
        {"x":5,"z":5,"kind":"aspen"},
        {"x":10,"z":9,"kind":"fir"},
        {"x":0,"z":1,"kind":"tree"},
        {"x":1,"z":1,"kind":"spruce"},
        {"x":2,"z":1,"kind":"stump"},
        {"x":3,"z":1,"kind":"rock"}
    ]);
    let mut world = World::parse(file).unwrap();
    world.join(1, character(1));
    world.join_at(2, character(2), Some((6, 5)));
    world.tick();
    world
}

#[test]
fn a_burnt_fir_yields_timber_but_the_split_tree_and_bridge_remains_stay_put() {
    let mut file = map();
    file["objects"] = json!([
        {"x":1,"z":1,"kind":"snag"},
        {"x":2,"z":1,"kind":"firetree"},
        {"x":3,"z":1,"kind":"oldcrossing","facing":1},
        {"x":4,"z":1,"kind":"bridgebrace"}
    ]);
    let grid = parse(&file).unwrap();
    assert_eq!(grid.trees, BTreeSet::from([Tile::new(1, 1)]));
    assert!((1..=4).all(|x| !grid.open(Tile::new(x, 1))));
    assert_eq!(json!(grid)["objects"], file["objects"]);
}

#[test]
fn axes_require_distinct_open_ground() {
    let mut file = map();
    file["objects"] = json!([{"x":8,"z":4,"kind":"cabin"}]);
    file["terrain"][1] = json!("wggggggggggg");
    for invalid in [
        json!([{"x":4,"z":5},{"x":4,"z":5}]),
        json!([{"x":8,"z":4}]),
        json!([{"x":0,"z":1}]),
        json!([{"x":5,"z":4,"floor":0}]),
        json!([{"x":12,"z":1}]),
        json!([[5, 4]]),
        json!({}),
    ] {
        file["axes"] = invalid;
        assert!(parse(&file).is_err());
    }
    file["axes"] = json!([{"x":5,"z":4}]);
    let grid = parse(&file).unwrap();
    assert!(grid.open(grid.axes[0]));
}

#[test]
fn direct_chopping_requires_a_tree_inside_the_padded_camera_even_in_the_buffer() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(64); 64]);
    file["spawn"] = json!({"x":36,"z":36});
    file["objects"] = json!([
        {"kind":"tree","x":24,"z":48},
        {"kind":"tree","x":47,"z":25}
    ]);
    let mut world = World::parse(file).unwrap();
    let mut player = character(1);
    player.gear.weapon = Some(crate::world::Lot::piece("axes", None));
    world.join(1, player);
    world.tick();
    let chop = |x, z| Input::Chop { x, z, run: true };
    world.input(1, chop(24, 48));
    assert!(world.players[&1].plan.job.is_none());
    assert!(world.players[&1].plan.path.is_empty());
    world.input(1, chop(47, 25));
    assert_eq!(
        world.players[&1].plan.job.unwrap().target,
        Tile::new(47, 25)
    );
    assert!(!world.players[&1].plan.path.is_empty());
}

#[test]
fn mining_requires_a_wielded_pickaxe_through_the_last_blow() {
    let mut file = map();
    file["terrain"][4] = json!("gggggggmmggg");
    let mut world = World::new(parse(&file).unwrap());
    let mut miner = character(1);
    miner.inventory.add("pickaxe", 1);
    miner.gear.weapon = Some(crate::world::Lot::piece("axes", None));
    world.join_at(1, miner, Some((4, 4)));
    world.tick();
    let face = Tile::new(7, 4);
    world.gather(1, face);
    assert!(world.players[&1].plan.job.is_none());
    world.use_item(1, "pickaxe");
    world.gather(1, Tile::new(6, 4));
    assert!(world.players[&1].plan.job.is_none());
    world.gather(1, face);
    assert!(!world.players[&1].plan.path.is_empty());
    assert!(world.players[&1].plan.activity.is_none());
    for _ in 0..20 {
        world.tick();
    }
    assert!(world.players[&1].plan.swing.is_some());
    let activity = world.players[&1].plan.activity.unwrap();
    assert_eq!(activity.label, "Mining");
    assert_eq!((activity.end - activity.start) * TICK_MS, 2350);
    assert_eq!(world.players[&1].position().distance(face), 1);
    world.equip(1, true);
    assert!(world.players[&1].plan.activity.is_none());
    for _ in 0..60 {
        world.tick();
    }
    assert!(world.players[&1].plan.swing.is_none());
    assert_eq!(world.players[&1].character.inventory.count("ore"), 0);
    assert!(world.ground.depleted.is_empty());
}

#[test]
fn miners_share_depletion_only_on_the_struck_tile_until_it_recovers() {
    let mut file = map();
    file["terrain"][4] = json!("gggggmmggggg");
    let mut world = World::new(parse(&file).unwrap());
    let face = Tile::new(5, 4);
    use super::gathering::Seam;
    world.ground.resources.ore.insert(face, Seam::Available(1));
    for (conn, position) in [(1, (4, 4)), (2, (5, 5))] {
        let mut miner = character(conn as i64);
        miner.gear.weapon = Some(crate::world::Lot::piece("pickaxe", None));
        miner.tenths.insert("Mining".into(), 1000);
        world.join_at(conn, miner, Some(position));
        world.gather(conn, face);
    }
    for _ in 0..48 {
        world.tick();
    }
    assert_eq!(world.players[&1].character.inventory.count("ore"), 1);
    assert_eq!(world.players[&2].character.inventory.count("ore"), 0);
    let Seam::EmptyUntil(until) = world.ground.resources.ore[&face] else {
        panic!()
    };
    assert!((600_000 / TICK_MS..=900_000 / TICK_MS).contains(&(until - world.now)));
    world.gather(1, face);
    assert!(world.players[&1].plan.job.is_none());
    assert!(has_line(&world.tick(), 1, "There is no ore left here."));
    let next = Tile::new(6, 4);
    for conn in [2, 1] {
        world.gather(conn, next);
        for _ in 0..75 {
            world.tick();
        }
    }
    let Seam::Available(left) = world.ground.resources.ore[&next] else {
        panic!()
    };
    let mined: u32 = world
        .players
        .values()
        .map(|p| p.character.inventory.count("ore"))
        .sum::<u32>()
        - 1;
    assert!((2..=4).contains(&mined));
    assert!((8..=16).contains(&(mined + left)));
    world.now = until;
    world.gather(1, face);
    assert!(world.players[&1].plan.job.is_some());
}

#[test]
fn shearing_tracks_the_selected_sheep_as_it_moves_during_the_approach() {
    let mut file = wide_map();
    file["spawns"] = json!([resident(
        "sheep",
        "Pasture",
        2,
        rect(32, 4, 2, 1),
        rect(29, 1, 10, 9)
    )]);
    let mut world = World::new(parse(&file).unwrap());
    let mut player = character(1);
    player.gear.weapon = Some(crate::world::Lot::piece("shears", None));
    world.join_at(1, player, Some((21, 4)));
    let start = world.residents[0].tile;
    world.input(1, Input::Shear { id: "n1".into() });
    assert!(world.players[&1].plan.job.is_some());
    for _ in 0..200 {
        world.tick();
        if world.players[&1].plan.job.is_none() {
            break;
        }
    }
    assert_ne!(world.residents[0].tile, start);
    assert!(world.residents[0].fleece_at > world.now);
    assert_eq!(world.residents[1].fleece_at, 0);
    assert_eq!(world.players[&1].character.inventory.count("wool"), 2);
}

#[test]
fn only_find_axe_can_target_a_loose_axe_outside_the_view() {
    let mut file = wide_map();
    file["axes"] = json!([128, 142, 132].map(|x| Tile::new(x, 4)));
    let mut world = World::new(parse(&file).unwrap());
    world.ground.axes.retain(|t| t.x != 128);
    world.join_at(1, character(1), Some((31, 4)));
    assert_eq!(messages(&world.tick(), 1)[0]["axes"], json!([]));
    for verb in ["pickup", "take", "get"] {
        world.command(1, verb);
        assert!(world.players[&1].plan.job.is_none(), "{verb}");
        assert!(world.players[&1].plan.path.is_empty(), "{verb}");
    }
    world.command(1, "find axe");
    assert_eq!(
        world.players[&1].plan.job.unwrap().target,
        Tile::new(132, 4)
    );
}

#[test]
fn clicking_a_station_opens_it_only_after_the_last_step() {
    let mut file = map();
    file["objects"] = json!([{"kind":"tannery","x":9,"z":4}]);
    let mut world = World::parse(file).unwrap();
    world.join(1, character(1));
    world.join(2, character(2));
    world.tick();
    let click = || Input::Station {
        x: 9,
        z: 4,
        run: false,
    };
    let opened = |out: &[Output], conn| {
        messages(out, conn)
            .into_iter()
            .filter(|msg| msg["type"] == "station")
            .collect::<Vec<_>>()
    };
    world.input(1, click());
    assert!(!world.players[&1].plan.path.is_empty());
    assert!(opened(&world.tick(), 1).is_empty());
    world.input(1, Input::Stop);
    assert!(opened(&settle(&mut world), 1).is_empty());
    assert!(world.players[&1].plan.job.is_none());

    world.input(1, click());
    assert!(opened(&settle(&mut world), 1).is_empty());
    let at = Tile::new(9, 4);
    let from = world.players[&1].position();
    assert_eq!(from.distance(at), 1);
    assert!(world.grid.within_reach(from, at));
    let expected = vec![json!({"type":"station","at":at})];
    for _ in 0..WALK_TICKS - 1 {
        assert!(opened(&world.tick(), 1).is_empty());
    }
    let out = world.tick();
    assert_eq!(opened(&out, 1), expected);
    assert!(opened(&out, 2).is_empty());
    assert!(opened(&world.tick(), 1).is_empty());
    world.input(1, click());
    assert_eq!(opened(&world.tick(), 1), expected);
    assert_eq!(world.players[&1].position(), from);
}

#[test]
fn a_campfire_that_goes_out_during_the_walk_cancels_the_visit() {
    let mut world = start();
    world.ground.campfires.push(crafting::Campfire {
        tile: Tile::new(9, 4),
        expires: world.now + 2,
    });
    world.input(
        1,
        Input::Station {
            x: 9,
            z: 4,
            run: true,
        },
    );
    assert!(!world.players[&1].plan.path.is_empty());
    let out = settle(&mut world);
    assert!(has_line(&out, 1, "no crafting station"));
    assert!(world.players[&1].plan.job.is_none());
    assert!(messages(&out, 1).iter().all(|m| m["type"] != "station"));
}

#[test]
fn crafting_never_routes_to_a_workstation() {
    let mut file = wide_map();
    let bench = Tile::new(132, 4);
    file["objects"] = json!([{"kind":"sawbench","x":bench.x,"z":bench.z}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut worker = character(1);
    worker.inventory.add("logs", 1);
    world.join_at(1, worker, Some((31, 4)));
    for at in [None, Some(bench)] {
        world.craft(1, "boards", at);
        assert!(world.players[&1].plan.job.is_none());
        assert!(world.players[&1].plan.path.is_empty());
    }
}

#[test]
fn approaching_an_axe_or_tree_keeps_it_visible_beside_the_player() {
    let mut world = woodlot();
    let axe = Tile::new(5, 4);
    let tree = Tile::new(1, 1);
    world.ground.resources.timber.insert(tree, 1);
    world.leave(2);
    world.leave(1);
    let mut cutter = character(1);
    cutter.tenths.insert("Lumberjacking".into(), 1000);
    world.join_at(1, cutter, Some((9, 8)));
    world.input(
        1,
        Input::Find {
            x: axe.x,
            z: axe.z,
            run: true,
        },
    );
    settle(&mut world);
    let at = world.players[&1].position();
    assert_eq!(at.distance(axe), 1);
    assert_ne!(at.x - axe.x, at.z - axe.z);
    assert_eq!(world.ground.axes.len(), 2);
    world.input(
        1,
        Input::Pickup {
            x: axe.x,
            z: axe.z,
            run: true,
            equip: true,
        },
    );
    for _ in 0..5 {
        world.tick();
    }
    assert!(world.players[&1].character.axe());
    world.input(
        1,
        Input::Chop {
            x: tree.x,
            z: tree.z,
            run: true,
        },
    );
    settle(&mut world);
    let at = world.players[&1].position();
    assert_eq!(at.distance(tree), 1);
    assert_ne!(at.x - tree.x, at.z - tree.z);
    for _ in 0..52 {
        world.tick();
    }
    assert_eq!(world.ground.stumps, [tree]);
}

#[test]
fn failed_chops_save_stat_only_gains_at_the_skill_cap() {
    let mut world = woodlot();
    let p = world.players.get_mut(&1).unwrap();
    p.save = false;
    for &skill in &SKILLS[..7] {
        p.character.tenths.insert(skill.into(), 1000);
    }
    p.character.tenths.insert("Weaving".into(), 200);
    let job = Job {
        target: Tile::new(5, 5),
        work: Work::Chop,
    };
    world.collect(1, job, |n| if n == 2000 { 1999 } else { 0 });
    let p = &world.players[&1];
    assert!(p.save && p.needs_state);
    assert_eq!(p.character.inventory.logs, 0);
    assert_eq!(p.character.skill("Lumberjacking"), 0);
    assert_eq!(p.character.stats.str, 11);
}

#[test]
fn successful_chops_can_yield_bark_before_the_tree_falls() {
    let mut world = woodlot();
    let job = Job {
        target: Tile::new(5, 5),
        work: Work::Chop,
    };
    for (rolls, logs, bark, message) in [
        (&[1999, 9999][..], 0, 0, "fail to cut"),
        (&[0, 4999, 9999, 1][..], 1, 0, "You gather 1 log."),
        (&[0, 4999, 9999, 0][..], 2, 1, "You collect 1 bark."),
        (&[0, 4999, 9999][..], 3, 2, "fell the tree"),
    ] {
        let mut rolls = rolls.iter();
        world.collect(1, job, |limit| {
            let value = *rolls.next().unwrap();
            assert!(value < limit);
            value
        });
        assert!(rolls.next().is_none());
        let out = world.tick();
        assert!(has_line(&out, 1, message));
        let inventory = &world.players[&1].character.inventory;
        assert_eq!(inventory.logs, logs);
        assert_eq!(inventory.count("bark"), bark);
        assert_eq!(world.ground.stumps.contains(&job.target), logs == 3);
    }
}

#[test]
fn competing_pickups_and_chops_have_one_owner_and_private_inventory() {
    let mut world = woodlot();
    let take = |x, equip| Input::Pickup {
        x,
        z: 4,
        run: true,
        equip,
    };
    world.input(1, take(5, false));
    world.input(2, take(5, true));
    let out = world.tick();
    let first_pickup = world.now;
    let first = &messages(&out, 1)[0];
    let second = &messages(&out, 2)[0];
    assert_eq!(first["axes"], json!({"remove":[{"x":5,"z":4}]}));
    assert_eq!(first["axes"], second["axes"]);
    assert_eq!(first["inventory"], json!({"axes":2,"knife":1,"logs":0}));
    assert!(second.get("inventory").is_none());
    assert!(has_line(&out, 2, "Someone else"));
    assert!(!world.players[&2].character.axe());
    world.input(1, Input::Equip { equipped: true });
    world.input(2, take(6, true));
    let out = world.tick();
    let hands = json!([["p1", true, null], ["p2", true, null]]);
    assert_eq!(messages(&out, 1)[0]["hands"], hands);
    assert_eq!(messages(&out, 2)[0]["hands"], hands);
    assert!(world.ground.axes.is_empty());
    let chop = || Input::Chop {
        x: 5,
        z: 5,
        run: false,
    };
    world.ground.resources.timber.insert(Tile::new(5, 5), 1);
    world
        .players
        .get_mut(&1)
        .unwrap()
        .character
        .tenths
        .insert("Lumberjacking".into(), 1000);
    world.input(1, chop());
    world.input(2, chop());
    for tick in 0..47 {
        if tick % 4 == 0 {
            world.input(1, chop());
        }
        let out = world.tick();
        if tick % 18 == 0 {
            let frame = &messages(&out, 1)[0];
            if tick == 0 {
                assert_eq!(
                    frame["activity"],
                    json!({"label":"Chopping wood","start":world.now,"end":world.now+47})
                );
            } else {
                assert!(frame.get("activity").is_none());
            }
            let swing = json!({"x":5,"z":5,"hit":1+tick/18});
            assert_eq!(
                frame["hands"],
                json!([["p1", true, swing], ["p2", true, swing]])
            );
            assert_eq!(frame["hands"], messages(&out, 2)[0]["hands"]);
        } else {
            assert!(out.is_empty());
        }
        assert!(world.ground.stumps.is_empty());
        assert_eq!(world.players[&1].character.inventory.logs, 0);
    }
    let out = world.tick();
    let felled_at = world.now;
    assert_eq!(
        messages(&out, 1)[0]["inventory"],
        json!({"axes":1,"knife":1,"logs":1,"bark":1})
    );
    assert!(messages(&out, 2)[0].get("inventory").is_none());
    assert!(has_line(&out, 2, "already been felled"));
    assert_eq!(world.players[&2].character.inventory.logs, 0);
    for id in [1, 2] {
        let frame = &messages(&out, id)[0];
        assert_eq!(frame["stumps"], json!({"put":[{"x":5,"z":5}]}));
        assert_eq!(frame.get("activity"), Some(&Value::Null));
        assert_eq!(frame["hands"], hands);
        assert!(world.players[&id].plan.job.is_none());
    }
    assert!(
        out.iter()
            .any(|o| matches!(o,Output::Save(c) if c.id == 1 && c.axe() && c.inventory.logs == 1))
    );
    world.input(2, chop());
    assert!(has_line(&world.tick(), 2, "already been felled"));

    world.now = first_pickup + 60_000 / TICK_MS - 2;
    assert!(world.tick().is_empty());
    assert!(world.ground.axes.is_empty());
    for x in [5, 6] {
        let out = world.tick();
        for id in [1, 2] {
            assert_eq!(
                messages(&out, id)[0]["axes"],
                json!({"put":[{"x":x,"z":4}]})
            );
        }
    }

    let regrown_at = felled_at + 3_600_000 / TICK_MS;
    world.now = regrown_at - 2;
    assert!(world.tick().is_empty());
    assert_eq!(world.ground.stumps, [Tile::new(5, 5)]);
    let out = world.tick();
    assert!(world.ground.stumps.is_empty());
    for id in [1, 2] {
        let frame = &messages(&out, id)[0];
        assert_eq!(frame["tick"], regrown_at);
        assert_eq!(frame["stumps"], json!({"remove":[{"x":5,"z":5}]}));
        assert!(frame.get("inventory").is_none());
    }
    assert_eq!(world.players[&1].character.inventory.logs, 1);
}

#[test]
fn axe_commands_only_log_inventory_changes() {
    let mut world = woodlot();
    let out = command(&mut world, "find axe");
    assert!(messages(&out, 1).iter().all(|m| m["type"] != "line"));
    for (input, result) in [
        ("pickup", "Axe added to your backpack."),
        ("equip", "Axe equipped."),
    ] {
        let out = command(&mut world, input);
        let messages = messages(&out, 1);
        let mut lines = messages.iter().filter(|m| m["type"] == "line");
        let line = lines.next().unwrap();
        assert_eq!(line["kind"], "system");
        assert_eq!(line["text"], result);
        assert!(lines.next().is_none());
    }
}

#[test]
fn interrupted_or_invalid_jobs_never_create_items() {
    let mut world = woodlot();
    world.players.get_mut(&1).unwrap().character.inventory = Inventory::default();
    let chop = || Input::Chop {
        x: 5,
        z: 5,
        run: true,
    };
    world.input(1, chop());
    assert!(has_line(&world.tick(), 1, "Equip an axe"));
    let out = command(&mut world, "equip");
    assert!(has_line(&out, 1, "No axe in your backpack."));
    for (z, reason) in [(-1, "within sight"), (3, "gone")] {
        world.input(
            1,
            Input::Pickup {
                x: 5,
                z,
                run: true,
                equip: true,
            },
        );
        assert!(has_line(&world.tick(), 1, reason));
    }
    command(&mut world, "pickup");
    assert!(has_line(&command(&mut world, "chop"), 1, "Equip an axe"));
    assert!(world.players[&1].plan.job.is_none());
    assert!(world.ground.stumps.is_empty());
    command(&mut world, "equip");
    for (x, reason) in [
        (2, "no standing tree"),
        (3, "no standing tree"),
        (-1, "within sight"),
        (32767, "within sight"),
    ] {
        world.input(
            1,
            Input::Chop {
                x,
                z: 1,
                run: false,
            },
        );
        assert!(has_line(&world.tick(), 1, reason));
    }
    for cancel in [
        Input::Stop,
        Input::Equip { equipped: false },
        Input::Move {
            x: 3,
            z: 4,
            run: true,
        },
    ] {
        world.input(1, chop());
        for _ in 0..38 {
            world.tick();
        }
        assert!(world.players[&1].plan.swing.is_some());
        world.input(1, cancel);
        let out = world.tick();
        assert_eq!(messages(&out, 1)[0].get("activity"), Some(&Value::Null));
        assert_eq!(messages(&out, 2)[0]["hands"][0][2], Value::Null);
        for _ in 0..50 {
            world.tick();
        }
        assert!(world.ground.stumps.is_empty());
        assert_eq!(world.players[&1].character.inventory.logs, 0);
        command(&mut world, "equip");
    }
    world.input(
        1,
        Input::Chop {
            x: 10,
            z: 9,
            run: true,
        },
    );
    assert!(!world.players[&1].plan.path.is_empty());
    world.tick();
    command(&mut world, "recall");
    for _ in 0..100 {
        world.tick();
    }
    assert!(world.ground.stumps.is_empty());
    assert_eq!(world.players[&1].character.inventory, Inventory::default());
    assert!(world.players[&1].character.axe());
}

#[test]
fn player_health_is_private_on_entry_recovery_gear_changes_training_and_reconnect() {
    let mut w = start();
    let mut other = character(2);
    other.hp = 88;
    w.join_at(2, other, Some((5, 4)));
    let o = w.tick();
    let mine = messages(&o, 2);
    assert_eq!(mine[0]["vitals"], json!({"hp":88,"max_hp":100}));
    for actor in mine[0]["actors"].as_array().unwrap() {
        assert!(actor.get("vitals").is_none());
    }
    let seen = messages(&o, 1);
    assert!(seen[0]["added"][0].get("vitals").is_none());
    w.now = 59;
    let pulse = w.tick();
    assert_eq!(messages(&pulse, 2)[0]["vitals"]["hp"], 89);
    assert!(messages(&pulse, 1).is_empty());
    let p = w.players.get_mut(&2).unwrap();
    p.character.hp = 56;
    p.character.gear.armor[0] = Some(crate::world::Lot::piece(
        "leather_cuirass",
        Some(crate::world::Material::skin(
            crate::world::items::Species::Deer,
            35,
            1000,
        )),
    ));
    p.combat.strike = 61;
    p.needs_state = true;
    let o = w.tick();
    assert_eq!(messages(&o, 2)[0]["vitals"]["hp"], 56);
    let public = messages(&o, 1);
    assert_eq!(
        public[0]["effects"][0][1]["armor"]["torso"],
        "leather_cuirass"
    );
    assert_eq!(public[0]["effects"][0][2], Value::Null);
    assert_eq!(public[0]["effects"][0][3], 61);
    assert!(public[0].get("vitals").is_none());
    let p = w.players.get_mut(&2).unwrap();
    p.character.stats.str += 1;
    p.needs_state = true;
    let o = w.tick();
    assert_eq!(messages(&o, 2)[0]["vitals"]["max_hp"], 104);
    assert!(messages(&o, 1).is_empty());
    let saved = w.leave(2).unwrap();
    w.join(3, saved);
    let o = w.tick();
    assert_eq!(messages(&o, 3)[0]["vitals"], json!({"hp":56,"max_hp":104}));
}

#[test]
fn local_speech_and_emotes_cross_fifteen_tiles_but_global_reaches_everyone() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(80); 80]);
    let mut world = World::parse(file).unwrap();
    world.join(1, character(1));
    world.join_at(2, character(2), Some((19, 19)));
    world.join_at(3, character(3), Some((20, 4)));
    world.join_at(4, character(4), Some((76, 76)));
    let joined = world.tick();
    assert_eq!(messages(&joined, 1).len(), 1);
    for (input, kind) in [
        ("global news", "say"),
        ("'hello", "say"),
        (",nods", "emote"),
        ("/me waves", "emote"),
        ("/say hi", "say"),
        ("/emote smiles", "emote"),
    ] {
        let out = command(&mut world, input);
        let heard = messages(&out, 2);
        assert_eq!(heard[0]["kind"], kind);
        assert_eq!(heard[0]["speakerName"], "Player1");
        assert!(messages(&out, 3).is_empty() && messages(&out, 4).is_empty());
    }
    assert!(has_line(
        &command(&mut world, "/global too fast"),
        1,
        "Wait"
    ));
    world.now += 8;
    let sent = command(&mut world, "/global news");
    for id in 1..=4 {
        assert_eq!(
            messages(&sent, id),
            [json!({"type":"line","kind":"global","text":"news","speakerName":"Player1"})]
        );
    }
}

#[test]
fn local_chat_checks_both_doors_when_sent() {
    let mut file = house();
    file["terrain"] = json!(vec!["g".repeat(26); 16]);
    file["objects"]
        .as_array_mut()
        .unwrap()
        .push(json!({"kind":"cabin","x":16,"z":6}));
    let mut world = World::parse(file).unwrap();
    world.join_at(1, character(1), Some((6, 6)));
    world.join_at(2, character(2), Some((7, 6)));
    world.join_at(3, character(3), Some((9, 6)));
    world.join_at(4, character(4), Some((16, 6)));
    world.tick();
    let (one, two) = (world.grid.doors[0], world.grid.doors[1]);
    for (a, b) in [(false, false), (true, false), (false, true), (true, true)] {
        world.grid.set_door(one, a);
        world.grid.set_door(two, b);
        world.command(1, "inside");
        world.command(3, "/me outside");
        world.grid.set_door(one, !a);
        let out = world.tick();
        assert!(has_line(&out, 2, "inside"));
        assert_eq!(has_line(&out, 3, "inside"), a);
        assert_eq!(has_line(&out, 1, "outside"), a);
        assert_eq!(has_line(&out, 4, "inside"), a && b);
        assert_eq!(has_line(&out, 4, "outside"), b);
    }
}

#[test]
fn crafting_rejects_a_distant_fire_even_when_visible_or_specified() {
    let mut file = map();
    file["terrain"] = json!(vec!["g".repeat(64); 64]);
    let mut world = World::parse(file).unwrap();
    let fire = Tile::new(44, 16);
    world.ground.campfires.push(crafting::Campfire {
        tile: fire,
        expires: 1000,
    });
    let mut c = character(1);
    c.inventory.logs = 1;
    world.join_at(1, c, Some((30, 30)));
    assert_eq!(messages(&world.tick(), 1)[0]["campfires"], json!([fire]));
    world.command(1, "/craft charcoal");
    assert!(world.players[&1].plan.job.is_none());
    world.input(
        1,
        Input::Craft {
            materials: Default::default(),
            all: false,
            item: "charcoal".into(),
            at: Some(fire),
        },
    );
    assert!(world.players[&1].plan.job.is_none());
    world.input(
        1,
        Input::Viewport {
            width: 1920,
            height: 1080,
        },
    );
    world.command(1, "/craft charcoal");
    assert!(world.players[&1].plan.job.is_none());
    assert!(world.players[&1].plan.path.is_empty());
}

#[test]
fn exact_piece_survives_swaps_giving_dropping_death_and_recovery() {
    let mut world = start();
    world.join_at(2, character(2), Some((5, 4)));
    let c = &mut world.players.get_mut(&1).unwrap().character;
    let mut worn = Lot::piece("axes", None);
    worn.condition.as_mut().unwrap().current = 39;
    let spare = c.inventory.lots["axes"][0].clone();
    c.inventory.put(worn.clone());
    world.use_item(1, &worn.key);
    world.tick();
    world.use_item(1, &spare.key);
    let out = world.tick();
    let delta = &messages(&out, 1)[0];
    assert_eq!(delta["worn"]["weapon"], json!(spare));
    assert_eq!(delta["lots"]["axes"], json!([worn]));
    assert!(delta.get("inventory").is_none());
    world.give(1, "p2", &worn.key, 1);
    assert_eq!(
        world.players[&1].character.gear.weapon.as_ref(),
        Some(&spare)
    );
    let tile = world.players[&2].position();
    world.drop_item(2, &worn.key, 1);
    world.take_pile(2, tile);
    world.use_item(2, &worn.key);
    assert_eq!(
        world.players[&2].character.gear.weapon.as_ref(),
        Some(&worn)
    );
    world.defeat(2);
    let grave = world.players[&2].character.grave.as_ref().unwrap();
    assert!(grave.items.lots["axes"].contains(&worn));
    world.recover(2);
    for _ in 0..30 {
        world.tick();
    }
    let c = &world.players[&2].character;
    assert!(c.grave.is_none());
    assert!(c.inventory.lots["axes"].contains(&worn));
    assert_eq!(c.inventory.axes, 2);
}

#[test]
fn all_crafts_only_the_selected_grade_at_each_units_quality_and_skill() {
    let mut file = map();
    file["objects"] = json!([{"kind":"tannery","x":5,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut c = character(1);
    c.tenths.insert("Tanning".into(), 300);
    let deer = |n| Material::skin(items::Species::Deer, n, if n == 20 { 0 } else { 500 });
    let key = deer(32).key("hide");
    assert_eq!(key, deer(35).key("hide"));
    for m in [deer(20), deer(32), deer(35)] {
        c.inventory.put(Lot::stack("hide", 1, Some(m)));
    }
    c.inventory.add("bark", 3);
    world.join(1, c);
    world.tick();
    world.craft_selected(1, "hardened_leather", None, [(key.clone(), 1)].into(), true);
    world.tick();
    assert_eq!(world.players[&1].plan.activity.unwrap().batch, Some([1, 2]));
    for _ in 0..2 {
        let job = world.players[&1].plan.job.unwrap();
        world.workshop(1, job, |_| 0);
    }
    let p = &world.players[&1];
    assert!(p.plan.job.is_none());
    assert_eq!(p.character.skill("Tanning"), 302);
    let bag = &p.character.inventory;
    assert_eq!(bag.count("bark"), 1);
    assert_eq!(bag.lots["hide"], [Lot::stack("hide", 1, Some(deer(20)))]);
    let mut output = Lot::stack("hardened_leather", 1, Some(deer(32).tan(300, true)));
    output.merge(Lot::stack(
        "hardened_leather",
        1,
        Some(deer(35).tan(301, true)),
    ));
    assert_eq!(bag.lots["hardened_leather"], [output]);
}

#[test]
fn a_complete_hardened_set_survives_transfer_and_grave_recovery() {
    let mut file = map();
    file["objects"] = json!([{"kind":"leatherbench","x":5,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut maker = character(1);
    maker.tenths.insert("Leatherworking".into(), 1000);
    let mut wearer = character(2);
    wearer.stats.str = 30;
    for (item, n) in [("hardened_leather", 15), ("thread", 14), ("leather", 3)] {
        assert!(maker.inventory.restore(item, n));
    }
    world.join(1, maker);
    world.join_at(2, wearer, Some((4, 5)));
    world.tick();
    for _ in 0..3 {
        world.craft(1, "straps", None);
        for _ in 0..40 {
            world.tick();
        }
    }
    let mut pieces = Vec::new();
    for part in [
        "helm",
        "gorget",
        "spaulders",
        "cuirass",
        "bracers",
        "gloves",
        "cuisses",
        "greaves",
        "boots",
    ] {
        let item = format!("hardened_{part}");
        world.craft(1, &item, None);
        for _ in 0..40 {
            world.tick();
        }
        let lot = &mut world
            .players
            .get_mut(&1)
            .unwrap()
            .character
            .inventory
            .lots
            .get_mut(&item)
            .unwrap()[0];
        assert!(lot.valid(&item));
        lot.condition.as_mut().unwrap().current -= 1;
        let lot = lot.clone();
        world.give(1, "p2", &lot.key, 1);
        world.use_item(2, &lot.key);
        pieces.push(lot);
    }
    for item in ["leather", "hardened_leather", "thread", "straps"] {
        assert_eq!(world.players[&1].character.inventory.count(item), 0);
    }
    let c = &world.players[&2].character;
    assert_eq!(c.gear.strength(), 30);
    assert!(c.gear.armor.iter().all(Option::is_some));
    world.defeat(2);
    world.recover(2);
    for _ in 0..40 {
        world.tick();
    }
    let c = &world.players[&2].character;
    assert!(c.grave.is_none());
    assert_eq!(c.gear.strength(), 0);
    for lot in pieces {
        assert_eq!(c.inventory.lots[lot.item()][0], lot);
    }
}

#[test]
fn a_batch_repeats_exact_grades_and_averages_unrounded_units_for_each_piece() {
    let mut file = map();
    file["objects"] = json!([{"kind":"leatherbench","x":5,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut c = character(1);
    c.tenths.insert("Leatherworking".into(), 700);
    let deer = |n| Material {
        quality_thirds: if n == 35 { 195 } else { 120 },
        ..Material::skin(items::Species::Deer, n, 1000).tan(480, false)
    };
    for (n, count) in [(25, 1), (26, 1), (29, 3), (35, 5)] {
        c.inventory.put(Lot::stack("leather", count, Some(deer(n))));
    }
    c.inventory.add("thread", 10);
    world.join(1, c);
    world.tick();
    let common = deer(25).key("leather");
    let fine = deer(35).key("leather");
    for invalid in [
        BTreeMap::new(),
        [(common.clone(), 0), (fine.clone(), 3)].into(),
        [(common.clone(), 4)].into(),
    ] {
        world.craft_selected(1, "leather_cuirass", None, invalid, true);
        assert!(world.players[&1].plan.job.is_none());
    }
    world.craft_selected(
        1,
        "leather_cuirass",
        None,
        [(common.clone(), 2), (fine.clone(), 1)].into(),
        true,
    );
    for _ in 0..100 {
        world.tick();
    }
    let bag = &world.players[&1].character.inventory;
    assert_eq!(bag.count("thread"), 6);
    assert_eq!(bag.count("leather"), 4);
    let pieces = &bag.lots["leather_cuirass"];
    assert_eq!(pieces.len(), 2);
    assert_eq!(pieces[0].condition.unwrap().max, 28);
    assert_eq!(pieces[1].condition.unwrap().max, 30);
    for (lot, inputs) in pieces.iter().zip([[25, 26, 35], [29, 29, 35]]) {
        assert!(lot.valid("leather_cuirass"));
        assert_eq!(
            lot.material.unwrap().units,
            inputs.map(|n| deer(n).units).iter().sum::<u32>() / 3
        );
    }
}

#[test]
fn replacing_armor_checks_the_new_total_before_touching_either_item() {
    let mut world = start();
    let c = &mut world.players.get_mut(&1).unwrap().character;
    for item in [
        "leather_cuirass",
        "leather_cuisses",
        "leather_bracers",
        "hardened_bracers",
    ] {
        assert!(c.inventory.restore(item, 1));
    }
    for item in ["leather_cuirass", "leather_cuisses", "leather_bracers"] {
        world.use_item(1, item);
    }
    let before = world.players[&1].character.clone();
    assert_eq!(before.gear.strength(), 10);
    world.use_item(1, "hardened_bracers");
    assert_eq!(world.players[&1].character, before);
    world.use_item(1, "leather_cuisses");
    world.use_item(1, "hardened_bracers");
    let c = &world.players[&1].character;
    assert_eq!(c.gear.strength(), 8);
    assert_eq!(c.stats.str, 10);
    assert_eq!(c.inventory.count("leather_bracers"), 1);
    assert_eq!(c.inventory.count("hardened_bracers"), 0);
}

#[test]
fn batch_is_limited_by_supplies_and_stop_preserves_unfinished_inputs() {
    let mut file = map();
    file["objects"] = json!([{"kind":"leatherbench","x":5,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut c = character(1);
    c.tenths.insert("Leatherworking".into(), 500);
    let leather = Material::skin(items::Species::Deer, 32, 500).tan(0, false);
    c.inventory.put(Lot::stack("leather", 4, Some(leather)));
    c.inventory.add("thread", 5);
    world.join(1, c);
    world.tick();
    world.craft_selected(
        1,
        "leather_helm",
        None,
        [(leather.key("leather"), 1)].into(),
        true,
    );
    for _ in 0..30 {
        world.tick();
    }
    assert_eq!(world.players[&1].plan.activity.unwrap().batch, Some([2, 2]));
    world.input(1, Input::Stop);
    for _ in 0..60 {
        world.tick();
    }
    let bag = &world.players[&1].character.inventory;
    assert_eq!(bag.count("leather"), 3);
    assert_eq!(bag.count("thread"), 3);
    assert_eq!(bag.count("leather_helm"), 1);
}

#[test]
fn tannery_uses_only_the_chosen_stack_and_applies_bark_once() {
    for (hardened, max, armor) in [(false, 33, 8), (true, 43, 13)] {
        let mut file = map();
        file["objects"] =
            json!([{"kind":"tannery","x":5,"z":4},{"kind":"leatherbench","x":4,"z":5}]);
        let mut world = World::new(parse(&file).unwrap());
        let mut c = character(1);
        c.tenths.insert("Tanning".into(), 1000);
        c.tenths.insert("Leatherworking".into(), 800);
        let deer = Material::skin(items::Species::Deer, 35, 500);
        let bear = Material::skin(items::Species::Bear, 35, 500);
        for m in [deer, deer, bear] {
            c.inventory.put(Lot::stack("hide", 1, Some(m)));
        }
        assert_eq!(c.inventory.lots["hide"].len(), 2);
        c.inventory.add("thread", 2);
        world.join(1, c);
        world.tick();
        world.craft(1, "leather", None);
        assert!(world.players[&1].plan.job.is_none());
        let key = deer.key("hide");
        world.craft_selected(
            1,
            "hardened_leather",
            None,
            [(key.clone(), 1)].into(),
            false,
        );
        assert!(world.players[&1].plan.job.is_none());
        world
            .players
            .get_mut(&1)
            .unwrap()
            .character
            .inventory
            .add("bark", 1);
        let input = if hardened {
            "hardened_leather"
        } else {
            "leather"
        };
        let output = if hardened {
            "hardened_helm"
        } else {
            "leather_helm"
        };
        world.craft_selected(1, input, None, [(key.clone(), 1)].into(), false);
        for _ in 0..40 {
            world.tick();
        }
        let bag = &world.players[&1].character.inventory;
        assert_eq!(bag.count("bark"), u32::from(!hardened));
        assert_eq!(bag.count("hide"), 2);
        assert_eq!(bag.lots[input][0].material, Some(deer.tan(1000, hardened)));
        world.craft(1, output, None);
        for _ in 0..40 {
            world.tick();
        }
        let vest = &world.players[&1].character.inventory.lots[output][0];
        assert_eq!(
            vest.material.unwrap().quality_thirds,
            crafting::craftsmanship(340, "Leatherworking", 800)
        );
        assert_eq!(vest.protection(), armor);
        assert_eq!(vest.condition, Some(items::Condition { current: max, max }));
        assert_eq!(vest.material.unwrap().original, 35);
        world.craft_selected(1, "leather", None, [(key.clone(), 1)].into(), false);
        world.tick();
        assert!(world.players[&1].plan.activity.is_some());
        world.drop_item(1, &key, 1);
        for _ in 0..40 {
            world.tick();
        }
        let bag = &world.players[&1].character.inventory;
        assert_eq!(bag.count(input), 0);
        assert_eq!(bag.lots["hide"], [Lot::stack("hide", 1, Some(bear))]);
    }
}

#[test]
fn backpack_stacks_by_grade_and_preserves_each_material_through_splits_and_saves() {
    use items::Species::{Bear, Deer};
    let mut bag = Inventory::default();
    let superior = Material::skin(Deer, 38, 500);
    let good = Material::skin(Deer, 33, 0);
    for (i, original) in [38, 33, 35, 20, 26, 35, 37, 29, 28, 39, 38]
        .into_iter()
        .enumerate()
    {
        let rank = if original >= 35 { 500 + i as u16 } else { 0 };
        let m = Material::skin(Deer, original, rank);
        bag.put(Lot::stack("hide", 1, Some(m)));
    }
    let hides = &bag.lots["hide"];
    assert_eq!(hides.len(), 2);
    assert_eq!((hides[0].count, hides[1].count), (6, 5));
    assert_eq!(hides[0].key, superior.key("hide"));
    assert_eq!(hides[1].key, good.key("hide"));
    assert_eq!(
        serde_json::to_value(hides).unwrap()[0]["preview"],
        json!([
            [superior.units, superior.quality_thirds],
            [Material::skin(Deer, 35, 502).units, 240],
            [Material::skin(Deer, 35, 505).units, 240]
        ])
    );
    let saved = serde_json::to_string(&bag.saved_lots("hide")).unwrap();
    let mut restored = Inventory::default();
    assert!(restored.restore_saved("hide", 11, serde_json::from_str(&saved).unwrap()));
    assert_eq!(restored, bag);
    let key = superior.key("hide");
    assert!(restored.take(&key, 7).is_none());
    assert_eq!(restored, bag);
    let part = restored.take(&key, 2).unwrap();
    assert_eq!(part.count, 2);
    assert_eq!(part.material, Some(superior));
    assert_eq!(
        restored.lots["hide"][0].material,
        Some(Material::skin(Deer, 35, 505))
    );
    let mut recipient = Inventory::default();
    recipient.put(part);
    assert_eq!(recipient.take(&key, 1).unwrap().material, Some(superior));
    assert_eq!(
        recipient.take(&key, 1).unwrap().material,
        Some(Material::skin(Deer, 35, 502))
    );
    assert_eq!(restored.lots["hide"][1].count, 5);
    for m in [
        Material::skin(Deer, 40, 1000).tan(1000, false),
        Material::skin(Deer, 39, 1000).tan(1000, false),
        Material::skin(Deer, 40, 1000).tan(1000, true),
        Material::skin(Bear, 40, 1000).tan(1000, false),
    ] {
        recipient.put(Lot::stack(
            if m.hardened {
                "hardened_leather"
            } else {
                "leather"
            },
            1,
            Some(m),
        ));
    }
    assert_eq!(recipient.lots["leather"].len(), 2);
    assert_eq!(recipient.count("hardened_leather"), 1);
    assert_eq!(recipient.lots["leather"][0].count, 2);
}

#[test]
fn a_changed_front_of_the_selected_grade_cancels_tanning() {
    let mut file = map();
    file["objects"] = json!([{"kind":"tannery","x":5,"z":4}]);
    let mut world = World::new(parse(&file).unwrap());
    let mut c = character(1);
    let first = Material::skin(items::Species::Deer, 38, 0);
    let second = Material::skin(items::Species::Deer, 35, 0);
    let key = first.key("hide");
    c.inventory.put(Lot::stack("hide", 2, Some(first)));
    c.inventory.put(Lot::stack("hide", 2, Some(second)));
    world.join(1, c);
    world.join_at(2, character(2), Some((4, 5)));
    world.tick();
    world.craft_selected(1, "leather", None, [(key.clone(), 1)].into(), false);
    world.tick();
    assert!(world.players[&1].plan.activity.is_some());
    world.give(1, "p2", &key, 3);
    for _ in 0..40 {
        world.tick();
    }
    let bag = &world.players[&1].character.inventory;
    assert_eq!(bag.count("leather"), 0);
    assert_eq!(bag.lots["hide"], [Lot::stack("hide", 1, Some(second))]);
    let tile = world.players[&2].position();
    world.drop_item(2, &key, 3);
    world.take_pile(1, tile);
    let bag = &mut world.players.get_mut(&1).unwrap().character.inventory;
    assert_eq!(bag.lots["hide"].len(), 1);
    assert_eq!(bag.take(&key, 2).unwrap().material, Some(second));
    assert_eq!(bag.take(&key, 2).unwrap().material, Some(first));
}

#[test]
fn banking_checks_the_open_door_on_each_transfer_and_requires_a_new_click() {
    for facing in 0..4 {
        let mut file = great_hall(facing);
        file["objects"][0]["kind"] = json!("bank");
        let mut world = World::new(parse(&file).unwrap());
        let door = world.grid.doors[0];
        let at = world.grid.tellers[0];
        let mut c = character(1);
        c.coins = 100;
        world.join_at(1, c, Some((door.outside.x, door.outside.z)));
        let open = || Input::Station {
            x: at.x,
            z: at.z,
            run: false,
        };
        let deposit = |revision| Input::Bank {
            revision,
            action: Transfer::Coins {
                deposit: true,
                count: 40,
            },
        };
        world.input(1, open());
        assert_eq!(world.players[&1].banking, None);
        world.input(1, hall_door(true));
        world.tick();
        assert_eq!(world.players[&1].tellers, [at]);
        world.input(1, open());
        assert_eq!(world.players[&1].banking, Some(at));
        world.input(1, deposit(0));
        world.input(1, deposit(0));
        assert_eq!(world.players[&1].character.coins, 60);
        world.grid.set_door(door, false);
        world.input(1, deposit(1));
        assert!(world.players[&1].banking.is_none());
        world.grid.set_door(door, true);
        world.input(1, deposit(1));
        assert_eq!(world.players[&1].character.bank.coins, 40);
        world.input(1, open());
        world.join_at(2, character(2), Some((door.inside.x, door.inside.z)));
        world.input(2, hall_door(false));
        world.input(2, hall_door(true));
        world.input(1, deposit(1));
        assert!(world.players[&1].banking.is_none());
        assert_eq!(world.players[&1].character.bank.coins, 40);
        world.input(1, open());
        world.tick();
        world.players.get_mut(&1).unwrap().character.tile = door.outside.offset(1, 1);
        let close = messages(&world.tick(), 1);
        assert!(
            close
                .iter()
                .any(|m| m["type"] == "bank" && m["box"].is_null())
        );
        world.grid.set_door(door, false);
        world.players.get_mut(&1).unwrap().character.tile = door.center;
        world.input(1, open());
        assert_eq!(world.players[&1].banking, Some(at));
    }
}

#[test]
fn separate_stacks_full_box_and_failed_transfers_preserve_quantities() {
    use Transfer::*;
    let mut c = character(1);
    c.inventory.add("logs", 60);
    c.coins = 100;
    let logs = |count, to| Deposit {
        item: "logs".into(),
        count,
        to,
    };
    c.transfer(logs(40, Some(0))).unwrap();
    c.transfer(logs(10, Some(4))).unwrap();
    c.transfer(Move {
        from: 0,
        to: 5,
        count: 4,
    })
    .unwrap();
    c.transfer(Withdraw { from: 4, count: 3 }).unwrap();
    c.transfer(logs(5, None)).unwrap();
    assert_eq!(c.bank.slots[0].as_ref().unwrap().count, 41);
    assert_eq!(c.bank.slots[4].as_ref().unwrap().count, 7);
    c.transfer(Move {
        from: 5,
        to: 4,
        count: 4,
    })
    .unwrap();
    assert_eq!(c.bank.slots[4].as_ref().unwrap().count, 11);
    assert!(c.bank.slots[5].is_none());
    c.inventory.add("axes", 23);
    for _ in 0..23 {
        let item = c.inventory.lots["axes"][0].key.clone();
        c.transfer(Deposit {
            item,
            count: 1,
            to: None,
        })
        .unwrap();
    }
    c.transfer(Move {
        from: 0,
        to: 1,
        count: 41,
    })
    .unwrap();
    c.transfer(logs(8, None)).unwrap();
    assert_eq!(c.bank.slots[1].as_ref().unwrap().count, 49);
    c.transfer(Coins {
        deposit: true,
        count: 80,
    })
    .unwrap();
    c.transfer(Coins {
        deposit: false,
        count: 10,
    })
    .unwrap();
    assert_eq!((c.coins, c.bank.coins), (30, 70));
    let before = c.clone();
    for invalid in [
        Deposit {
            item: "axes".into(),
            count: 1,
            to: None,
        },
        Deposit {
            item: "axes".into(),
            count: 1,
            to: Some(1),
        },
        Withdraw { from: 1, count: 50 },
        Withdraw { from: 25, count: 1 },
        Coins {
            deposit: false,
            count: 71,
        },
        Coins {
            deposit: true,
            count: 0,
        },
        Move {
            from: 1,
            to: 2,
            count: 2,
        },
        Move {
            from: 1,
            to: 25,
            count: 49,
        },
    ] {
        assert!(c.transfer(invalid).is_err());
        assert_eq!(c, before);
    }
}

#[test]
fn successive_coin_only_deaths_keep_the_first_cairn_and_protect_deposits() {
    let mut world = start();
    let c = &mut world.players.get_mut(&1).unwrap().character;
    c.inventory = Inventory::default();
    *c.gear = Equipment::default();
    c.coins = 100;
    c.transfer(Transfer::Coins {
        deposit: true,
        count: 80,
    })
    .unwrap();
    c.tile = Tile::new(6, 6);
    world.defeat(1);
    let c = &mut world.players.get_mut(&1).unwrap().character;
    assert_eq!(c.coins, 0);
    c.coins = 3;
    world.defeat(1);
    let c = world.leave(1).unwrap();
    let grave = c.grave.as_ref().unwrap();
    assert_eq!((grave.coins, grave.tile), (23, Tile::new(6, 6)));
    assert_eq!(grave.items, Inventory::default());
    world.join(2, c);
    world.reclaim(2);
    world.reclaim(2);
    let c = &world.players[&2].character;
    assert_eq!((c.coins, c.bank.coins), (23, 80));
    assert!(c.grave.is_none());
}

#[test]
fn gm_cannot_exceed_the_skill_pool_by_one_tenth() {
    let mut w = start();
    let c = &mut w.players.get_mut(&1).unwrap().character;
    c.gm = true;
    for &skill in &SKILLS[..7] {
        c.tenths.insert(skill.into(), 1000);
    }
    w.gm_set(1, 1, "Mining", 20.0);
    w.gm_set(1, 1, "Mining", 20.1);
    assert_eq!(w.players[&1].character.skill("Mining"), 200);
}

#[test]
fn training_controls_are_private_and_reject_unknown_fields() {
    let mut world = start();
    world.join_at(2, character(2), Some((5, 4)));
    world.tick();
    for mode in [Mode::Lock, Mode::Lower, Mode::Raise] {
        world.input(
            1,
            Input::Training {
                field: "Mining".into(),
                mode,
            },
        );
        let out = world.tick();
        let frame = &messages(&out, 1)[0];
        assert_eq!(
            frame["training"],
            if mode == Mode::Raise {
                json!({})
            } else {
                json!({"Mining":mode})
            }
        );
        assert!(
            messages(&out, 2)
                .iter()
                .all(|m| m.get("training").is_none())
        );
    }
    world.input(
        1,
        Input::Training {
            field: "Coins".into(),
            mode: Mode::Lower,
        },
    );
    assert!(has_line(&world.tick(), 1, "Unknown skill or stat"));
    assert!(world.players[&1].character.training.is_empty());
}

#[test]
fn failed_crafts_spend_one_set_of_inputs_and_count_only_real_output() {
    let mut w = start();
    let c = &mut w.players.get_mut(&1).unwrap().character;
    c.inventory.add("logs", 3);
    w.craft(1, "sword", None);
    assert!(has_line(&w.tick(), 1, "Requires 30 Blacksmithing"));
    w.craft_selected(1, "spear", None, BTreeMap::new(), true);
    w.tick();
    for roll in [50, 49, 99] {
        let job = w.players[&1].plan.job.unwrap();
        w.workshop(1, job, |n| if n == 100 { roll } else { n - 1 });
    }
    let bag = &w.players[&1].character.inventory;
    assert_eq!((bag.logs, bag.count("spear")), (0, 1));
    assert!(has_line(
        &w.tick(),
        1,
        "× 1 added to your backpack. 2 failed."
    ));
}
