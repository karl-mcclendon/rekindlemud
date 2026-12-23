use super::{Character, World, commands::TALK_RANGE, crafting::name};
use serde::Deserialize;
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Price {
    buy: Option<u32>,
    sell: Option<u32>,
}

static MARKET: LazyLock<BTreeMap<String, Price>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../data/market.json")).expect("invalid market prices")
});

impl Character {
    fn exchange(&mut self, item: &str, buy: bool, count: u32) -> Result<u32, &'static str> {
        let price = MARKET
            .get(item)
            .and_then(|p| if buy { p.buy } else { p.sell })
            .ok_or("The trader does not accept that offer.")?;
        let total = price
            .checked_mul(count)
            .filter(|&cost| cost > 0)
            .ok_or("Choose a valid quantity.")?;
        if buy {
            let balance = self
                .coins
                .checked_sub(total)
                .ok_or("You need more coins.")?;
            self.inventory
                .count(item)
                .checked_add(count)
                .ok_or("That stack is full.")?;
            self.inventory.add(item, count);
            self.coins = balance;
        } else {
            let balance = self.coins.checked_add(total).ok_or("Your purse is full.")?;
            if !self.inventory.remove(item, count) {
                return Err("You don't have enough in your backpack.");
            }
            self.coins = balance;
        }
        Ok(total)
    }
}

