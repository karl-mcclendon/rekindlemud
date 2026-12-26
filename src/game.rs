#[cfg(test)]
pub(crate) mod bots;

use crate::{
    metrics::Metrics,
    now,
    store::Store,
    worker,
    world::{Character, Input, Output, TICK_MS, World},
};
use anyhow::{Result, anyhow};
use axum::{
    body::Bytes,
    extract::ws::{CloseFrame, Message, Utf8Bytes, WebSocket},
};
use flate2::{Compression, write::GzEncoder};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    io::Write,
    sync::{Arc, mpsc as channel},
    thread,
    time::{Duration, Instant},
};
use tokio::{
    sync::{mpsc, oneshot, watch},
    time::{interval, timeout},
};

const TICK: Duration = Duration::from_millis(TICK_MS);
const POSITION_SECONDS: u64 = 30;
const SYNC_SECONDS: u64 = 5 * 60;
pub const LOGGED_OUT: u16 = 4001;
pub const REPLACED: u16 = 4009;

fn close(code: u16, reason: &'static str) -> Message {
    Message::Close(Some(CloseFrame {
        code,
        reason: reason.into(),
    }))
}

#[derive(Clone)]
pub struct Game {
    control: channel::SyncSender<Event>,
    writers: watch::Sender<()>,
    metrics: Arc<Metrics>,
    map: Arc<MapAsset>,
    pub logins: Arc<tokio::sync::RwLock<()>>,
}

struct MapAsset {
    hash: String,
    frame: Utf8Bytes,
    gzip: Bytes,
}

impl MapAsset {
    fn new(frame: String) -> Result<Self> {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(frame.as_bytes())?;
        Ok(Self {
            hash: format!("{:x}", Sha256::digest(frame.as_bytes())),
            frame: frame.into(),
            gzip: encoder.finish()?.into(),
        })
    }
}

enum Event {
    Join(Box<Character>, Peer),
    Disconnect(i64, u16),
    Retire(i64, oneshot::Sender<()>),
    Leave(i64, i64, oneshot::Sender<()>),
    CanDelete(i64, channel::Sender<bool>),
    Stored(u64),
    Shutdown,
}

struct Peer {
    account: i64,
    character: i64,
    expires: i64,
    input: mpsc::Receiver<Input>,
    output: mpsc::Sender<Message>,
}

pub struct Client {
    _writer: watch::Receiver<()>,
    metrics: Arc<Metrics>,
    input: mpsc::Sender<Input>,
    output: mpsc::Receiver<Message>,
}

impl Game {
    pub fn start(
        store: Store,
        world: World,
        metrics: Arc<Metrics>,
    ) -> Result<(Self, oneshot::Receiver<Result<()>>)> {
        let (control, inbox) = channel::sync_channel(128);
        let world_metrics = metrics.clone();
        let events = control.clone();
        let map = Arc::new(MapAsset::new(world.frame())?);
        let done = worker("world", move || {
            tick_loop(world, store, inbox, events, world_metrics)
        })?;
        Ok((
            Self {
                control,
                writers: watch::channel(()).0,
                metrics,
                map,
                logins: Default::default(),
            },
            done,
        ))
    }

    pub fn online(&self) -> usize {
        self.metrics.online()
    }

    pub fn map_hash(&self) -> &str {
        &self.map.hash
    }

    pub fn map_body(&self, gzip: bool, head: bool) -> Bytes {
        let bytes = if gzip {
            self.map.gzip.clone()
        } else {
            Bytes::from(self.map.frame.clone())
        };
        if !head {
            self.metrics.map_response(bytes.len());
        }
        bytes
    }

