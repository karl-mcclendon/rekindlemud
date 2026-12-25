use super::{Plan, Species, Tile, Work, World};
use serde_json::json;

pub(super) const TALK_RANGE: u16 = 4;

fn greeting(name: &str) -> (&'static str, &'static str) {
    match name
        .split_whitespace()
        .last()
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "healer" => (
            "This is the clinic. For a hot meal and a bed, try the inn.",
            "Inn",
        ),
        "banker" => (
            "Welcome to the bank. Click the teller counter inside to access your account.",
            "General store",
        ),
        "baker" => (
            "Fresh bread here. The traders set up at the market.",
            "Market",
        ),
        "farmer" => (
            "Take the wheat to market, or grind it at the bakery and bake your own bread.",
            "Bakery",
        ),
        "sawyer" => (
            "Bring a log inside. We cut boards for shields and handles for the smith.",
            "Joinery",
        ),
        "tanner" => (
            "I sell deer hides, leather, bark, thread and straps. Tan hides at the rack and sew at the bench.",
            "",
        ),
        "weaver" => (
            "Both looms are free to use. Bring wool from the sheep and spin it into yarn.",
            "Weaving hall",
        ),
        "smith" | "blacksmith" => (
            "I work the forge. For other tools, try the store.",
            "General store",
        ),
        "innkeeper" => (
            "Welcome to the inn. The bread comes from our village bakery.",
            "Bakery",
        ),
        "trader" | "merchant" => (
            "I buy wheat and wool and sell axes, picks and sheep shears. For metalwork, try the forge.",
            "Forge",
        ),
        "mayor" => (
            "Welcome to town. Stop by the inn to get your bearings.",
            "Inn",
        ),
        "ranger" => (
            "Watch for bear tracks under the tall firs. The healer is in town.",
            "Clinic",
        ),
        "fisher" | "fisherman" => (
            "I fish the ponds. Look for my catch at the market.",
            "Market",
        ),
        _ => (
            "New here? Try ‘directions’ to find the shops.",
            "Great hall",
        ),
    }
}

fn direction(word: &str) -> Option<(i16, i16)> {
    Some(match word {
        "n" | "north" => (0, -1),
        "ne" | "northeast" => (1, -1),
        "e" | "east" => (1, 0),
        "se" | "southeast" => (1, 1),
        "s" | "south" => (0, 1),
        "sw" | "southwest" => (-1, 1),
        "w" | "west" => (-1, 0),
        "nw" | "northwest" => (-1, -1),
        _ => return None,
    })
}

