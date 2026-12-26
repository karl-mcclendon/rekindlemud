use super::{Character, Grid, Plan, Resident, Species, TICK_MS, Tile, Weapon, Work, World};

const DISENGAGE: u64 = 5_000 / TICK_MS;
const RESPAWN: u64 = 45_000 / TICK_MS;

#[derive(Clone, Copy, Default)]
pub(super) struct Combat {
    pub strike: u64,
    ready: u64,
    until: u64,
    grace: u64,
}

impl Combat {
    pub fn active(self, now: u64) -> bool {
        now < self.until
    }

    pub fn revive(&mut self, now: u64) {
        if !self.active(now) {
            self.grace = now + DISENGAGE;
        }
    }

    fn hit(&mut self, now: u64, delay: u64) {
        self.strike = now;
        self.ready = now + delay;
        self.until = now + DISENGAGE;
    }
}

impl Species {
    pub(super) fn max_hp(self) -> u16 {
        match self {
            Self::Villager => 1,
            Self::Deer => 18,
            Self::Sheep => 12,
            Self::Wolf => 34,
            Self::Boar => 50,
            Self::Bear => 84,
        }
    }
}

impl Character {
    fn reach(&self) -> u16 {
        if matches!(self.gear.weapon_kind(), Some(Weapon::Spear)) {
            2
        } else {
            1
        }
    }

    fn attack_skill(&self) -> &'static str {
        if self.gear.weapon.is_some() {
            "Melee"
        } else {
            "Wrestling"
        }
    }

    fn damage(&self) -> u16 {
        let power = self.gear.weapon.as_ref().map_or(3, super::Lot::power);
        power
            + u16::from(self.stats.str.saturating_sub(10)) / 3
            + self.skill(self.attack_skill()) / 100
            + self.skill("Tactics") / 200
    }

    fn recover(&mut self, now: u64, fighting: bool) -> bool {
        let before = (self.hp, self.stamina);
        if !fighting && now.is_multiple_of(3_000 / TICK_MS) {
            self.hp = self.hp.saturating_add(1).min(self.max_hp());
        }
        self.stamina = self
            .stamina
            .saturating_add(if fighting { 1 } else { 5 })
            .min(self.max_stamina());
        before != (self.hp, self.stamina)
    }
}

fn midpoint(from: Tile, target: Tile) -> Tile {
    from.offset((target.x - from.x) / 2, (target.z - from.z) / 2)
}

fn within_reach(grid: &Grid, from: Tile, target: Tile, reach: u16) -> bool {
    match from.distance(target) {
        1 => grid.can_step(from, target),
        2 if reach == 2 => {
            let mid = midpoint(from, target);
            !grid.occupied(mid) && grid.can_step(from, mid) && grid.can_step(mid, target)
        }
        _ => false,
    }
}

fn can_hit_player(grid: &Grid, animal: &Resident, target: Tile) -> bool {
    let spawn = &grid.spawns[animal.group];
    let cornered =
        animal.hp < spawn.kind.max_hp() && !spawn.range.contains(midpoint(animal.tile, target));
    within_reach(grid, animal.tile, target, if cornered { 2 } else { 1 })
}

impl World {
    pub(super) fn attack(&mut self, conn: u64, target: &str) {
        let p = &self.players[&conn];
        let target = target.trim();
        let nearest = self
            .residents
            .iter()
            .enumerate()
            .filter_map(|(i, r)| {
                let spawn = &self.grid.spawns[r.group];
                let distance = p.position().distance(r.tile);
                let matches = target.is_empty()
                    || r.id.eq_ignore_ascii_case(target)
                    || spawn.display().eq_ignore_ascii_case(target);
                (matches
                    && r.alive()
                    && spawn.kind != Species::Villager
                    && p.sees(&self.grid, r.tile))
                .then_some((distance, i))
            })
            .min();
        let Some((_, i)) = nearest else {
            self.line(conn, "error", "Choose an animal within sight.");
            return;
        };
        if p.plan.hunt != Some(i) {
            self.players.get_mut(&conn).unwrap().combat.grace = 0;
            self.chase(conn, i);
        }
    }