    pub fn join(
        &self,
        account: i64,
        character: Character,
        expires: i64,
        cached: Option<&str>,
    ) -> Result<Client> {
        let (send, input) = mpsc::channel(32);
        let (output, receive) = mpsc::channel(64);
        output.try_send(if cached == Some(self.map.hash.as_str()) {
            Message::text(r#"{"type":"world","cached":true}"#)
        } else {
            Message::Text(self.map.frame.clone())
        })?;
        let peer = Peer {
            account,
            character: character.id,
            expires,
            input,
            output,
        };
        self.control
            .try_send(Event::Join(Box::new(character), peer))
            .map_err(|_| anyhow!("World is unavailable"))?;
        Ok(Client {
            _writer: self.writers.subscribe(),
            metrics: self.metrics.clone(),
            input: send,
            output: receive,
        })
    }

    pub fn disconnect(&self, account: i64, reason: u16) -> Result<()> {
        self.control
            .send(Event::Disconnect(account, reason))
            .map_err(|_| anyhow!("World is unavailable"))
    }

    pub async fn retire(&self, account: i64) -> Result<()> {
        let (tx, rx) = oneshot::channel();
        let control = self.control.clone();
        tokio::task::spawn_blocking(move || {
            control
                .send(Event::Retire(account, tx))
                .map_err(|_| anyhow!("World is unavailable"))
        })
        .await??;
        rx.await?;
        Ok(())
    }

    pub fn leave(&self, account: i64, character: i64) -> Result<oneshot::Receiver<()>> {
        let (tx, rx) = oneshot::channel();
        self.control
            .try_send(Event::Leave(account, character, tx))
            .map_err(|_| anyhow!("World is unavailable"))?;
        Ok(rx)
    }

    pub fn can_delete(&self, character: i64) -> Result<bool> {
        let (tx, rx) = channel::channel();
        self.control
            .try_send(Event::CanDelete(character, tx))
            .map_err(|_| anyhow!("World is unavailable"))?;
        Ok(rx.recv_timeout(Duration::from_secs(1))?)
    }

    pub fn stop(&self) {
        let _ = self.control.send(Event::Shutdown);
    }

    pub async fn flush_clients(&self) {
        if timeout(Duration::from_secs(5), self.writers.closed())
            .await
            .is_err()
        {
            eprintln!("Timed out sending shutdown notices");
        }
    }
}

struct Lobby {
    world: World,
    peers: HashMap<u64, Peer>,
    offline: HashMap<i64, (u64, Character)>,
    banks: HashMap<i64, (u64, Arc<crate::world::Bank>)>,
    changes: HashMap<i64, Character>,
    generation: u64,
    checkpoint_seconds: u64,
}

impl Lobby {
    fn disconnect(&mut self, account: i64, reason: u16) {
        if let Some((&id, _)) = self.peers.iter().find(|(_, p)| p.account == account) {
            self.leave(id, reason);
        }
    }

    fn leave(&mut self, id: u64, code: u16) {
        let Some(peer) = self.peers.remove(&id) else {
            return;
        };
        let reason = match code {
            REPLACED => "Opened elsewhere",
            LOGGED_OUT => "Session ended",
            1001 => "Server shutting down",
            _ => "Disconnected",
        };
        let _ = peer.output.try_send(close(code, reason));
        if let Some(character) = self.world.leave(id) {
            self.banks
                .insert(peer.account, (self.generation, character.bank.clone()));
            self.changes.insert(character.id, character.clone());
            self.offline
                .insert(character.id, (self.generation, character));
        }
    }

    fn join(&mut self, id: u64, character: Character, peer: Peer) {
        if peer.output.is_closed() {
            return;
        }
        self.disconnect(peer.account, REPLACED);
        let bank = self
            .banks
            .remove(&peer.account)
            .map_or_else(|| character.bank.clone(), |(_, bank)| bank);
        let qa_gains = character.qa_gains;
        let mut latest = self
            .offline
            .remove(&character.id)
            .map(|(_, c)| c)
            .unwrap_or(character);
        latest.qa_gains = qa_gains;
        latest.bank = bank;
        self.world.join(id, latest);
        self.peers.insert(id, peer);
    }