fn coordinates(text: &str) -> Option<Tile> {
    let mut parts = text
        .split(|c: char| c == ',' || c.is_whitespace())
        .filter(|s| !s.is_empty());
    let tile = Tile::new(parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
    parts.next().is_none().then_some(tile)
}

impl World {
    fn find_resident(&self, conn: u64, target: &str) -> Option<usize> {
        let viewer = &self.players[&conn];
        self.residents
            .iter()
            .enumerate()
            .filter_map(|(i, r)| {
                if !r.alive()
                    || !viewer.sees(&self.grid, r.tile)
                    || !self.grid.same_room(viewer.position(), r.tile)
                {
                    return None;
                }
                let spawn = &self.grid.spawns[r.group];
                let distance = viewer.position().distance(r.tile);
                let name = spawn.display();
                let rank = if r.id.eq_ignore_ascii_case(target) {
                    0
                } else if name.eq_ignore_ascii_case(target) {
                    1
                } else if name
                    .split_whitespace()
                    .any(|s| s.eq_ignore_ascii_case(target))
                    || (target.is_empty()
                        && spawn.kind == Species::Villager
                        && distance <= TALK_RANGE)
                {
                    2
                } else {
                    return None;
                };
                Some((rank, distance, i))
            })
            .min()
            .map(|(_, _, i)| i)
    }

    fn talk(&mut self, conn: u64, target: &str) {
        let Some(i) = self.find_resident(conn, target) else {
            self.line(
                conn,
                "error",
                "Try ‘talk’ near a villager or ‘talk <name>’ within sight.",
            );
            return;
        };
        if self.grid.spawns[self.residents[i].group].kind != Species::Villager {
            self.line(conn, "look", "The animal watches you in silence.");
            return;
        }
        self.approach(conn, i);
    }

    pub(super) fn approach(&mut self, conn: u64, i: usize) {
        let from = self.players[&conn].position();
        let to = self.residents[i].tile;
        if from.distance(to) <= TALK_RANGE {
            self.plan(conn, Plan::default());
            self.speak(conn, i);
        } else if let Some(path) = self.grid.approach(from, to, TALK_RANGE, |t| {
            self.grid.same_room(t, to) && !self.taken(conn, t)
        }) {
            self.plan(
                conn,
                Plan {
                    path,
                    talk: Some(i),
                    ..Plan::default()
                },
            );
        } else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "You cannot get close enough to speak.");
        }
    }

    pub(super) fn speak(&mut self, conn: u64, i: usize) {
        let resident = &mut self.residents[i];
        let spawn = &self.grid.spawns[resident.group];
        let player = self.players.get_mut(&conn).unwrap();
        let from = player.position();
        resident.greet(from, self.now);
        player.facing = Tile::new(resident.tile.x - from.x, resident.tile.z - from.z);
        self.actors_changed = true;
        let (text, service) = greeting(&spawn.name);
        let mut reply = json!({"type":"line", "kind":"say", "speaker":resident.id, "text":text});
        if let Some(shop) = resident.shop {
            reply["offers"] = json!(shop.offers());
        }
        if let Some((label, door)) = self
            .grid
            .services()
            .filter(|(name, _)| {
                *name == service || (service == "Great hall" && *name == "Town hall")
            })
            .min_by_key(|(name, t)| (*name != service, resident.tile.distance(*t)))
        {
            reply["destination"] = json!({"label":label,"x":door.x,"z":door.z});
        }
        self.send(conn, reply);
    }

    fn directions(&mut self, conn: u64) {
        let from = self.players[&conn].position();
        let mut services: Vec<_> = self.grid.services().collect();
        services.sort_by_key(|(_, tile)| from.on(0).distance(*tile));
        if services.is_empty() {
            self.line(conn, "look", "There are no service entrances here.");
            return;
        }
        let list: Vec<_> = services
            .into_iter()
            .map(|(label, t)| format!("{label} ({}, {})", t.x, t.z))
            .collect();
        self.line(
            conn,
            "look",
            format!("Use ‘go x z’ to reach an entrance. {}", list.join(" · ")),
        );
    }

    fn chat(&mut self, conn: u64, kind: &str, text: &str) {
        let player = &self.players[&conn];
        let until = self.speech.entry(player.character.id).or_default();
        if *until > self.now + 40 {
            self.line(conn, "error", "Wait a moment before speaking again.");
            return;
        }
        *until = (*until).max(self.now) + 8;
        let name = &player.display;
        let mut line = json!({"type":"line","kind":kind,"text":text,"speakerName":name});
        let global = kind == "global";
        if !global {
            line["speaker"] = json!(player.id);
        }
        let message = line.to_string();
        let from = player.position();
        for (&id, listener) in &self.players {
            if global || self.grid.audible(from, listener.position()) {
                self.out.push(super::Output::Send(id, message.clone()));
            }
        }
    }

    fn look(&mut self, conn: u64, args: &str) {
        let target = args.strip_prefix("at ").unwrap_or(args).trim_start();
        let viewer = &self.players[&conn];
        if target.is_empty() || target.eq_ignore_ascii_case("around") {
            let mut nearby: Vec<_> = self
                .residents
                .iter()
                .filter_map(|r| {
                    let spawn = &self.grid.spawns[r.group];
                    (spawn.kind == Species::Villager && viewer.sees(&self.grid, r.tile))
                        .then(|| (viewer.position().distance(r.tile), spawn.display()))
                })
                .collect();
            nearby.sort_unstable();
            if nearby.is_empty() {
                self.line(conn, "look", "No villagers nearby.");
            } else {
                let names: Vec<_> = nearby.into_iter().take(4).map(|(_, name)| name).collect();
                self.line(conn, "look", format!("Nearby · {}", names.join(", ")));
            }
        } else if let Some(player) = self.players.values().find(|p| {
            (p.character.name.eq_ignore_ascii_case(target)
                || p.display.eq_ignore_ascii_case(target))
                && viewer.sees(&self.grid, p.position())
        }) {
            let tile = player.position();
            self.line(
                conn,
                "look",
                format!("{} is at ({}, {}).", player.display, tile.x, tile.z),
            );
        } else if let Some(i) = self.find_resident(conn, target) {
            let r = &self.residents[i];
            let spawn = &self.grid.spawns[r.group];
            let hint = if spawn.kind == Species::Villager {
                " Try ‘talk <name>’."
            } else {
                ""
            };
            self.line(
                conn,
                "look",
                format!(
                    "{} is at ({}, {}).{}",
                    spawn.display(),
                    r.tile.x,
                    r.tile.z,
                    hint
                ),
            );
        } else {
            self.line(conn, "error", "You see no one by that name.");
        }
    }

    pub(super) fn command(&mut self, conn: u64, input: &str) {
        let text = input.trim();
        if text.is_empty() {
            return;
        }
        if text.chars().count() > 240 || text.chars().any(char::is_control) {
            self.line(conn, "error", "Use one line of up to 240 characters.");
            return;
        }
        let command = text.strip_prefix('/').unwrap_or(text).trim_start();
        let (verb, args) = if let Some(speech) = command.strip_prefix('\'') {
            ("say", speech.trim_start())
        } else if let Some(action) = command.strip_prefix(',') {
            ("emote", action.trim_start())
        } else {
            command
                .split_once(char::is_whitespace)
                .map_or((command, ""), |(head, tail)| (head, tail.trim_start()))
        };
        let lower = verb.to_ascii_lowercase();
        if args.is_empty()
            && let Some((dx, dz)) = direction(&lower)
        {
            self.step(conn, dx, dz, false);
            return;
        }
        match lower.as_str() {
            "attack" | "hunt" => self.attack(conn, args),
            "craft" => self.craft(conn, &args.to_ascii_lowercase(), None),
            "place" => match coordinates(args) {
                Some(target) => self.place(conn, "campfire", target),
                None => self.line(conn, "error", "Use /place x z to light a campfire."),
            },
            "use" => self.use_item(conn, &args.to_ascii_lowercase()),
            "find" if args.eq_ignore_ascii_case("axe") => self.nearest_axe(conn, Work::Find, false),
            "pickup" | "take" | "get" if args.is_empty() || args.eq_ignore_ascii_case("axe") => {
                self.nearest_axe(conn, Work::Pickup { equip: false }, true);
            }
            "equip" | "unequip" if args.is_empty() || args.eq_ignore_ascii_case("axe") => {
                self.equip(conn, lower == "equip");
            }
            "chop" if args.is_empty() || args.eq_ignore_ascii_case("tree") => {
                self.chop_nearby(conn)
            }
            "l" | "look" | "examine" => self.look(conn, args),
            "talk" => self.talk(conn, args),
            "open" => self.nearby_door(conn, Some(true)),
            "close" => self.nearby_door(conn, Some(false)),
            "door" => self.nearby_door(conn, None),
            "stairs" => self.stairs(conn, None, false),
            "up" | "u" => self.stairs(conn, Some(true), false),
            "down" | "d" => self.stairs(conn, Some(false), false),
            "directions" | "services" => self.directions(conn),
            "where" => {
                let tile = self.players[&conn].position();
                let floor = if tile.floor == 1 {
                    " · upper floor"
                } else {
                    ""
                };
                self.line(
                    conn,
                    "look",
                    format!("{} · ({}, {}){floor}", self.grid.name, tile.x, tile.z),
                );
            }
            "go" => {
                if let Some(tile) = coordinates(args) {
                    self.move_to(conn, tile, true);
                } else if let Some((dx, dz)) = direction(&args.to_ascii_lowercase()) {
                    self.step(conn, dx, dz, false);
                } else {
                    self.line(conn, "error", "Use ‘go x z’ or a compass direction.");
                }
            }
            "stop" => self.plan(conn, Plan::default()),
            "recall" | "rec" => self.recall(conn),
            "who" => {
                let names = self
                    .players
                    .values()
                    .map(|p| p.display.as_str())
                    .collect::<Vec<_>>();
                self.line(
                    conn,
                    "system",
                    format!("Online ({}) · {}", names.len(), names.join(", ")),
                );
            }
            "global" if text.starts_with('/') => {
                if args.is_empty() {
                    self.line(conn, "error", "Use /global <words>.");
                } else {
                    self.chat(conn, "global", args);
                }
            }
            "say" | "emote" | "me" => {
                if args.is_empty() {
                    self.line(conn, "error", "Try ‘say hello’ or ‘emote waves’.");
                } else {
                    self.chat(conn, if lower == "say" { "say" } else { "emote" }, args);
                }
            }
            "stats" | "score" => {
                let stats = &self.players[&conn].character.stats;
                self.line(
                    conn,
                    "system",
                    format!("STR {} · INT {} · DEX {}", stats.str, stats.int, stats.dex),
                );
            }
            "skills" => {
                let list = self.players[&conn]
                    .character
                    .skills()
                    .iter()
                    .map(|(name, value)| format!("{name} {value:.1}"))
                    .collect::<Vec<_>>();
                self.line(conn, "system", list.join(" · "));
            }
            "help" | "commands" | "?" => {
                self.line(
                    conn,
                    "system",
                    "look · where · who · talk <name> · directions · say <words> · emote <action> · /global <words> · score · skills",
                );
                self.line(
                    conn,
                    "system",
                    "n ne e se s sw w nw · go x z · stop · open · close · door · stairs · up · down · recall",
                );
                self.line(conn, "system", "find axe · pickup · equip · chop · unequip · craft spear · use spear · place x z · hunt deer");
            }
            _ if text.starts_with('/') => self.line(conn, "error", "Unknown command. Try ‘help’."),
            _ => self.chat(conn, "say", text),
        }
    }
}