impl World {
    pub(super) fn trade(&mut self, conn: u64, id: &str, item: &str, buy: bool, count: u32) {
        let from = self.players[&conn].position();
        let Some(trader) = self
            .residents
            .iter_mut()
            .find(|r| r.trader && r.id == id && from.distance(r.tile) <= TALK_RANGE)
        else {
            return self.line(conn, "error", "Move closer to a trader.");
        };
        let p = self.players.get_mut(&conn).unwrap();
        match p.character.exchange(item, buy, count) {
            Ok(total) => {
                trader.pause(self.now);
                p.save = true;
                p.needs_state = true;
                let action = if buy { "Bought" } else { "Sold" };
                let currency = if total == 1 { "coin" } else { "coins" };
                self.line(
                    conn,
                    "system",
                    format!("{action} {} × {count} for {total} {currency}.", name(item)),
                );
            }
            Err(message) => self.line(conn, "error", message),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{Input, Look, Output};
    use serde_json::{Value, json};

    #[test]
    fn purchases_cannot_be_flipped_or_refined_for_profit() {
        let catalog: Value =
            serde_json::from_str(include_str!("../../data/crafting.json")).unwrap();
        let items = catalog["items"].as_object().unwrap();
        assert_eq!(MARKET.len(), items.len());
        assert!(MARKET["axes"].sell.is_none());
        assert!(MARKET["knife"].sell.is_none());
        for (id, price) in MARKET.iter() {
            assert!(items.contains_key(id), "{id}");
            assert!(price.buy.is_some() || price.sell.is_some(), "{id}");
            assert!(price.sell != Some(0), "{id}");
            if let Some(cost) = price.buy {
                assert!(matches!(
                    id.as_str(),
                    "axes" | "knife" | "shears" | "pickaxe" | "cooked" | "bread" | "bandage"
                ));
                assert!(cost > price.sell.unwrap_or(0), "{id}");
            }
        }
        for recipe in catalog["recipes"].as_array().unwrap() {
            let output = recipe["output"].as_str().unwrap();
            let mut value = 0;
            for (item, quantity) in recipe["inputs"].as_object().unwrap() {
                let price = &MARKET[item];
                assert!(price.buy.is_none(), "purchased {item} bypasses gathering");
                value += u64::from(price.sell.unwrap()) * quantity.as_u64().unwrap();
            }
            if let Some(sell) = MARKET[output].sell {
                assert!(
                    u64::from(sell) * recipe["count"].as_u64().unwrap() > value,
                    "crafting {output} should increase the sale value"
                );
            }
        }
    }

    #[test]
    fn invalid_trades_never_partially_change_balances() {
        let mut c = Character::new(1, "Rowan".into(), Look::default());
        c.inventory.logs = 3;
        c.inventory.axes = u32::MAX;
        for (coins, item, buy, count) in [
            (0, "logs", false, 0),
            (0, "logs", false, 4),
            (0, "logs", false, u32::MAX),
            (0, "axes", false, 1),
            (0, "bread", true, 1),
            (100, "sword", true, 1),
            (20, "axes", true, 1),
            (100, "unknown", true, 1),
            (u32::MAX, "logs", false, 1),
        ] {
            c.coins = coins;
            let before = c.inventory.clone();
            assert!(c.exchange(item, buy, count).is_err());
            assert_eq!(c.inventory, before);
            assert_eq!(c.coins, coins);
        }
    }

    #[test]
    fn a_trader_waits_for_a_minute_after_speaking_and_after_each_sale() {
        let mut world = World::parse(json!({
            "version":1, "name":"Market", "spawn":{"x":1,"z":1},
            "terrain":vec!["gggggggggggg";12], "objects":[],
            "spawns":[{"kind":"villager", "name":"Cal the Merchant", "count":1,
                "area":{"x":5,"z":1,"w":1,"h":1},"range":{"x":5,"z":1,"w":1,"h":2}}]
        }))
        .unwrap();
        let mut c = Character::new(1, "Rowan".into(), Look::default());
        c.inventory.logs = 1;
        world.join(1, c);
        let stall = world.residents[0].tile;
        world.command(1, "talk n1");
        let minute = 60_000 / crate::world::TICK_MS;
        world.now += minute - 2;
        world.tick();
        assert_eq!(world.residents[0].tile, stall);
        world.trade(1, "n1", "logs", false, 1);
        world.now += minute - 2;
        world.tick();
        assert_eq!(world.residents[0].tile, stall);
        world.tick();
        assert_ne!(world.residents[0].tile, stall);
    }

    #[test]
    fn trading_requires_a_nearby_merchant_and_updates_only_the_customer() {
        let spawn = |kind: &str, name: &str, x: i16| {
            let area = json!({"x":x,"z":1,"w":1,"h":1});
            json!({"kind":kind,"name":name,"area":area,"range":area,"count":1})
        };
        let mut world = World::parse(json!({
            "version":1, "name":"Fair", "spawn":{"x":1,"z":1},
            "terrain":vec!["gggggggggggg";12], "objects":[],
            "spawns":[spawn("villager","Ivor the Trader",5), spawn("villager","Otis the Smith",3),
                      spawn("villager","Cal the Merchant",8), spawn("deer","Trader",4)]
        }))
        .unwrap();
        let mut c = Character::new(1, "Rowan".into(), Look::default());
        c.inventory.logs = 4;
        world.join(1, c);
        world.join(2, Character::new(2, "Oren".into(), Look::default()));
        world.tick();
        for id in ["n2", "n3", "n4", "p2", "n9"] {
            world.trade(1, id, "logs", false, 1);
        }
        assert_eq!(world.players[&1].character.inventory.logs, 4);
        assert!(!world.players[&1].save);
        world.input(
            1,
            Input::Trade {
                id: "n1".into(),
                item: "logs".into(),
                buy: false,
                count: 4,
            },
        );
        world.trade(1, "n1", "bread", true, 1);
        let updates = world.tick();
        assert!(
            updates
                .iter()
                .any(|output| matches!(output, Output::Save(c) if c.id == 1
            && c.coins == 2 && c.inventory.logs == 0 && c.inventory.count("bread") == 1))
        );
        assert!(
            !updates
                .iter()
                .any(|output| matches!(output, Output::Send(2, _)))
        );
        assert!(updates.iter().any(|output| matches!(output,
            Output::Send(1, msg) if serde_json::from_str::<Value>(msg).unwrap()["coins"] == 2)));
    }
}
