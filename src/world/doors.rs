use super::{Door, Plan, Tile, World};

impl World {
    pub(super) fn nearby_door(&mut self, conn: u64, open: Option<bool>) {
        let from = self.players[&conn].position();
        let Some(door) = self
            .grid
            .doors
            .iter()
            .filter(|d| from.distance(d.threshold) <= 1)
            .min_by_key(|d| from.distance(d.threshold))
            .copied()
        else {
            self.plan(conn, Plan::default());
            self.line(conn, "error", "There is no door within reach.");
            return;
        };
        let desired = open.unwrap_or_else(|| !self.grid.open(door.threshold));
        self.request_door(conn, door.center, desired, false);
    }

    pub(super) fn request_door(&mut self, conn: u64, center: Tile, open: bool, running: bool) {
        self.plan(conn, Plan::default());
        let Some(&door) = self.grid.doors.iter().find(|d| d.center == center) else {
            self.line(conn, "error", "There is no door there.");
            return;
        };
        if self.grid.open(door.threshold) == open {
            let state = if open { "open" } else { "closed" };
            self.line(conn, "system", format!("The door is already {state}."));
            return;
        }
        let from = self.players[&conn].position();
        let inside = door.contains(from);
        if !self.grid.outdoors(door.outside) {
            self.line(
                conn,
                "error",
                if inside {
                    "The entrance is blocked. Use recall to leave."
                } else {
                    "The entrance is blocked."
                },
            );
            return;
        }
        if from.distance(door.threshold) <= 1 {
            self.use_door(conn, door, open);
            return;
        }
        let step = if inside { door.inside } else { door.outside };
        let route = if self.taken(conn, step) {
            self.grid.approach(from, step, 1, |tile| {
                tile.distance(door.threshold) == 1
                    && door.contains(tile) == inside
                    && !self.taken(conn, tile)
            })
        } else {
            self.grid.route(from, step)
        };
        let Some(path) = route else {
            self.line(conn, "error", "You cannot reach that door.");
            return;
        };
        self.plan(
            conn,
            Plan {
                path,
                running,
                door: Some((door, open)),
                ..Plan::default()
            },
        );
    }

    pub(super) fn use_door(&mut self, conn: u64, door: Door, open: bool) {
        if self.players[&conn].position().distance(door.threshold) > 1 {
            self.line(conn, "error", "You cannot reach that door.");
            return;
        }
        if !open
            && self
                .players
                .values()
                .any(|p| p.position() == door.threshold)
        {
            self.line(conn, "error", "Someone is in the doorway.");
            return;
        }
        self.grid.set_door(door, open);
        if !open {
            self.check_bank_access();
        }
        self.ground.changed_doors.push(door.center);
        for player in self.players.values_mut() {
            if player
                .plan
                .door
                .is_some_and(|(other, _)| other.center == door.center)
            {
                player.plan = Plan::default();
                player.needs_state = true;
            }
        }
        let action = if open { "open" } else { "close" };
        self.line(conn, "system", format!("You {action} the door."));
    }
}