    pub(super) fn chase(&mut self, conn: u64, i: usize) {
        let p = &self.players[&conn];
        let from = p.position();
        let r = &self.residents[i];
        if !r.alive() || !p.sees(&self.grid, r.tile) {
            self.plan(conn, Plan::default());
            return;
        }
        let reach = p.character.reach();
        let Some(path) = self.grid.approach(from, r.tile, reach, |tile| {
            self.grid.outdoors(tile)
                && !self.taken(conn, tile)
                && within_reach(&self.grid, tile, r.tile, reach)
        }) else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "You cannot reach that animal.");
            return;
        };
        self.plan(
            conn,
            Plan {
                path,
                hunt: Some(i),
                running: true,
                ..Plan::default()
            },
        );
    }

    pub(super) fn fight(&mut self) {
        if self.now.is_multiple_of(1_000 / TICK_MS) {
            for p in self.players.values_mut() {
                if p.character.recover(self.now, p.combat.active(self.now)) {
                    p.save = true;
                    p.needs_state = true;
                }
            }
        }
        let hunting: Vec<_> = self
            .players
            .iter()
            .filter_map(|(&conn, p)| Some((conn, p.plan.hunt?)))
            .collect();
        for (conn, i) in hunting {
            let p = &self.players[&conn];
            let r = &self.residents[i];
            if !r.alive() || !p.sees(&self.grid, r.tile) {
                self.plan(conn, Plan::default());
                continue;
            }
            if p.step_at > self.now {
                continue;
            }
            let end = p.plan.path.back().copied().unwrap_or(p.position());
            if !within_reach(&self.grid, end, r.tile, p.character.reach()) {
                self.chase(conn, i);
            } else if p.plan.path.is_empty() && self.now >= p.combat.ready {
                if p.character.stamina < 8 {
                    self.plan(conn, Plan::default());
                    self.line(conn, "error", "You're too tired to keep fighting.");
                } else {
                    self.strike(conn, i, super::draw);
                }
            }
        }
    }

    fn strike(&mut self, conn: u64, i: usize, mut draw: impl FnMut(u32) -> u32) {
        let p = self.players.get_mut(&conn).unwrap();
        let r = &mut self.residents[i];
        let from = p.position();
        let c = &mut p.character;
        p.facing = Tile::new(r.tile.x - from.x, r.tile.z - from.z);
        let haste = u64::from(c.stats.dex.saturating_sub(10) / 5).min(6);
        p.combat.hit(self.now, 900 / TICK_MS - haste);
        p.plan.engaged = true;
        p.save = true;
        p.needs_state = true;
        c.stamina -= 8;
        let skill = c.attack_skill();
        let damage = c.damage().min(r.hp);
        let warning = super::items::wear(&mut c.gear.weapon, &mut draw);
        let ceiling = self.grid.spawns[r.group].kind.training_limit();
        c.train(skill, ceiling, true, &mut draw);
        c.train("Tactics", ceiling, true, &mut draw);
        r.hp -= damage;
        r.combat.until = self.now + DISENGAGE;
        self.actors_changed = true;
        let spawn = &self.grid.spawns[r.group];
        let name = spawn.display().to_ascii_lowercase();
        if r.alive() {
            if spawn.kind != Species::Bear {
                if matches!(spawn.kind, Species::Wolf | Species::Boar) && r.target != Some(c.id) {
                    r.combat.ready = r.combat.ready.max(self.now + 800 / TICK_MS);
                }
                r.target = Some(c.id);
            }
            self.line(conn, "system", format!("You hit the {name} for {damage}."));
        } else {
            self.ground.leave_corpse(r, spawn.kind, c.id, self.now);
            self.ground.slain.push(r.id.clone());
            r.combat.until = self.now + RESPAWN;
            self.grid.set_occupied(r.tile, false);
            for hunter in self.players.values_mut().filter(|p| p.plan.hunt == Some(i)) {
                hunter.plan = Plan::default();
                hunter.needs_state = true;
            }
            self.line(
                conn,
                "system",
                format!("You killed the {name}. Use a blade to skin it."),
            );
        }
        if let Some(message) = warning {
            self.line(conn, "system", message);
        }
    }

    pub(super) fn wildlife(&mut self, i: usize) -> bool {
        let r = &self.residents[i];
        let spawn = &self.grid.spawns[r.group];
        if spawn.kind == Species::Villager
            || spawn.kind != Species::Bear && r.hp == spawn.kind.max_hp()
        {
            return false;
        }
        if !r.alive() {
            if !r.combat.active(self.now) {
                self.repopulate(i);
            }
            return true;
        }
        let from = r.tile;
        let kind = spawn.kind;
        let target = self
            .players
            .iter()
            .filter_map(|(&conn, p)| {
                let distance = from.distance(p.position());
                let known = r.target == Some(p.character.id);
                let recovering = p.combat.grace > self.now
                    || p.plan.job.is_some_and(|job| {
                        job.work == Work::Recover && p.position().distance(job.target) <= 5
                    });
                if recovering && !known && !p.combat.active(self.now) {
                    return None;
                }
                let threatened = match kind {
                    Species::Bear => {
                        (distance <= 4 || known && distance <= 7)
                            && p.position().distance(self.grid.spawn) > 2
                            || p.plan.hunt == Some(i) && distance <= 2
                    }
                    _ => known && distance <= 5 && r.combat.active(self.now),
                };
                (threatened && self.grid.outdoors(p.position())).then_some((!known, distance, conn))
            })
            .min();
        let Some((_, _, conn)) = target else {
            let r = &mut self.residents[i];
            r.target = None;
            if !r.combat.active(self.now) && r.hp < kind.max_hp() {
                r.hp = kind.max_hp();
                self.actors_changed = true;
            }
            return false;
        };
        if matches!(kind, Species::Wolf | Species::Boar | Species::Bear) {
            self.fight_back(conn, i, super::draw);
        }
        if self.residents[i].target.is_some() && self.residents[i].step_at <= self.now {
            self.pursue(conn, i);
        }
        true
    }

    fn pursue(&mut self, conn: u64, i: usize) {
        let from = self.residents[i].tile;
        let spawn = &self.grid.spawns[self.residents[i].group];
        let target = self.players[&conn].position();
        let free = |tile| {
            spawn.range.contains(tile)
                && tile != self.grid.spawn
                && self.grid.roaming_tile(tile)
                && !self.grid.occupied(tile)
                && !self.players.values().any(|p| {
                    p.position() == tile
                        || p.plan.path.front() == Some(&tile)
                        || p.plan.path.back() == Some(&tile)
                })
        };
        let next = if matches!(spawn.kind, Species::Deer | Species::Sheep) {
            self.grid
                .neighbors(from)
                .filter(|&tile| free(tile) && tile.distance(target) > from.distance(target))
                .max_by_key(|tile| tile.x.abs_diff(target.x) + tile.z.abs_diff(target.z))
        } else {
            if can_hit_player(&self.grid, &self.residents[i], target) {
                return;
            }
            let direct = from.offset((target.x - from.x).signum(), (target.z - from.z).signum());
            if self.grid.can_step(from, direct) && free(direct) {
                Some(direct)
            } else {
                self.grid
                    .route(from, target)
                    .and_then(|mut path| path.pop_front())
                    .filter(|&tile| free(tile))
            }
        };
        let r = &mut self.residents[i];
        if let Some(next) = next {
            r.advance(self.now, next);
            self.grid.move_resident(from, next);
            self.actors_changed = true;
        } else {
            r.step_at = self.now + 250 / TICK_MS;
        }
    }

    fn fight_back(&mut self, conn: u64, i: usize, mut draw: impl FnMut(u32) -> u32) {
        let p = self.players.get_mut(&conn).unwrap();
        let r = &mut self.residents[i];
        let pos = p.position();
        if r.target != Some(p.character.id) {
            r.target = Some(p.character.id);
            r.facing = Tile::new((pos.x - r.tile.x).signum(), (pos.z - r.tile.z).signum());
            self.actors_changed = true;
            r.combat.ready = r.combat.ready.max(self.now + 800 / TICK_MS);
            p.combat.until = self.now + DISENGAGE;
            self.line(conn, "system", "A bear growls and turns toward you.");
            return;
        }
        if self.now < r.combat.ready || self.now < r.step_at || !can_hit_player(&self.grid, r, pos)
        {
            return;
        }
        let c = &mut p.character;
        let region = super::items::hit_region(draw(100));
        let location = super::items::REGIONS[region].0;
        let protection = c.gear.armor[region].as_ref().map_or(0, super::Lot::power)
            + c.gear.shield.as_ref().map_or(0, super::Lot::power);
        let spawn = &self.grid.spawns[r.group];
        let (power, delay): (u16, u64) = match spawn.kind {
            Species::Wolf => (9, 1_000),
            Species::Boar => (16, 1_500),
            Species::Bear => (27, 1_300),
            _ => unreachable!(),
        };
        let damage = power.saturating_sub(protection);
        if c.gear.shield.is_some() {
            c.train("Parrying", spawn.kind.training_limit(), true, &mut draw);
        }
        let warnings = c.gear.defend(region, damage, &mut draw);
        r.facing = Tile::new(pos.x - r.tile.x, pos.z - r.tile.z);
        r.combat.hit(self.now, delay / TICK_MS);
        p.combat.until = self.now + DISENGAGE;
        c.hp = c.hp.saturating_sub(damage);
        p.save = true;
        p.needs_state = true;
        self.actors_changed = true;
        let dead = c.hp == 0;
        if dead {
            r.target = None;
        }
        self.line(
            conn,
            "system",
            format!(
                "The {} hits your {location} for {damage}.",
                spawn.display().to_ascii_lowercase()
            ),
        );
        for message in warnings.into_iter().flatten() {
            self.line(conn, "system", message);
        }
        if dead {
            self.defeat(conn);
        }
    }

    fn repopulate(&mut self, i: usize) {
        let r = &self.residents[i];
        let spawn = &self.grid.spawns[r.group];
        let available: Vec<_> = spawn
            .range
            .tiles(0)
            .filter(|&tile| {
                tile != self.grid.spawn
                    && !self.grid.occupied(tile)
                    && self.grid.reachable_from_spawn(tile)
                    && self.grid.roaming_tile(tile)
                    && !self.players.values().any(|p| {
                        p.position() == tile
                            || p.plan.path.front() == Some(&tile)
                            || p.plan.path.back() == Some(&tile)
                    })
            })
            .collect();
        if !available.is_empty() {
            let tile = available[super::draw(available.len() as u32) as usize];
            self.residents[i] = Resident::new(i, r.group, tile, spawn);
            self.grid.set_occupied(tile, true);
            self.actors_changed = true;
        } else {
            self.residents[i].combat.until = self.now + 1_000 / TICK_MS;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{Input, Look};
    use serde_json::json;

    #[test]
    fn combat_interrupts_the_bank_until_disengagement() {
        let mut world = World::parse(json!({
            "version":1, "name":"Meadow", "spawn":{"x":6,"z":9},
            "terrain":vec!["gggggggggggg";12], "objects":[{"kind":"bank","x":6,"z":5}]
        }))
        .unwrap();
        world.join(1, hunter(1));
        world.command(1, "open");
        world.tick();
        let at = world.grid.tellers[0];
        world.open_bank(1, at);
        assert_eq!(world.players[&1].banking, Some(at));
        world.players.get_mut(&1).unwrap().combat.hit(world.now, 1);
        world.tick();
        assert_eq!(world.players[&1].banking, None);
        world.open_bank(1, at);
        assert_eq!(world.players[&1].banking, None);
        world.now += DISENGAGE;
        world.open_bank(1, at);
        assert_eq!(world.players[&1].banking, Some(at));
    }

    #[test]
    fn gm_stat_range_keeps_combat_and_crafting_curves() {
        for (level, dex, health, stamina, damage, delay, work) in [
            (10, 10, 100, 100, 3, 900, 1200),
            (40, 40, 220, 220, 13, 600, 900),
            (100, 25, 460, 160, 33, 750, 500),
        ] {
            let mut world = meadow("bear", false);
            let mut gm = Character::new(1, "Aldric".into(), Look::default());
            gm.gm = true;
            world.join(1, gm);
            world.gm_set(1, 1, "Strength", level.into());
            world.gm_set(1, 1, "Intelligence", level.into());
            world.gm_set(1, 1, "Dexterity", dex.into());
            let c = &world.players[&1].character;
            assert_eq!((c.hp, c.stamina), (100, 100));
            assert_eq!((c.max_hp(), c.max_stamina()), (health, stamina));
            assert_eq!(c.work_ticks("Cooking") * TICK_MS, work);
            assert_eq!(c.damage(), damage);
            world.strike(1, 0, |n| n - 1);
            assert_eq!(
                (world.players[&1].combat.ready - world.now) * TICK_MS,
                delay
            );
        }
    }

    fn meadow(kind: &str, roaming: bool) -> World {
        let area = json!({"x":6,"z":5,"w":1,"h":1});
        let range = if roaming {
            json!({"x":2,"z":2,"w":9,"h":9})
        } else {
            area.clone()
        };
        World::parse(json!({
            "version":1, "name":"Meadow", "spawn":{"x":2,"z":5},
            "terrain":vec!["gggggggggggg";12], "objects":[],
            "spawns":[{"kind":kind,"name":"Wild","count":1,"area":area,"range":range}]
        }))
        .unwrap()
    }

    fn hunter(id: i64) -> Character {
        let mut c = Character::new(id, format!("Hunter{id}"), Look::default());
        c.inventory.take("axes", 1);
        c.gear.weapon = Some(crate::world::Lot::piece("axes", None));
        c
    }

    #[test]
    fn combat_checks_each_skill_against_the_opponent() {
        for (kind, ceiling) in [
            ("sheep", 250),
            ("deer", 450),
            ("wolf", 550),
            ("boar", 650),
            ("bear", 800),
        ] {
            let mut world = meadow(kind, false);
            let mut c = hunter(1);
            c.tenths.insert("Melee".into(), ceiling);
            c.tenths.insert("Tactics".into(), ceiling - 1);
            world.join_at(1, c, Some((5, 5)));
            world.strike(1, 0, |_| 0);
            let c = &world.players[&1].character;
            assert_eq!((c.skill("Melee"), c.skill("Tactics")), (ceiling, ceiling));
            assert_eq!(c.stats.str, 11);
        }
    }

    #[test]
    fn wolves_and_boars_retaliate_only_against_their_attacker() {
        for (kind, damage) in [("wolf", 9), ("boar", 16)] {
            let mut world = meadow(kind, false);
            world.join_at(1, hunter(1), Some((5, 5)));
            world.join_at(2, hunter(2), Some((6, 4)));
            for _ in 0..60 {
                world.tick();
            }
            assert!(world.residents[0].target.is_none());
            assert_eq!(world.players[&1].character.hp, 100);
            world.strike(2, 0, |_| 99);
            for _ in 0..18 {
                world.tick();
            }
            assert_eq!(world.players[&1].character.hp, 100);
            assert_eq!(world.players[&2].character.hp, 100 - damage);
            world.relocate(2, Tile::new(0, 0));
            for _ in 0..120 {
                world.tick();
            }
            assert_eq!(world.players[&1].character.hp, 100);
            assert!(world.residents[0].target.is_none());
        }
    }

    #[test]
    fn bare_hands_use_wrestling_for_damage_and_training() {
        let mut world = meadow("deer", false);
        let mut c = Character::new(1, "Orin".into(), Look::default());
        c.tenths.insert("Wrestling".into(), 200);
        assert_eq!(c.damage(), 5);
        world.join_at(1, c, Some((5, 5)));
        world.strike(1, 0, |_| 0);
        let c = &world.players[&1].character;
        assert_eq!(
            (c.skill("Wrestling"), c.skill("Melee"), c.skill("Tactics")),
            (201, 0, 1)
        );
    }

    #[test]
    fn a_killing_blow_can_break_a_weapon_after_dealing_its_damage() {
        let mut world = meadow("deer", false);
        let mut c = hunter(1);
        c.gear.weapon.as_mut().unwrap().condition =
            Some(crate::world::items::Condition { current: 0, max: 1 });
        world.join_at(1, c, Some((5, 5)));
        world.residents[0].hp = 9;
        world.strike(1, 0, |_| 0);
        assert!(!world.residents[0].alive());
        assert!(world.players[&1].character.gear.weapon.is_none());
        assert_eq!(world.players[&1].character.skill("Melee"), 1);
        assert_eq!(world.players[&1].character.skill("Wrestling"), 0);
        assert_eq!(world.players[&1].character.inventory.axes, 0);
    }

    #[test]
    fn hits_use_body_area_and_wear_only_the_struck_piece_and_shield() {
        use crate::world::{
            Lot, Material,
            items::{self, Condition, Species as Hide},
        };
        let mut distribution = [0; 9];
        for roll in 0..100 {
            distribution[items::hit_region(roll)] += 1;
        }
        assert_eq!(distribution, [40, 8, 3, 10, 10, 4, 15, 7, 3]);
        let mut roll = 0;
        for (i, piece) in [
            "cuirass",
            "helm",
            "gorget",
            "spaulders",
            "bracers",
            "gloves",
            "cuisses",
            "greaves",
            "boots",
        ]
        .iter()
        .enumerate()
        {
            for shield in [false, true] {
                for (kind, protection) in [("", 0), ("leather", 8), ("hardened", 13)] {
                    let mut world = meadow("bear", true);
                    let mut c = hunter(1);
                    c.stats.str = 30;
                    c.gear.clothes = Default::default();
                    let hide = Material::skin(Hide::Deer);
                    let other = if i == 0 {
                        "leather_helm"
                    } else {
                        "leather_cuirass"
                    };
                    let spare = Lot::piece(other, Some(hide.tan(false)));
                    let adjacent = usize::from(i == 0);
                    c.gear.armor[adjacent] = Some(spare.clone());
                    let remaining = c.gear.strength();
                    if protection > 0 {
                        let id = format!("{kind}_{piece}");
                        assert_eq!(items::slot(&id), Some(items::REGIONS[i].0));
                        let mut lot = Lot::piece(&id, Some(hide.tan(kind == "hardened")));
                        lot.condition = Some(Condition { current: 0, max: 1 });
                        c.gear.armor[i] = Some(lot);
                    }
                    c.gear.shield = shield.then(|| Lot::piece("shield", None));
                    world.join_at(1, c, Some((5, 5)));
                    world.fight_back(1, 0, |_| panic!());
                    world.now += 100;
                    let mut location = Some(roll);
                    world.fight_back(1, 0, |_| location.take().unwrap_or(0));
                    let c = &world.players[&1].character;
                    assert_eq!(c.skill("Parrying"), u16::from(shield));
                    assert_eq!(c.hp, 100 - 27 + protection + 7 * u16::from(shield));
                    assert_eq!(c.gear.armor[adjacent].as_ref(), Some(&spare));
                    assert!(c.gear.armor[i].is_none());
                    assert_eq!(c.gear.strength(), remaining);
                    assert_eq!(
                        c.gear.shield.as_ref().map(|s| s.condition.unwrap().current),
                        shield.then_some(19)
                    );
                }
            }
            roll += distribution[i];
        }
    }

    #[test]
    fn masterwork_armor_and_shield_each_scale_before_reducing_damage() {
        use crate::world::{Lot, Material, items::Species as Hide};
        let mut world = meadow("bear", true);
        let mut c = hunter(1);
        let leather = Material::skin(Hide::Deer).tan(true);
        let grade = crate::world::items::Grade::Masterwork;
        c.gear.armor[0] = Some(Lot::finished("hardened_cuirass", Some(leather), grade));
        c.gear.shield = Some(Lot::finished("shield", None, grade));
        let hp = c.hp;
        world.join_at(1, c, Some((5, 5)));
        world.fight_back(1, 0, |_| panic!());
        world.now += 100;
        world.fight_back(1, 0, |_| 0);
        let c = &world.players[&1].character;
        assert_eq!(c.hp, hp - 3);
    }

    #[test]
    fn a_lethal_bear_hit_wears_gear_before_the_grave_is_filled() {
        use crate::world::{
            Lot, Material,
            items::{Condition, Species as Hide},
        };
        let mut world = meadow("bear", true);
        let mut c = hunter(1);
        c.hp = 7;
        let leather = Material::skin(Hide::Bear).tan(true);
        c.gear.armor[0] = Some(Lot::piece("hardened_cuirass", Some(leather)));
        c.gear.shield = Some(Lot::piece("shield", None));
        c.gear.shield.as_mut().unwrap().condition = Some(Condition { current: 0, max: 1 });
        world.join_at(1, c, Some((5, 5)));
        world.fight_back(1, 0, |_| panic!());
        world.now += 100;
        world.fight_back(1, 0, |_| 0);
        let items = &world.players[&1].character.grave.as_ref().unwrap().items;
        assert_eq!(items.count("shield"), 0);
        let vest = &items.lots["hardened_cuirass"][0];
        assert_eq!(
            vest.condition,
            Some(Condition {
                current: 49,
                max: 50
            })
        );
        assert_eq!(vest.material, Some(leather));
    }

    #[test]
    fn sheep_roam_within_the_pen_and_keep_their_own_fleece_timer() {
        let mut world = meadow("sheep", true);
        let mut shearer = hunter(1);
        shearer.inventory.add("shears", 1);
        world.join_at(1, shearer, Some((5, 5)));
        world.shear(1, "n1");
        assert!(world.players[&1].plan.job.is_none());
        world.use_item(1, "shears");
        world.shear(1, "n1");
        world.tick();
        assert!(world.players[&1].plan.activity.is_some());
        world.use_item(1, "knife");
        assert!(world.players[&1].plan.job.is_none());
        assert_eq!(world.residents[0].fleece_at, 0);
        world.use_item(1, "shears");
        world.shear(1, "n1");
        for _ in 0..80 {
            world.tick();
            if world.players[&1].plan.job.is_none() {
                break;
            }
        }
        assert_eq!(world.players[&1].character.inventory.count("wool"), 2);
        let start = world.residents[0].tile;
        let regrowth = world.now + 30_000 / TICK_MS;
        assert_eq!(world.residents[0].fleece_at, regrowth);
        let mut moved = false;
        while world.now + 1 < regrowth {
            world.tick();
            let sheep = &world.residents[0];
            assert!(world.grid.spawns[0].range.contains(sheep.tile));
            moved |= sheep.tile != start;
            assert!(
                sheep
                    .actor(&world.grid.spawns[0], world.now)
                    .vitals
                    .unwrap()
                    .shorn
            );
        }
        assert!(moved);
        world.shear(1, "n1");
        assert!(world.players[&1].plan.job.is_none());
        world.tick();
        world.shear(1, "n1");
        assert!(world.players[&1].plan.job.is_some());
    }

    #[test]
    fn a_fleece_can_only_be_taken_once_even_when_two_players_shear_then_skin() {
        for shorn in [true, false] {
            let mut world = meadow("sheep", false);
            for id in 1..=2 {
                let mut player = hunter(id);
                player.tenths.insert("Leatherworking".into(), 1000);
                player.inventory.add("shears", 1);
                world.join_at(id as u64, player, Some((5, 4 + id as i16)));
                if shorn {
                    world.use_item(id as u64, "shears");
                    world.shear(id as u64, "n1");
                }
            }
            for _ in 0..40 {
                world.tick();
            }
            let wool = |w: &World| {
                w.players
                    .values()
                    .map(|p| p.character.inventory.count("wool"))
                    .sum::<u32>()
            };
            assert_eq!(wool(&world), if shorn { 2 } else { 0 });
            world.use_item(1, "knife");
            world.attack(1, "sheep");
            for _ in 0..40 {
                world.tick();
            }
            assert!(!world.residents[0].alive());
            let body = world.ground.resources.corpses[0].id;
            world.now += 31_000 / TICK_MS;
            world.skin(1, body);
            for _ in 0..50 {
                world.tick();
            }
            assert!(world.ground.resources.corpses.is_empty());
            assert_eq!(wool(&world), 2);
            assert_eq!(world.players[&1].character.inventory.count("meat"), 2);
            assert_eq!(world.players[&1].character.inventory.count("hide"), 0);
        }
    }

    #[test]
    fn reconnect_and_retarget_do_not_reset_swing_or_recall_timers() {
        let mut world = meadow("deer", false);
        world.join_at(1, hunter(1), Some((5, 5)));
        world.attack(1, "deer");
        world.tick();
        assert_eq!(world.residents[0].hp, 9);
        let hunter = world.leave(1).unwrap();
        world.join(2, hunter);
        world.recall(2);
        assert_eq!(world.players[&2].position(), Tile::new(5, 5));
        let next = world.players[&2].combat.ready;
        while world.now + 1 < next {
            world.input(2, Input::Stop);
            world.attack(2, "n1");
            world.tick();
            assert_eq!(world.residents[0].hp, 9);
        }
        world.tick();
        assert!(!world.residents[0].alive());
        let c = &world.players[&2].character;
        assert!(c.skill("Melee") <= 2 && c.skill("Tactics") <= 2);
        assert_eq!(c.skill("Leatherworking"), 0);
        assert!(!c.skills().contains_key("Hunting"));
    }

    #[test]
    fn wildlife_can_return_in_sight_anywhere_in_its_range() {
        for kind in ["deer", "sheep", "wolf", "boar", "bear"] {
            let mut world = meadow(kind, false);
            world.grid.spawns[0].range.x = 5;
            world.grid.spawns[0].range.w = 3;
            let only_free = Tile::new(7, 5);
            world.join_at(1, hunter(1), Some((5, 5)));
            world.residents[0].hp = 1;
            world.attack(1, "n1");
            world.tick();
            assert!(!world.residents[0].alive());
            world.join_at(2, hunter(2), Some((6, 5)));
            world.now += RESPAWN;
            world.tick();
            assert!(world.players[&1].sees(&world.grid, only_free));
            assert_eq!(world.residents[0].tile, only_free, "{kind}");
            assert!(world.grid.occupied(only_free));
            assert_eq!(world.residents[0].hp, world.grid.spawns[0].kind.max_hp());
        }
    }

    #[test]
    fn a_contested_kill_pays_once_and_spawns_only_on_clear_ground() {
        let mut world = meadow("deer", false);
        world.join_at(1, hunter(1), Some((5, 5)));
        world.join_at(2, hunter(2), Some((6, 4)));
        world.attack(1, "n1");
        world.attack(2, "n1");
        world.tick();
        let tile = Tile::new(6, 5);
        assert!(!world.grid.occupied(tile));
        assert!(world.players.values().all(|p| p.plan.hunt.is_none()));
        for p in world.players.values() {
            assert_eq!(
                p.character.inventory.count("hide") + p.character.inventory.count("meat"),
                0
            );
        }
        assert_eq!(world.ground.resources.corpses.len(), 1);
        let id = world.ground.resources.corpses[0].id;
        world.skin(1, id);
        assert!(world.players[&1].plan.job.is_none());
        world.skin(2, id);
        world.tick();
        assert!(world.players[&2].plan.activity.is_some());
        world.input(2, Input::Stop);
        world.join_at(3, hunter(3), Some((6, 5)));
        world.now += RESPAWN;
        world.tick();
        assert!(!world.residents[0].alive());
        world.leave(3);
        world.now += 1_000 / TICK_MS;
        world.tick();
        assert!(world.grid.occupied(tile));
        assert_eq!(world.residents[0].hp, Species::Deer.max_hp());
        for conn in [1, 2] {
            world
                .players
                .get_mut(&conn)
                .unwrap()
                .character
                .tenths
                .insert("Leatherworking".into(), 1000);
            world.skin(conn, id);
        }
        world.tick();
        for conn in [1, 2] {
            assert!(world.players[&conn].plan.activity.is_some());
        }
        for _ in 0..40 {
            world.tick();
        }
        assert!(world.ground.resources.corpses.is_empty());
        let c = &world.players[&1].character;
        assert!((1..=2).contains(&c.inventory.count("hide")));
        assert_eq!(c.inventory.count("meat"), 2);
        assert_eq!(world.players[&2].character.inventory.count("hide"), 0);
        world.skin(1, id);
        assert!(world.players[&1].plan.job.is_none());
    }

    #[test]
    fn carcasses_survive_respawn_and_expire_independently_during_work() {
        let mut world = meadow("deer", false);
        let mut c = hunter(1);
        c.gear.weapon = Some(crate::world::Lot::piece("sword", None));
        world.join_at(1, c, Some((5, 5)));
        world.join_at(2, hunter(2), Some((6, 4)));
        world.attack(1, "n1");
        world.tick();
        let id = world.ground.resources.corpses[0].id;
        world.now += 30_000 / TICK_MS - 1;
        world.skin(2, id);
        assert!(world.players[&2].plan.job.is_none());
        world.tick();
        world.skin(2, id);
        world.tick();
        assert!(world.players[&2].plan.activity.is_some());
        world.equip(2, false);
        assert!(world.players[&2].plan.job.is_none());
        world.equip(2, true);
        world.now += RESPAWN;
        world.tick();
        world.attack(1, "n1");
        world.tick();
        let second = world.ground.resources.corpses[1].id;
        assert_ne!(id, second);
        world.now = world.ground.resources.corpses[0].expires - 2;
        world.skin(2, id);
        world.tick();
        assert!(world.players[&2].plan.activity.is_some());
        world.tick();
        assert!(world.players[&2].plan.job.is_none());
        assert_eq!(world.players[&2].character.inventory.count("meat"), 0);
        assert_eq!(world.ground.resources.corpses.len(), 1);
        assert_eq!(world.ground.resources.corpses[0].id, second);
    }

    #[test]
    fn a_hunt_marks_the_animal_as_engaged_only_when_the_first_strike_begins() {
        let mut world = meadow("deer", false);
        world.join_at(1, hunter(1), Some((4, 5)));
        world.attack(1, "n1");
        world.tick();
        let player = &world.players[&1];
        assert!(player.plan.path.is_empty() && player.step_at > world.now);
        assert_eq!(
            json!(player.plan.goal(&world.residents)),
            json!({"target":"n1", "working":false})
        );
        while world.now < world.players[&1].step_at {
            world.tick();
        }
        let player = &world.players[&1];
        assert_eq!(player.combat.strike, world.now);
        assert_eq!(
            json!(player.plan.goal(&world.residents)),
            json!({"target":"n1", "working":true})
        );
    }

    #[test]
    fn a_wounded_deer_flees_and_the_hunter_can_break_off() {
        let mut world = meadow("deer", true);
        world.join_at(1, hunter(1), Some((5, 5)));
        world.attack(1, "n1");
        world.tick();
        assert!(world.residents[0].tile.distance(Tile::new(5, 5)) > 1);
        world.input(1, Input::Stop);
        for _ in 0..DISENGAGE {
            world.tick();
        }
        assert!(world.residents[0].alive());
        assert_eq!(world.players[&1].position(), Tile::new(5, 5));
        world.attack(1, "deer");
        for _ in 0..120 {
            world.tick();
        }
        assert!(!world.residents[0].alive());
    }

    #[test]
    fn an_exhausted_hunter_cannot_attack_or_train_until_rested() {
        let mut world = meadow("deer", false);
        let mut c = hunter(1);
        c.stamina = 7;
        world.join_at(1, c, Some((5, 5)));
        world.attack(1, "deer");
        world.tick();
        let p = &world.players[&1];
        assert!(p.plan.hunt.is_none());
        assert_eq!(p.character.skill("Melee"), 0);
        assert_eq!(world.residents[0].hp, Species::Deer.max_hp());
        world.now = 1_000 / TICK_MS - 1;
        world.tick();
        world.attack(1, "deer");
        world.tick();
        assert_eq!(world.residents[0].hp, 9);
    }

    #[test]
    fn a_hunter_cannot_thrust_through_walls_or_safely_camp_a_bears_boundary() {
        let blocked = World::parse(json!({
            "version":1, "name":"Wall", "spawn":{"x":1,"z":1},
            "terrain":vec!["gggggggggggg";12], "objects":[{"kind":"wall","x":7,"z":5}]
        }))
        .unwrap();
        assert!(!within_reach(
            &blocked.grid,
            Tile::new(8, 5),
            Tile::new(6, 5),
            2
        ));
        let mut world = meadow("bear", false);
        let mut c = hunter(1);
        c.gear.weapon = Some(crate::world::Lot::piece("spear", None));
        world.join_at(1, c, Some((8, 5)));
        world.attack(1, "bear");
        for _ in 0..30 {
            world.tick();
        }
        assert_eq!(world.players[&1].character.hp, 73);
        assert_eq!(world.residents[0].tile, Tile::new(6, 5));
    }

    #[test]
    fn recovering_a_grave_protects_the_return_but_not_an_attack_or_active_pursuit() {
        for pursued in [false, true] {
            let mut world = meadow("bear", false);
            world.join_at(1, hunter(1), Some((7, 5)));
            world.defeat(1);
            if pursued {
                world.move_to(1, Tile::new(5, 5), true);
                for _ in 0..12 {
                    world.tick();
                }
                assert!(world.players[&1].combat.active(world.now));
            }
            world.recover(1);
            for _ in 0..35 {
                world.tick();
            }
            let p = &world.players[&1];
            assert!(p.character.grave.is_none());
            assert_eq!(p.character.inventory.axes, 1);
            assert_eq!(p.character.hp < 100, pursued);
            if !pursued {
                assert!(world.residents[0].target.is_none());
                world.attack(1, "bear");
                world.tick();
                assert_eq!(world.residents[0].target, Some(1));
            }
        }
    }

    #[test]
    fn a_bear_closes_the_gap_and_defeats_an_unarmored_hunter() {
        for gm in [false, true] {
            let mut world = meadow("bear", true);
            let mut character = hunter(1);
            character.gm = gm;
            world.join_at(1, character, Some((9, 5)));
            world.tick();
            assert_eq!(world.residents[0].tile.distance(Tile::new(9, 5)), 2);
            assert!(world.players[&1].combat.active(world.now));
            world.attack(1, "bear");
            for _ in 0..120 {
                world.tick();
            }
            let p = &world.players[&1];
            assert!(p.character.grave.is_some());
            assert_eq!(p.position(), world.grid.spawn);
            assert!(!p.combat.active(world.now));
            assert!(world.residents[0].alive());
            assert_eq!(p.character.gm, gm);
        }
    }

    #[test]
    fn a_spear_reaches_over_clear_ground_and_protective_gear_reduces_damage() {
        let mut world = meadow("bear", true);
        let mut c = hunter(1);
        c.gear.weapon = Some(crate::world::Lot::piece("spear", None));
        c.stats.str = 20;
        c.gear.clothes = Default::default();
        for (i, item) in [
            "leather_cuirass",
            "leather_helm",
            "leather_gorget",
            "leather_spaulders",
            "leather_bracers",
            "leather_gloves",
            "leather_cuisses",
            "leather_greaves",
            "leather_boots",
        ]
        .iter()
        .enumerate()
        {
            c.gear.armor[i] = Some(crate::world::Lot::piece(
                item,
                Some(crate::world::Material::skin(
                    crate::world::items::Species::Deer,
                )),
            ));
        }
        c.gear.shield = Some(crate::world::Lot::piece("shield", None));
        world.join_at(1, c, Some((8, 5)));
        world.attack(1, "n1");
        world.tick();
        assert_eq!(world.residents[0].hp, Species::Bear.max_hp() - 16);
        for _ in 0..16 {
            world.tick();
        }
        assert_eq!(world.players[&1].character.hp, 88);
        for _ in 0..110 {
            world.tick();
        }
        let p = &world.players[&1];
        assert!(p.character.grave.is_none());
        assert!(!world.residents[0].alive());
        assert_eq!(p.character.inventory.count("hide"), 0);
        let id = world.ground.resources.corpses[0].id;
        world.skin(1, id);
        assert!(world.players[&1].plan.job.is_none());
        let c = &mut world.players.get_mut(&1).unwrap().character;
        c.gear.weapon = Some(crate::world::Lot::piece("sword", None));
        c.tenths.insert("Leatherworking".into(), 1000);
        world.skin(1, id);
        for _ in 0..60 {
            world.tick();
        }
        let c = &world.players[&1].character;
        assert_eq!(c.inventory.count("meat"), 4);
        assert!((1..=2).contains(&c.inventory.count("hide")));
    }
}
