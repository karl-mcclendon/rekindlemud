use super::{
    Character, Material, World,
    commands::TALK_RANGE,
    crafting::name,
    items::{Species, base},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Price {
    buy: Option<u32>,
    tanner: Option<u32>,
    #[serde(default)]
    tanner_deer: Vec<DeerStock>,
    sell: Option<u32>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct DeerStock {
    original: u32,
    skinning: u16,
    quality: u16,
    price: u32,
}

static MARKET: LazyLock<BTreeMap<String, Price>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../data/market.json")).expect("invalid market prices")
});

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Shop {
    General,
    Tanner,
}

#[derive(Serialize)]
pub(super) struct Offer {
    price: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    material: Option<Material>,
}

impl Shop {
    fn stock(self) -> BTreeMap<String, Offer> {
        let mut offers = BTreeMap::new();
        for (item, rate) in MARKET.iter() {
            let price = match self {
                Shop::General => rate.buy,
                Shop::Tanner => rate.tanner,
            };
            if let Some(price) = price {
                offers.insert(
                    item.clone(),
                    Offer {
                        price,
                        material: None,
                    },
                );
            }
            if self == Shop::Tanner {
                for spec in &rate.tanner_deer {
                    let hide = Material::skin(Species::Deer, spec.original, spec.skinning);
                    let mut material = match item.as_str() {
                        "hide" => hide,
                        "leather" => hide.tan(500, false),
                        "hardened_leather" => hide.tan(500, true),
                        _ => panic!("Invalid deer stock: {item}"),
                    };
                    material.quality_thirds = 3 * spec.quality;
                    let key = material.key(item);
                    let offer = Offer {
                        price: spec.price,
                        material: Some(material),
                    };
                    assert!(
                        offers.insert(key, offer).is_none(),
                        "Duplicate grade for {item}"
                    );
                }
            }
        }
        offers
    }

    pub(super) fn offers(self) -> &'static BTreeMap<String, Offer> {
        static GENERAL: LazyLock<BTreeMap<String, Offer>> = LazyLock::new(|| Shop::General.stock());
        static TANNER: LazyLock<BTreeMap<String, Offer>> = LazyLock::new(|| Shop::Tanner.stock());
        match self {
            Shop::General => &GENERAL,
            Shop::Tanner => &TANNER,
        }
    }
}

impl Character {
    fn exchange(
        &mut self,
        shop: Shop,
        item: &str,
        buy: bool,
        count: u32,
    ) -> Result<(u32, Option<Material>), &'static str> {
        let rejected = "The trader does not accept that offer.";
        let (price, mut material) = if buy {
            let offer = shop.offers().get(item).ok_or(rejected)?;
            (offer.price, offer.material)
        } else {
            (
                MARKET
                    .get(base(item))
                    .and_then(|p| p.sell)
                    .ok_or(rejected)?,
                None,
            )
        };
        let total = price
            .checked_mul(count)
            .filter(|&cost| cost > 0)
            .ok_or("Choose a valid quantity.")?;
        if buy {
            let item = base(item);
            let balance = self
                .coins
                .checked_sub(total)
                .ok_or("You need more coins.")?;
            self.inventory
                .count(item)
                .checked_add(count)
                .ok_or("That stack is full.")?;
            if super::items::slot(item).is_some() && count > 100 {
                return Err("Buy at most 100 pieces at a time.");
            }
            self.inventory.produce(item, count, material);
            self.coins = balance;
        } else {
            let balance = self.coins.checked_add(total).ok_or("Your purse is full.")?;
            material = self
                .inventory
                .take(item, count)
                .ok_or("You don't have enough in your backpack.")?
                .material;
            self.coins = balance;
        }
        Ok((total, material))
    }
}