    fn tick(&mut self) -> u64 {
        let mut actions = 0;
        let mut closed = Vec::new();
        let now = now();
        for (&id, peer) in &self.peers {
            if peer.expires <= now {
                closed.push((id, LOGGED_OUT));
            } else if peer.input.is_closed() || peer.output.is_closed() {
                closed.push((id, 1000));
            }
        }
        for (id, reason) in closed.drain(..) {
            self.leave(id, reason);
        }
        for (&id, peer) in &mut self.peers {
            for _ in 0..4 {
                match peer.input.try_recv() {
                    Ok(input) => {
                        self.world.input(id, input);
                        actions += 1;
                    }
                    Err(mpsc::error::TryRecvError::Empty) => break,
                    Err(mpsc::error::TryRecvError::Disconnected) => {
                        closed.push((id, 1000));
                        break;
                    }
                }
            }
        }
        for (id, reason) in closed {
            self.leave(id, reason);
        }

        for frame in self.world.tick() {
            match frame {
                Output::Send(id, text) => {
                    #[cfg(test)]
                    bots::sent(text.len());
                    if let Some(peer) = self.peers.get(&id)
                        && peer.output.try_send(Message::text(text)).is_err()
                    {
                        self.leave(id, 1013);
                    }
                }
                Output::Save(character) => {
                    self.changes.insert(character.id, character);
                }
            }
        }
        actions
    }

    fn checkpoint(
        &mut self,
        store: &Store,
        events: &channel::SyncSender<Event>,
        elapsed: Duration,
    ) -> Result<()> {
        let now = elapsed.as_secs();
        let previous = std::mem::replace(&mut self.checkpoint_seconds, now);
        let mut positions = Vec::new();
        if now / POSITION_SECONDS > previous / POSITION_SECONDS {
            for (id, tile) in self.world.take_position_changes() {
                if let Some(character) = self.changes.get_mut(&id) {
                    character.tile = tile;
                } else {
                    positions.push((id, tile));
                }
            }
        }
        if !self.changes.is_empty() || !positions.is_empty() {
            let generation = self.generation;
            self.generation += 1;
            let events = events.clone();
            let notify = !self.offline.is_empty();
            store.save(
                self.changes
                    .drain()
                    .map(|(_, character)| character)
                    .collect(),
                positions,
                std::mem::take(&mut self.world.edits),
                move || {
                    if notify {
                        let _ = events.send(Event::Stored(generation));
                    }
                },
            )?;
        }
        if now / SYNC_SECONDS > previous / SYNC_SECONDS {
            store.sync()?;
        }
        Ok(())
    }
}

fn tick_loop(
    world: World,
    store: Store,
    inbox: channel::Receiver<Event>,
    events: channel::SyncSender<Event>,
    metrics: Arc<Metrics>,
) -> Result<()> {
    let mut lobby = Lobby {
        world,
        peers: HashMap::new(),
        changes: HashMap::new(),
        offline: HashMap::new(),
        banks: HashMap::new(),
        generation: 0,
        checkpoint_seconds: 0,
    };
    let tick = TICK;
    #[cfg(debug_assertions)]
    let tick = if std::env::var_os("REKINDLEMUD_FAST_SANDBOX").is_some() {
        tick / 10
    } else {
        tick
    };
    let origin = Instant::now();
    let mut deadline = origin;
    let mut next_id = 0;
    'play: loop {
        #[cfg(test)]
        bots::prepare();
        let start = Instant::now();
        for _ in 0..128 {
            match inbox.try_recv() {
                Ok(Event::Join(avatar, peer)) => {
                    next_id += 1;
                    lobby.join(next_id, *avatar, peer);
                }
                Ok(Event::Disconnect(account, reason)) => lobby.disconnect(account, reason),
                Ok(Event::Retire(account, reply)) => {
                    lobby.disconnect(account, LOGGED_OUT);
                    lobby.checkpoint(&store, &events, origin.elapsed())?;
                    let _ = reply.send(());
                }
                Ok(Event::Leave(account, character, reply)) => {
                    if let Some((&id, _)) = lobby
                        .peers
                        .iter()
                        .find(|(_, peer)| peer.account == account && peer.character == character)
                    {
                        lobby.leave(id, 1000);
                    }
                    lobby.checkpoint(&store, &events, origin.elapsed())?;
                    let _ = reply.send(());
                }
                Ok(Event::CanDelete(character, reply)) => {
                    let available = !lobby.peers.values().any(|peer| peer.character == character)
                        && !lobby.offline.contains_key(&character)
                        && !lobby.changes.contains_key(&character);
                    let _ = reply.send(available);
                }
                Ok(Event::Stored(generation)) => {
                    lobby.banks.retain(|_, (save, _)| *save > generation);
                    lobby.offline.retain(|_, (save, _)| *save > generation)
                }
                Ok(Event::Shutdown) | Err(channel::TryRecvError::Disconnected) => break 'play,
                Err(channel::TryRecvError::Empty) => break,
            }
        }
        #[cfg(test)]
        bots::inject(&mut lobby.world);
        let actions = lobby.tick();
        lobby.checkpoint(&store, &events, origin.elapsed())?;
        let end = Instant::now();
        deadline += tick;
        metrics.tick(end - start, end > deadline, actions, lobby.peers.len());
        #[cfg(test)]
        bots::record(&lobby, start, end, deadline, actions);
        deadline = deadline.max(end);
        thread::sleep(deadline.saturating_duration_since(Instant::now()));
    }
    for id in lobby.peers.keys().copied().collect::<Vec<_>>() {
        lobby.leave(id, 1001);
    }
    lobby.checkpoint(&store, &events, origin.elapsed())
}

