use super::*;
use std::sync::{
    Mutex, OnceLock,
    atomic::{AtomicU64, Ordering::Relaxed},
};
use tokio::sync::watch;

pub static PROBE: OnceLock<Probe> = OnceLock::new();

pub struct Probe {
    pub clock: watch::Sender<u64>,
    pub arm: OnceLock<Vec<mpsc::Sender<Input>>>,
    pub first: OnceLock<u64>,
    pub settings: Settings,
    pub ticks: Mutex<Vec<Sample>>,
    queued: Mutex<Vec<Batch>>,
    commits: Mutex<Vec<(Instant, Instant)>>,
    bytes: AtomicU64,
    messages: AtomicU64,
}

#[derive(Serialize, Clone)]
pub struct Sample {
    #[serde(skip)]
    pub start: Instant,
    pub tick: u64,
    pub bots: usize,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub disconnected: Vec<i64>,
    pub duplicate: bool,
    pub humans: usize,
    pub actions: u64,
    pub bytes: u64,
    pub messages: u64,
    pub tick_ms: f64,
    pub start_delay_ms: f64,
    pub late_ms: f64,
    pub missed: bool,
    pub saves: Vec<Save>,
    pub changes: usize,
    pub scheduled: bool,
}

struct Batch {
    queued: Instant,
    ids: Vec<i64>,
    positions: usize,
}

#[derive(Serialize, Clone)]
pub struct Save {
    pub ids: Vec<i64>,
    pub positions: usize,
    pub queue_ms: f64,
    pub sqlite_ms: f64,
    pub commit_ms: f64,
}

pub fn ms(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1000.
}

impl Probe {
    pub fn new(settings: Settings) -> Self {
        Self {
            settings,
            clock: watch::channel(0).0,
            arm: OnceLock::new(),
            first: OnceLock::new(),
            ticks: Mutex::default(),
            queued: Mutex::default(),
            commits: Mutex::default(),
            bytes: AtomicU64::new(0),
            messages: AtomicU64::new(0),
        }
    }

    pub fn samples(&self) -> Result<Vec<Sample>> {
        let first = *self.first.get().context("No measurement window")? as usize;
        let last = first + self.settings.ticks() as usize - 1;
        let ticks = self.ticks.lock().unwrap();
        ensure!(ticks.len() > last, "Incomplete measurement window");
        let mut samples = ticks[first - 1..last].to_vec();
        let end = ticks[last].start;
        let queued = self.queued.lock().unwrap();
        let commits = self.commits.lock().unwrap();
        for (i, batch) in queued.iter().enumerate() {
            if batch.queued < samples[0].start || batch.queued >= end {
                continue;
            }
            let (start, finish) = *commits.get(i).context("Missing commit")?;
            let index = samples.partition_point(|s| s.start <= batch.queued) - 1;
            let tick = &mut samples[index];
            tick.saves.push(Save {
                ids: batch.ids.clone(),
                positions: batch.positions,
                queue_ms: ms(start - batch.queued),
                sqlite_ms: ms(finish - start),
                commit_ms: ms(finish - tick.start),
            });
        }
        Ok(samples)
    }
}

pub(crate) fn queued(changes: &[Character], positions: &[(i64, Tile)]) {
    if let Some(p) = PROBE.get()
        && !(changes.is_empty() && positions.is_empty())
    {
        let ids = changes.iter().map(|c| c.id).collect();
        p.queued.lock().unwrap().push(Batch {
            queued: Instant::now(),
            ids,
            positions: positions.len(),
        });
    }
}

pub(crate) fn committed(start: Instant) {
    if let Some(p) = PROBE.get() {
        p.commits.lock().unwrap().push((start, Instant::now()));
    }
}

pub(crate) fn sent(bytes: usize) {
    if let Some(p) = PROBE.get() {
        p.bytes.fetch_add(bytes as u64, Relaxed);
        p.messages.fetch_add(1, Relaxed);
    }
}

pub(crate) fn prepare() {
    if let Some(p) = PROBE.get()
        && let Some(inputs) = p.arm.get()
        && p.first.get().is_none()
    {
        p.first.set(*p.clock.borrow() + 1).unwrap();
        for input in inputs {
            input.try_send(equip(true)).unwrap();
        }
    }
}

pub(crate) fn inject(world: &mut World) {
    if let Some(p) = PROBE.get()
        && p.settings.scenario == Scenario::DirtySave
        && p.first.get() == Some(&(*p.clock.borrow() + 1))
    {
        world.dirty_players(p.settings.players as i64);
    }
}

pub(in crate::game) fn record(
    lobby: &Lobby,
    start: Instant,
    end: Instant,
    deadline: Instant,
    actions: u64,
) {
    let Some(p) = PROBE.get() else { return };
    let mut ticks = p.ticks.lock().unwrap();
    let tick = ticks.len() as u64 + 1;
    let bots = lobby
        .peers
        .values()
        .filter(|peer| peer.character <= p.settings.players as i64)
        .count();
    let humans = lobby.peers.len() - bots;
    let mut duplicate = false;
    let mut disconnected = Vec::new();
    if p.settings.scenario == Scenario::Reconnect {
        let mut connected = vec![false; p.settings.players];
        for peer in lobby
            .peers
            .values()
            .filter(|peer| peer.character <= p.settings.players as i64)
        {
            duplicate |= std::mem::replace(&mut connected[peer.character as usize - 1], true);
        }
        disconnected.extend(
            connected
                .iter()
                .enumerate()
                .filter(|(_, online)| !**online)
                .map(|(i, _)| i as i64 + 1),
        );
    }
    if ticks.last().is_none_or(|t| t.humans != humans) && (humans > 0 || !ticks.is_empty()) {
        println!("Online {bots} bots + {humans} players = {}", bots + humans);
    }
    ticks.push(Sample {
        start,
        tick,
        bots,
        disconnected,
        duplicate,
        humans,
        actions,
        bytes: p.bytes.swap(0, Relaxed),
        messages: p.messages.swap(0, Relaxed),
        tick_ms: ms(end - start),
        start_delay_ms: ms(start.saturating_duration_since(deadline - TICK)),
        late_ms: ms(end.saturating_duration_since(deadline)),
        missed: end > deadline,
        saves: vec![],
        changes: 0,
        scheduled: false,
    });
    p.clock.send_replace(tick);
}