impl World {
    pub(super) fn trade(&mut self, conn: u64, id: &str, item: &str, buy: bool, count: u32) {
        let from = self.players[&conn].position();
        let Some(trader) = self.residents.iter_mut().find(|r| {
            r.shop.is_some()
                && r.id == id
                && from.distance(r.tile) <= TALK_RANGE
                && self.grid.same_room(from, r.tile)
        }) else {
            return self.line(conn, "error", "Move closer to a trader.");
        };
        let p = self.players.get_mut(&conn).unwrap();
        match p.character.exchange(trader.shop.unwrap(), item, buy, count) {
            Ok((total, material)) => {
                trader.pause(self.now);
                p.save = true;
                p.needs_state = true;
                let action = if buy { "Bought" } else { "Sold" };
                let currency = if total == 1 { "coin" } else { "coins" };
                let label = material
                    .filter(|_| super::items::graded(base(item)))
                    .map(|m| m.label(item));
                let receipt = match label {
                    Some(label) if count == 1 => format!("{action} {label} · {total} {currency}."),
                    _ => format!(
                        "{action} {} × {count} for {total} {currency}.",
                        label.as_deref().unwrap_or_else(|| name(item))
                    ),
                };
                self.line(conn, "system", receipt);
            }
            Err(message) => self.line(conn, "error", message),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::world::{Input, Inventory, Look, Output, Tile};
    use serde_json::{Value, json};

    #[test]
    fn the_tanner_sells_graded_supplies_only_inside_the_workshop() {
        let stall = json!({"x":5,"z":9,"w":1,"h":1});
        let mut world = World::parse(json!({
            "version":1, "name":"Tannery", "spawn":{"x":2,"z":9},
            "terrain":vec!["g".repeat(17);17], "objects":[{"kind":"tanyard","x":8,"z":8}],
            "spawns":[{"kind":"villager","name":"Inga the Tanner","count":1,
                       "area":stall,"range":stall}]
        }))
        .unwrap();
        let mut c = Character::new(1, "Rowan".into(), Look::default());
        c.coins = 150;
        world.join(1, c);
        world.tick();
        world.command(1, "talk Inga");
        world.trade(1, "n1", "hide#deer-Common-0", true, 1);
        assert_eq!(world.players[&1].character.coins, 150);
        assert!(
            !world
                .tick()
                .iter()
                .any(|out| matches!(out, Output::Send(1, msg) if msg.contains("offers")))
        );

        world.relocate(1, Tile::new(8, 9));
        world.command(1, "talk Inga");
        let offers = world
            .tick()
            .into_iter()
            .find_map(|out| {
                let Output::Send(1, msg) = out else {
                    return None;
                };
                let line: Value = serde_json::from_str(&msg).unwrap();
                line.get("offers").cloned()
            })
            .unwrap();
        let stock = [
            ("hide#deer-Common-0", 15),
            ("leather#deer-Poor-0", 15),
            ("leather#deer-Common-0", 18),
            ("leather#deer-Good-0", 21),
            ("hardened_leather#deer-Fine-1", 22),
            ("thread", 6),
            ("straps", 10),
            ("bark", 3),
        ];
        assert_eq!(offers.as_object().unwrap().len(), stock.len());
        for key in [
            "bread",
            "leather",
            "leather#deer-Transcendent-0",
            "leather#bear-Fine-0",
            "leather#deer-Poor-1",
        ] {
            world.trade(1, "n1", key, true, 1);
        }
        assert_eq!(world.players[&1].character.coins, 150);
        for (key, price) in stock {
            assert!(!Shop::General.offers().contains_key(key));
            assert_eq!(offers[key]["price"], price);
            world.trade(1, "n1", key, true, 1);
        }
        let player = &world.players[&1].character;
        assert_eq!(player.coins, 40);
        let mut restored = Inventory::default();
        for item in [
            "hide",
            "leather",
            "hardened_leather",
            "thread",
            "straps",
            "bark",
        ] {
            let count = if item == "leather" { 3 } else { 1 };
            assert_eq!(player.inventory.count(item), count);
            assert!(restored.restore_saved(
                item,
                count,
                player.inventory.saved_lots(item).into_owned()
            ));
        }
        for (key, _) in stock {
            if let Some(material) = offers[key].get("material") {
                let lot = restored.lots[base(key)]
                    .iter()
                    .find(|lot| lot.key == key)
                    .unwrap();
                assert_eq!(lot.count, 1);
                assert_eq!(json!(lot.material), *material);
            }
        }
    }

    #[test]
    fn selling_one_piece_preserves_the_other_and_rejects_repeated_sales() {
        let mut c = Character::new(1, "Ash".into(), Look::default());
        c.inventory.add("sword", 2);
        let first = c.inventory.lots["sword"][0].clone();
        let sold = c.inventory.lots["sword"][1].key.clone();
        assert!(c.exchange(Shop::General, "sword", false, 1).is_err());
        assert_eq!(c.exchange(Shop::General, &sold, false, 1), Ok((28, None)));
        assert!(c.exchange(Shop::General, &sold, false, 1).is_err());
        assert_eq!(c.inventory.lots["sword"], [first]);
        assert_eq!(c.coins, 28);
    }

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
            for cost in price
                .tanner
                .into_iter()
                .chain(price.tanner_deer.iter().map(|stock| stock.price))
            {
                assert!(cost > price.sell.unwrap_or(0), "{id}");
            }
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
            assert!(c.exchange(Shop::General, item, buy, count).is_err());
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
