mod behavior;
mod client;
mod config;
mod probe;
mod report;
mod setup;

use super::*;
use crate::{
    auth, http,
    store::{self, SaveMode},
    world::{Inventory, Tile, simulation::Terrain},
};
use anyhow::{Context, ensure};
use behavior::Bot;
use config::*;
pub(super) use probe::record;
use probe::{PROBE, Probe, Sample, ms};
pub(crate) use probe::{committed, inject, prepare, queued, sent};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};
use tokio::net::TcpListener;

fn equip(equipped: bool) -> Input {
    Input::Equip { equipped }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "make bots"]
async fn run() -> Result<()> {
    ensure!(
        !cfg!(debug_assertions),
        "Use make bots for optimized builds"
    );
    let options = Options::load()?;
    let mut result = report::Report::new(&options)?;
    let duration = Duration::from_secs(120 + options.settings.seconds * 4);
    let outcome = tokio::select! {
        outcome=timeout(duration,simulate(&options.settings,&mut result))=>outcome.context("Simulation timed out").and_then(|r|r),
        _=crate::stop_signal()=>Err(anyhow!("Simulation interrupted")),
    };
    result.finish(options, outcome)
}

async fn simulate(s: &Settings, out: &mut report::Report) -> Result<()> {
    let start = Instant::now();
    let dir = tempfile::tempdir()?;
    let world = World::load(Path::new("data/world.json"))?;
    let mut terrain = world.terrain();
    if s.scenario == Scenario::Crowd {
        terrain.starts.sort_by_key(|t| t.distance(terrain.spawn));
        terrain.starts.truncate(s.players);
    }
    let terrain = Arc::new(terrain);
    let metrics = Arc::new(Metrics::default());
    let (db, done) = Store::open_with_sync(dir.path(), SaveMode::Local, metrics.clone(), || true)?;
    let players = setup::create(&db, terrain.clone(), s.clone()).await?;
    let mut characters: Vec<_> = players.iter().map(|p| p.character.clone()).collect();
    let p = PROBE.get_or_init(|| Probe::new(s.clone()));
    let (game, stopped) = Game::start(db.clone(), world, metrics.clone())?;
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let addr = listener.local_addr()?;
    let routes = http::routes(db.clone(), game.clone(), false);
    let server = tokio::spawn(async move { axum::serve(listener, routes).await });
    println!(
        "Local simulation at http://{addr}/  {:?} {:?}  {} bots  {}s",
        s.scenario, s.mode, s.players, s.seconds
    );
    out.setup_ms = ms(start.elapsed());
    let join = Instant::now();
    let mut tasks = Vec::new();
    let mut ready = Vec::new();
    let mut inputs = Vec::new();
    for (i, player) in players.into_iter().enumerate() {
        let (tx, rx) = oneshot::channel();
        tasks.push(tokio::spawn(client::play(
            player,
            addr,
            game.clone(),
            terrain.clone(),
            tx,
        )));
        ready.push((i, rx));
        if ready.len() == 16 || i + 1 == s.players {
            for (index, rx) in ready.drain(..) {
                let Ok(state) = rx.await else {
                    tasks.swap_remove(index).await??;
                    anyhow::bail!("Bot {} could not join", index + 1)
                };
                characters[index].tile = state.tile;
                if let Some(input) = state.input {
                    inputs.push(input);
                }
            }
        }
    }
    if matches!(s.scenario, Scenario::Mixed | Scenario::Crowd) {
        let map = World::load(Path::new("data/world.json"))?;
        let overlap = map.sight_counts(&characters);
        report::distribution(&mut out.metrics, "visible_players_at_start", overlap);
    }
    let mut clock = p.clock.subscribe();
    clock.changed().await?;
    db.request(|_| Ok(())).await?;
    ensure!(
        p.ticks.lock().unwrap().last().unwrap().bots == s.players,
        "Lost bots during login"
    );
    out.join_ms = ms(join.elapsed());
    println!(
        "{} bots ready in {:.0} ms. Measuring {} ticks.",
        s.players,
        out.join_ms,
        s.ticks()
    );
    p.arm.set(inputs).unwrap();
    let mut bots = Vec::new();
    let mut connections = Vec::new();
    for task in tasks {
        let (bot, conn) = task.await??;
        bots.push(bot);
        connections.push(conn);
    }
    db.request(|_| Ok(())).await?;
    out.interactive = p.ticks.lock().unwrap().iter().any(|t| t.humans > 0);
    out.samples = p.samples()?;
    out.summarize(&bots, s);
    let expected = match s.scenario {
        Scenario::DirtySave => Some(setup::expected_dirty(&characters)),
        Scenario::Equip | Scenario::Reconnect => {
            for (c, bot) in characters.iter_mut().zip(&bots) {
                c.tile = bot.tile;
                if s.scenario == Scenario::Equip {
                    c.gear.weapon = c.inventory.take("axes", 1);
                }
            }
            Some(characters)
        }
        _ => None,
    };
    let checks = async {
        validate(s, &bots, &out.samples)?;
        if let Some(want) = &expected {
            setup::verify(&db, want, "before logout").await?;
            out.verified_before_logout = want.len();
        }
        Ok::<_, anyhow::Error>(())
    }
    .await;
    server.abort();
    game.stop();
    stopped.await??;
    drop(connections);
    db.stop();
    done.await??;
    checks?;
    if let Some(want) = expected {
        let (db, done) = Store::open_with_sync(dir.path(), SaveMode::Required, metrics, || true)?;
        setup::verify(&db, &want, "after reopening").await?;
        out.verified_reopened = want.len();
        db.stop();
        done.await??;
    }
    Ok(())
}

