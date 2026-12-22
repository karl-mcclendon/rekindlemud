use super::*;
use behavior::Bot;
use futures_util::{SinkExt, StreamExt};
use std::net::SocketAddr;
use tokio::net::TcpStream;
use tokio_tungstenite::{
    WebSocketStream, client_async,
    tungstenite::{Message as Wire, client::IntoClientRequest},
};

pub enum Connection {
    Local(Client),
    Network(Box<WebSocketStream<TcpStream>>),
}

impl Connection {
    async fn network(addr: SocketAddr, id: i64, token: &str, map: &str) -> Result<Self> {
        let mut req = format!("ws://{addr}/ws?character={id}&world={map}").into_client_request()?;
        req.headers_mut()
            .insert("Origin", format!("http://{addr}").parse()?);
        req.headers_mut()
            .insert("Cookie", format!("{}{token}", auth::SESSION).parse()?);
        let stream = TcpStream::connect(addr).await?;
        stream.set_nodelay(true)?;
        Ok(Self::Network(Box::new(client_async(req, stream).await?.0)))
    }

    async fn receive(&mut self) -> Result<Option<Bytes>> {
        match self {
            Self::Local(client) => match client.output.recv().await {
                Some(Message::Text(t)) => Ok(Some(t.into())),
                _ => anyhow::bail!("Local client disconnected"),
            },
            Self::Network(ws) => match ws.next().await.context("Lost WebSocket")?? {
                Wire::Ping(_) => {
                    ws.flush().await?;
                    Ok(None)
                }
                Wire::Text(t) => Ok(Some(t.into())),
                _ => anyhow::bail!("Unexpected WebSocket frame or disconnect"),
            },
        }
    }

    async fn send(&mut self, input: Input) -> Result<()> {
        match self {
            Self::Local(c) => c.input.try_send(input)?,
            Self::Network(ws) => {
                ws.send(Wire::Text(serde_json::to_string(&input)?.into()))
                    .await?
            }
        }
        Ok(())
    }

    async fn initial(&mut self, bot: &mut Bot) -> Result<()> {
        loop {
            if let Some(t) = self.receive().await?
                && bot.observe(&t, 0)?
            {
                return Ok(());
            }
        }
    }
}

pub struct Ready {
    pub input: Option<mpsc::Sender<Input>>,
    pub tile: Tile,
}

pub async fn play(
    player: setup::Player,
    addr: SocketAddr,
    game: Game,
    terrain: Arc<Terrain>,
    ready: oneshot::Sender<Ready>,
) -> Result<(Bot, Connection)> {
    let p = PROBE.get().unwrap();
    let mut clock = p.clock.subscribe();
    let s = &p.settings;
    let c = player.character;
    let id = c.id;
    let mut bot = Bot::new(id, player.role, s.seed);
    let mut conn = match s.mode {
        Mode::InProcess => {
            Connection::Local(game.join(player.account, c, i64::MAX, Some(game.map_hash()))?)
        }
        Mode::Websocket => Connection::network(addr, id, &player.token, game.map_hash()).await?,
    };
    conn.initial(&mut bot).await?;
    let start_tile = bot.tile;
    let mut input = None;
    if matches!(s.scenario, Scenario::Equip | Scenario::Reconnect) {
        ensure!(
            !bot.axe && bot.inventory.axes == 1,
            "Invalid starting equipment"
        );
        if let Connection::Local(c) = &conn {
            input = Some(c.input.clone());
        }
    }
    ready
        .send(Ready {
            input,
            tile: start_tile,
        })
        .map_err(|_| anyhow!("Setup stopped"))?;
    let mut sent = false;
    let mut moved = false;
    let mut next = 0;
    loop {
        tokio::select! {
            received = conn.receive() => {
                if let Some(t) = received? {
                    ensure!(!bot.observe(&t, *clock.borrow())?, "Unexpected second login");
                }
                continue;
            }
            changed = clock.changed() => changed?,
        }
        let now = *clock.borrow_and_update();
        let Some(&first) = p.first.get() else {
            continue;
        };
        if now < first {
            continue;
        }
        let elapsed = now - first;
        if elapsed >= s.ticks() {
            if elapsed >= s.ticks() + 5 {
                return Ok((bot, conn));
            }
            continue;
        }
        if elapsed < next {
            continue;
        }
        match s.scenario {
            Scenario::Mixed | Scenario::Crowd => {
                let b = &s.behavior;
                if bot.progress.actions == 0 && elapsed < (id as u64 % b.think_ticks) {
                    continue;
                }
                next = elapsed + b.think_ticks;
                if let Some(input) = bot.decide(&terrain, b, now) {
                    conn.send(input).await?;
                    bot.progress.actions += 1;
                }
            }
            Scenario::Equip | Scenario::Reconnect if s.mode == Mode::Websocket && !sent => {
                conn.send(equip(true)).await?;
                sent = true;
            }
            Scenario::Reconnect if bot.equipped.is_some() && bot.rejoined_ms.is_none() => {
                if bot.tile == start_tile {
                    if !moved {
                        conn.send(Input::Step {
                            dx: 1,
                            dz: 0,
                            run: true,
                        })
                        .await?;
                        moved = true;
                    }
                    continue;
                }
                ensure!(
                    bot.tile == start_tile.offset(1, 0),
                    "Unexpected reconnect starting step for {id}"
                );
                if elapsed < 6 + (id as u64 - 1) / 12 * 4 {
                    continue;
                }
                let tile = bot.tile;
                let coins = bot.coins;
                let start = Instant::now();
                drop(conn);
                clock.wait_for(|&t| t >= now + 2).await?;
                conn = Connection::network(addr, id, &player.token, game.map_hash()).await?;
                conn.initial(&mut bot).await?;
                ensure!(
                    bot.tile == tile && bot.coins == coins && bot.axe && bot.inventory.axes == 0,
                    "Stale state on reconnect for {id}: expected {tile:?}, {coins} coins and equipped axe, got {:?}, {} coins, axe={}, pack={}",
                    bot.tile,
                    bot.coins,
                    bot.axe,
                    bot.inventory.axes
                );
                bot.rejoined_ms = Some(ms(start.elapsed()));
                conn.send(equip(false)).await?;
            }
            _ => (),
        }
    }
}
