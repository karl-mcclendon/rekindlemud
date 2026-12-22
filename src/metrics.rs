use crate::world::TICK_MS;
use crossbeam_queue::ArrayQueue;
use serde_json::{Value, json};
use std::{
    io::{self, Write},
    sync::{
        Arc,
        atomic::{AtomicU64, AtomicUsize, Ordering::Relaxed},
        mpsc::{self, RecvTimeoutError, Sender},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

const PERIOD: Duration = Duration::from_secs(60);
const CAPACITY: usize = (2 * PERIOD.as_millis() as usize / TICK_MS as usize).next_power_of_two();

enum Sample {
    Tick { ns: u64, actions: u64, missed: bool },
    Save { ns: u64, failed: bool },
}

pub struct Metrics {
    samples: ArrayQueue<Sample>,
    online: AtomicUsize,
    outbound: AtomicU64,
    map_bytes: AtomicU64,
    dropped: AtomicU64,
}

impl Default for Metrics {
    fn default() -> Self {
        Self {
            samples: ArrayQueue::new(CAPACITY),
            online: AtomicUsize::new(0),
            outbound: AtomicU64::new(0),
            map_bytes: AtomicU64::new(0),
            dropped: AtomicU64::new(0),
        }
    }
}

pub struct Reporter {
    stop: Sender<()>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for Reporter {
    fn drop(&mut self) {
        let _ = self.stop.send(());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Metrics {
    pub fn start(self: &Arc<Self>) -> io::Result<Reporter> {
        let metrics = self.clone();
        let (stop, shutdown) = mpsc::channel();
        let thread = thread::Builder::new()
            .name("metrics".into())
            .spawn(move || {
                let mut start = Instant::now();
                let mut next = start + PERIOD;
                loop {
                    let wait = next.saturating_duration_since(Instant::now());
                    let stopping =
                        !matches!(shutdown.recv_timeout(wait), Err(RecvTimeoutError::Timeout));
                    let now = Instant::now();
                    let report = metrics.report(now - start);
                    if !stopping || report["save_errors"] != 0 {
                        let _ = writeln!(io::stderr(), "{report}");
                    }
                    if stopping {
                        break;
                    }
                    start = now;
                    next += PERIOD;
                    if next <= Instant::now() {
                        next = Instant::now() + PERIOD;
                    }
                }
            })?;
        Ok(Reporter {
            stop,
            thread: Some(thread),
        })
    }

    pub fn online(&self) -> usize {
        self.online.load(Relaxed)
    }

    pub fn sent(&self, bytes: usize) {
        self.outbound.fetch_add(bytes as u64, Relaxed);
    }

    pub fn map_response(&self, bytes: usize) {
        self.map_bytes.fetch_add(bytes as u64, Relaxed);
    }

    pub fn tick(&self, elapsed: Duration, missed: bool, actions: u64, players: usize) {
        self.online.store(players, Relaxed);
        self.record(Sample::Tick {
            ns: elapsed.as_nanos() as u64,
            actions,
            missed,
        });
    }

    pub fn save(&self, elapsed: Duration, failed: bool) {
        self.record(Sample::Save {
            ns: elapsed.as_nanos() as u64,
            failed,
        });
    }

    fn record(&self, sample: Sample) {
        if self.samples.push(sample).is_err() {
            self.dropped.fetch_add(1, Relaxed);
        }
    }

    fn report(&self, elapsed: Duration) -> Value {
        let players = self.online();
        let outbound = self.outbound.swap(0, Relaxed);
        let map_bytes = self.map_bytes.swap(0, Relaxed);
        let dropped = self.dropped.swap(0, Relaxed);
        let mut ticks = Vec::new();
        let mut saves = Vec::new();
        let mut actions = 0;
        let mut missed = 0;
        let mut errors = 0;
        for _ in 0..self.samples.len() {
            match self.samples.pop() {
                Some(Sample::Tick {
                    ns,
                    actions: count,
                    missed: late,
                }) => {
                    ticks.push(ns);
                    actions += count;
                    missed += u64::from(late);
                }
                Some(Sample::Save { ns, failed }) => {
                    saves.push(ns);
                    errors += u64::from(failed);
                }
                None => break,
            }
        }
        json!({
            "type": "metrics", "window_ms": elapsed.as_millis(),
            "players": players, "ticks": ticks.len(), "missed": missed,
            "tick_us": timings(&mut ticks), "actions": actions, "ws_out_bytes": outbound,
            "map_out_bytes": map_bytes,
            "saves": saves.len(), "save_errors": errors, "save_us": timings(&mut saves),
            "dropped_samples": dropped,
        })
    }
}

fn timings(ns: &mut [u64]) -> Value {
    if ns.is_empty() {
        return Value::Null;
    }
    ns.sort_unstable();
    let total = ns.iter().map(|&n| u128::from(n)).sum::<u128>();
    json!({
        "p0": ns[0] as f64 / 1000.0,
        "avg": total as f64 / (ns.len() * 1000) as f64,
        "p90": ns[(9 * ns.len()).div_ceil(10) - 1] as f64 / 1000.0,
        "p100": ns[ns.len() - 1] as f64 / 1000.0,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        store::{SaveMode, Store},
        world::{Character, Look},
    };
    use tempfile::tempdir;

    #[test]
    fn minute_reports_use_nearest_rank_and_reset_only_the_interval() {
        let metrics = Metrics::default();
        for i in (1..=10).rev() {
            metrics.tick(Duration::from_micros(i), i == 10, i, 3);
        }
        metrics.save(Duration::from_nanos(12_345), false);
        metrics.sent(127);
        metrics.sent(3);
        metrics.map_response(1000);
        metrics.map_response(17);
        assert_eq!(
            metrics.report(PERIOD),
            json!({
                "type":"metrics", "window_ms":60_000, "players":3, "ticks":10, "missed":1,
                "tick_us":{"p0":1.0, "avg":5.5, "p90":9.0, "p100":10.0},
                "actions":55, "ws_out_bytes":130, "map_out_bytes":1017, "saves":1, "save_errors":0,
                "save_us":{"p0":12.345, "avg":12.345, "p90":12.345, "p100":12.345},
                "dropped_samples":0
            })
        );
        assert_eq!(
            metrics.report(PERIOD),
            json!({
                "type":"metrics", "window_ms":60_000, "players":3, "ticks":0, "missed":0,
                "tick_us":null, "actions":0, "ws_out_bytes":0, "map_out_bytes":0, "saves":0,
                "save_errors":0, "save_us":null, "dropped_samples":0
            })
        );
        for i in 1..=11 {
            metrics.tick(Duration::from_micros(i), false, 0, 0);
        }
        assert_eq!(metrics.report(PERIOD)["tick_us"]["p90"], 10.0);
    }

    #[test]
    fn a_delayed_reporter_drops_samples_and_recovers_next_minute() {
        let metrics = Metrics::default();
        for _ in 0..CAPACITY + 1 {
            metrics.tick(Duration::ZERO, false, 0, 0);
        }
        let full = metrics.report(PERIOD);
        assert_eq!(full["ticks"], CAPACITY);
        assert_eq!(full["dropped_samples"], 1);
        metrics.tick(Duration::from_millis(70), true, 0, 1);
        let next = metrics.report(PERIOD);
        assert_eq!(next["dropped_samples"], 0);
        assert_eq!(next["ticks"], 1);
        assert_eq!(next["tick_us"]["p100"], 70_000.0);
    }

    #[tokio::test]
    async fn failed_character_transaction_is_measured_before_storage_stops() -> anyhow::Result<()> {
        let dir = tempdir()?;
        let metrics = Arc::new(Metrics::default());
        let (store, done) = Store::open(dir.path(), SaveMode::Local, metrics.clone())?;
        let missing = Character::new(1, "Ash".into(), Look::default());
        store.save(vec![missing], vec![], vec![], || {
            panic!("failed transaction acknowledged")
        })?;
        assert!(done.await?.is_err());
        let report = metrics.report(PERIOD);
        assert_eq!(report["saves"], 1);
        assert_eq!(report["save_errors"], 1);
        assert!(report["save_us"]["p90"].is_number());
        Ok(())
    }
}