fn validate(s: &Settings, bots: &[Bot], ticks: &[Sample]) -> Result<()> {
    use Scenario::*;
    let first = ticks[0].tick;
    let end = first + s.ticks();
    let n = s.players;
    ensure!(
        ticks.len() == s.ticks() as usize && bots.len() == n,
        "Incomplete measurements"
    );
    ensure!(
        ticks.last().unwrap().bots == n
            && ticks.iter().all(|t| !t.duplicate)
            && ticks.iter().all(|t| t.bots == n || s.scenario == Reconnect),
        "Lost bots during measurement"
    );
    let in_window = |t: &u64| (first..end).contains(t);
    match s.scenario {
        Idle => ensure!(
            bots.iter().all(|b| b.progress.actions == 0)
                && ticks.iter().all(|t| t.humans > 0 || t.actions == 0),
            "Unexpected idle input"
        ),
        Mixed | Crowd => {
            for role in [Role::Miner, Role::Lumberjack, Role::Fighter, Role::Wanderer] {
                let group: Vec<_> = bots.iter().filter(|b| b.role == role).collect();
                if group.is_empty() {
                    continue;
                }
                ensure!(
                    group.iter().any(|b| b.progress.moves > 0),
                    "No {role:?} movement"
                );
                if role != Role::Wanderer {
                    ensure!(
                        group
                            .iter()
                            .any(|b| b.progress.collected > 0 && b.progress.sales > 0),
                        "No confirmed {role:?} collection and sale"
                    );
                }
            }
        }
        Equip | Reconnect => {
            for b in bots {
                ensure!(
                    b.equipped.as_ref().is_some_and(in_window),
                    "Bot {} did not equip",
                    b.id
                );
                if s.scenario == Reconnect {
                    ensure!(
                        ticks.iter().any(|t| t.disconnected.contains(&b.id)),
                        "Bot {} never left the world",
                        b.id
                    );
                    ensure!(
                        b.rejoined_ms.is_some() && b.followup.as_ref().is_some_and(in_window),
                        "Bot {} did not resume play",
                        b.id
                    );
                }
            }
            if s.mode == Mode::InProcess {
                ensure!(ticks[0].changes == n, "Equip wave split across ticks");
            }
        }
        Health => {
            let expected: Vec<_> = (first..end)
                .filter(|t| t.is_multiple_of(60))
                .map(|t| (t, 1))
                .collect();
            ensure!(!expected.is_empty(), "No recovery pulse");
            for b in bots {
                ensure!(
                    b.healed
                        .iter()
                        .copied()
                        .filter(|(t, _)| in_window(t))
                        .eq(expected.iter().copied()),
                    "Unexpected recovery for bot {}",
                    b.id
                );
            }
        }
        DirtySave => ensure!(ticks[0].scheduled, "Missing dirty wave"),
    }
    for t in ticks.iter().filter(|t| t.scheduled) {
        let mut ids: Vec<_> = t
            .saves
            .iter()
            .flat_map(|save| save.ids.iter().copied())
            .filter(|&id| id <= n as i64)
            .collect();
        ids.sort_unstable();
        if matches!(s.scenario, DirtySave | Health) {
            ensure!(
                ids.iter().copied().eq(1..=n as i64)
                    && t.saves.iter().any(|save| save
                        .ids
                        .iter()
                        .filter(|&&id| id <= n as i64)
                        .count()
                        == n),
                "Missing committed batch on tick {}",
                t.tick
            );
        } else {
            ensure!(
                bots.iter()
                    .filter(|b| b.equipped == Some(t.tick) || b.followup == Some(t.tick))
                    .all(|b| ids.contains(&b.id)),
                "Missing equipment save on tick {}",
                t.tick
            );
        }
        ensure!(t.bytes > 0 && t.messages > 0, "Missing wave traffic");
    }
    Ok(())
}

mod tests;