impl Client {
    pub async fn play(mut self, mut socket: WebSocket) {
        let mut heartbeat = interval(Duration::from_secs(20));
        let mut last_seen = Instant::now();
        loop {
            let outgoing = tokio::select! {
                biased;
                output = self.output.recv() => match output {
                    Some(frame) => frame,
                    None => break,
                },
                _ = heartbeat.tick() => {
                    if last_seen.elapsed() > Duration::from_secs(60) { break; }
                    #[cfg(test)]
                    bots::sent(0);
                    Message::Ping(Default::default())
                },
                received = socket.recv() => {
                    last_seen = Instant::now();
                    match received {
                        Some(Ok(Message::Text(text))) => match serde_json::from_str(&text) {
                            Ok(input) => match self.input.try_send(input) {
                                Err(mpsc::error::TrySendError::Full(_)) => close(1008, "Too many actions"),
                                _ => continue,
                            },
                            Err(_) => Message::text(r#"{"type":"line","kind":"error","text":"Unknown action."}"#),
                        },
                        Some(Ok(Message::Pong(_) | Message::Ping(_))) => continue,
                        Some(Ok(Message::Binary(_))) => close(1003, "Text messages only"),
                        Some(Ok(Message::Close(_))) => {
                            let _ = timeout(Duration::from_secs(1), socket.recv()).await;
                            break;
                        }
                        _ => break,
                    }
                }
            };
            let closing = matches!(outgoing, Message::Close(_));
            let bytes = match &outgoing {
                Message::Text(text) => text.len(),
                Message::Binary(data) => data.len(),
                _ => 0,
            };
            if !matches!(
                timeout(Duration::from_secs(5), socket.send(outgoing)).await,
                Ok(Ok(()))
            ) {
                break;
            }
            self.metrics.sent(bytes);
            if closing {
                drop(self);
                let _ = timeout(Duration::from_secs(1), socket.recv()).await;
                break;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{store, world::Look};
    use serde_json::{Value, json};
    use tempfile::tempdir;

    async fn next_state(client: &mut Client) -> Result<Value> {
        timeout(Duration::from_secs(3), async {
            while let Some(Message::Text(text)) = client.output.recv().await {
                let frame: Value = serde_json::from_str(&text)?;
                if frame["type"] == "state" || frame["type"] == "delta" {
                    return Ok(frame);
                }
            }
            Err(anyhow!("No state before disconnect"))
        })
        .await?
    }

    fn map() -> Value {
        json!({
            "version":1,
            "name":"Grassland",
            "spawn":{"x":0,"z":0},
            "terrain":vec!["gggggggg";8],
            "objects":[]
        })
    }

    async fn register(db: &Store, expires: i64) -> Result<Character> {
        db.request(move |conn| {
            let owner = store::register(
                conn,
                "test@example.org".into(),
                "hash".into(),
                [1; 32],
                expires,
            )?
            .unwrap();
            Ok(
                store::create_character(conn, owner.id, 0, "Aster".into(), Look::default())?
                    .unwrap(),
            )
        })
        .await
    }

    fn saved_character(db: &rusqlite::Connection) -> Result<Character> {
        Ok(store::account(db, [1; 32])?.unwrap().characters[0]
            .take()
            .unwrap())
    }

    fn east() -> Input {
        Input::Step {
            dx: 1,
            dz: 0,
            run: false,
        }
    }

    #[tokio::test]
    async fn switching_slots_and_leaving_save_only_the_selected_character() -> Result<()> {
        let dir = tempdir()?;
        let expires = now() + 60;
        let (db, saved) = Store::open(dir.path(), store::SaveMode::Local, Arc::default())?;
        let first = register(&db, expires).await?;
        let second = db
            .request(|conn| {
                Ok(store::create_character(
                    conn,
                    store::account(conn, [1; 32])?.unwrap().id,
                    3,
                    "Reed".into(),
                    Look::default(),
                )?
                .unwrap())
            })
            .await?;
        let first_id = first.id;
        let second_id = second.id;
        let (game, done) = Game::start(db.clone(), World::parse(map())?, Arc::default())?;
        let mut original = game.join(1, first, expires, None)?;
        next_state(&mut original).await?;
        let mut current = game.join(1, second, expires, None)?;
        let check = game.clone();
        assert!(!db.request(move |_| check.can_delete(second_id)).await?);
        let state = next_state(&mut current).await?;
        assert_eq!(state["me"], format!("p{second_id}"));
        assert_eq!(state["actors"].as_array().unwrap().len(), 1);
        let Some(Message::Close(Some(close))) = original.output.recv().await else {
            panic!("Expected replacement");
        };
        assert_eq!(close.code, REPLACED);
        game.leave(1, first_id)?.await?;
        game.leave(2, second_id)?.await?;
        current
            .input
            .send(Input::Use {
                item: "shirt:0".into(),
            })
            .await?;
        assert_eq!(next_state(&mut current).await?["inventory"]["shirt:0"], 1);
        game.leave(1, second_id)?.await?;
        let check = game.clone();
        db.request(move |conn| {
            let roster = store::account(conn, [1; 32])?.unwrap().characters;
            assert_eq!(
                roster[0].as_ref().unwrap().summary()["gear"]["clothes"]["shirt"],
                0
            );
            assert!(
                roster[3].as_ref().unwrap().summary()["gear"]["clothes"]
                    .get("shirt")
                    .is_none()
            );
            assert!(check.can_delete(second_id)?);
            assert!(store::delete_character(
                conn,
                store::account(conn, [1; 32])?.unwrap().id,
                3,
                second_id,
                "Reed"
            )?);
            Ok(())
        })
        .await?;
        game.stop();
        done.await??;
        db.stop();
        saved.await??;
        Ok(())
    }

    #[tokio::test]
    async fn stopped_movement_is_saved_once_and_sync_waits_for_the_commit() -> Result<()> {
        let dir = tempdir()?;
        let path = dir.path().join("world.sqlite3");
        let (positions, synced) = channel::channel();
        let mut retry = true;
        let (db, saved) = Store::open_with_sync(
            dir.path(),
            store::SaveMode::Local,
            Arc::default(),
            move || {
                let reader = rusqlite::Connection::open(&path).unwrap();
                let avatar = saved_character(&reader).unwrap();
                positions.send(avatar.tile.x).unwrap();
                !std::mem::take(&mut retry)
            },
        )?;
        let mut lobby = Lobby {
            world: World::parse(map())?,
            peers: HashMap::new(),
            changes: HashMap::new(),
            offline: HashMap::new(),
            banks: HashMap::new(),
            generation: 0,
            checkpoint_seconds: 0,
        };
        let (events, _inbox) = channel::sync_channel(1);
        let check = |lobby: &mut Lobby, seconds| {
            lobby.checkpoint(&db, &events, Duration::from_secs(seconds))
        };
        let snapshot =
            |conn: &rusqlite::Connection| Ok((conn.total_changes(), saved_character(conn)?.tile.x));
        lobby.world.join(1, register(&db, now() + 60).await?);
        lobby.tick();
        check(&mut lobby, 0)?;
        let (initial, x) = db.request(snapshot).await?;
        assert_eq!(x, 0);
        lobby.world.input(
            1,
            Input::Move {
                x: 2,
                z: 0,
                run: true,
            },
        );
        for second in 1..30 {
            lobby.tick();
            check(&mut lobby, second)?;
        }
        assert_eq!(db.request(snapshot).await?, (initial, 0));
        check(&mut lobby, 30)?;
        assert_eq!(db.request(snapshot).await?, (initial + 1, 2));
        check(&mut lobby, 299)?;
        assert_eq!(db.request(snapshot).await?, (initial + 1, 2));
        assert!(synced.try_recv().is_err());

        for second in [300, 600] {
            check(&mut lobby, second)?;
            assert_eq!(db.request(snapshot).await?, (initial + 1, 2));
            assert_eq!(synced.try_recv(), Ok(2));
        }
        check(&mut lobby, 900)?;
        assert_eq!(db.request(snapshot).await?, (initial + 1, 2));
        assert!(synced.try_recv().is_err());

        lobby.world.input(1, east());
        lobby.tick();
        check(&mut lobby, 1201)?;
        db.stop();
        saved.await??;
        assert_eq!(synced.try_iter().collect::<Vec<_>>(), [3]);
        Ok(())
    }

    #[tokio::test]
    async fn replacement_disconnect_and_shutdown_keep_the_latest_position() -> Result<()> {
        let dir = tempdir()?;
        let expires = now() + 60;
        let metrics = Arc::new(Metrics::default());
        let (db, saved) = Store::open(dir.path(), store::SaveMode::Local, metrics.clone())?;
        let avatar = register(&db, expires).await?;
        let path = dir.path().join("world.json");
        let map = map();
        std::fs::write(&path, map.to_string())?;
        let world = World::load(&path)?;
        std::fs::write(&path, "invalid")?;
        let (game, done) = Game::start(db.clone(), world, metrics.clone())?;
        let mut original = game.join(1, avatar.clone(), expires, None)?;
        let expected = json!({"type":"world","world":map});
        let Some(Message::Text(frame)) = original.output.recv().await else {
            panic!("Missing world frame");
        };
        assert_eq!(serde_json::from_str::<Value>(&frame)?, expected);
        let first = next_state(&mut original).await?;
        assert_eq!(first["type"], "state");
        original.input.send(east()).await?;
        let moved = next_state(&mut original).await?;
        assert_eq!(moved["type"], "delta");
        assert_eq!(moved["base"], first["tick"]);
        assert_eq!(moved["moves"][0][0], first["me"]);
        assert_eq!(moved["moves"][0][1], 1);
        assert!(moved.get("actors").is_none());
        let mut replacement = game.join(1, avatar, expires, Some(&game.map.hash))?;
        let Some(Message::Text(frame)) = replacement.output.recv().await else {
            panic!("Missing world frame on replacement");
        };
        assert_eq!(
            serde_json::from_str::<Value>(&frame)?,
            json!({"type":"world","cached":true})
        );
        let rejoined = next_state(&mut replacement).await?;
        assert_eq!(rejoined["type"], "state");
        let players = rejoined["actors"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|actor| actor["id"] == first["me"])
            .collect::<Vec<_>>();
        assert_eq!(players.len(), 1);
        assert_eq!(players[0]["x"], 1);
        let Some(Message::Close(Some(close))) = original.output.recv().await else {
            panic!("Missing replacement close frame");
        };
        assert_eq!(close.code, REPLACED);
        replacement.input.send(east()).await?;
        assert_eq!(next_state(&mut replacement).await?["moves"][0][1], 2);
        drop(replacement);
        timeout(Duration::from_secs(3), async {
            while game.online() != 0 {
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await?;
        let avatar = db.request(saved_character).await?;
        assert_eq!(avatar.tile.x, 2);

        let mut final_session = game.join(1, avatar, expires, Some("stale"))?;
        next_state(&mut final_session).await?;
        final_session.input.send(east()).await?;
        assert_eq!(next_state(&mut final_session).await?["moves"][0][1], 3);
        game.stop();
        done.await??;
        db.stop();
        saved.await??;

        let (db, saved) = Store::open(dir.path(), store::SaveMode::Required, metrics)?;
        let restored = db.request(saved_character).await?;
        assert_eq!(restored.tile.x, 3);
        db.stop();
        saved.await??;
        Ok(())
    }
}
