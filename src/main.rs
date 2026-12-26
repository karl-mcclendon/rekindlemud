mod auth;
mod game;
mod http;
mod metrics;
mod staff;
mod store;
mod world;

use anyhow::{Context, Result, bail};
use axum::serve::ListenerExt;
use std::{
    env,
    path::PathBuf,
    sync::Arc,
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use store::SaveMode;
use tokio::{net::TcpListener, signal, sync::oneshot};

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64
}

fn worker(
    name: &str,
    run: impl FnOnce() -> Result<()> + Send + 'static,
) -> Result<oneshot::Receiver<Result<()>>> {
    let (tx, rx) = oneshot::channel();
    thread::Builder::new().name(name.into()).spawn(move || {
        let _ = tx.send(run());
    })?;
    Ok(rx)
}

async fn stop_signal() {
    #[cfg(unix)]
    if let Ok(mut term) = signal::unix::signal(signal::unix::SignalKind::terminate()) {
        tokio::select! {
            _ = term.recv() => return,
            _ = signal::ctrl_c() => return,
        }
    }
    let _ = signal::ctrl_c().await;
}

fn local_qa(mode: &SaveMode, bound: std::net::IpAddr) -> bool {
    cfg!(debug_assertions) && *mode == SaveMode::Local && bound.is_loopback()
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<()> {
    let dir = env::var_os("REKINDLEMUD_DATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| "saves/kestrel-vale-staff".into());
    let mut args = env::args_os().skip(1);
    if let Some(arg) = args.next() {
        return match (arg.to_str(), args.next()) {
            (Some("--init-save"), None) => store::initialize(&dir),
            (Some("--migrate-save"), None) => store::migrate(&dir),
            _ => bail!("Usage: rekindlemud [--init-save | --migrate-save]"),
        };
    }
    let mode = match env::var_os("REKINDLEMUD_REQUIRE_SAVE").as_deref() {
        None => SaveMode::Local,
        Some(value) if value == "0" => SaveMode::Local,
        Some(value) if value == "1" => SaveMode::Required,
        Some(_) => bail!("REKINDLEMUD_REQUIRE_SAVE must be 0 or 1"),
    };
    let address = env::var("REKINDLEMUD_LISTEN").unwrap_or_else(|_| "127.0.0.1:4000".into());
    let path = env::var_os("REKINDLEMUD_WORLD")
        .map(PathBuf::from)
        .unwrap_or_else(|| "data/world.json".into());
    let world = world::World::load(&path)?;
    let listener = TcpListener::bind(&address)
        .await
        .with_context(|| format!("Cannot bind {address}"))?;
    let local_qa = local_qa(&mode, listener.local_addr()?.ip());
    let metrics = Arc::new(metrics::Metrics::default());
    let (store, mut storage_done) = store::Store::open(&dir, mode, metrics.clone())?;
    let _reporter = metrics.start()?;
    let (game, mut world_done) = game::Game::start(store.clone(), world, metrics)?;
    #[cfg(unix)]
    let _staff = staff::start(store.clone(), game.clone())?;
    let routes = http::routes(store.clone(), game.clone(), local_qa);
    eprintln!("Listening on http://{}", listener.local_addr()?);
    let listener = listener.tap_io(|stream| {
        let _ = stream.set_nodelay(true);
    });
    let server = axum::serve(listener, routes).with_graceful_shutdown(stop_signal());
    let result = tokio::select! {
        result = server => result,
        result = &mut world_done => {
            store.stop();
            storage_done.await??;
            result??;
            bail!("World stopped unexpectedly");
        }
        result = &mut storage_done => {
            game.stop();
            let _ = world_done.await;
            result??;
            bail!("Storage stopped unexpectedly");
        }
    };
    game.stop();
    let saved = world_done.await;
    store.stop();
    storage_done.await??;
    game.flush_clients().await;
    saved??;
    result?;
    Ok(())
}

#[test]
fn qa_requires_a_debug_server_with_local_saves_bound_to_loopback() {
    for ip in ["127.0.0.1", "::1"] {
        let addr = ip.parse().unwrap();
        assert_eq!(local_qa(&SaveMode::Local, addr), cfg!(debug_assertions));
        assert!(!local_qa(&SaveMode::Required, addr));
    }
    for ip in ["0.0.0.0", "::", "192.168.1.5"] {
        assert!(!local_qa(&SaveMode::Local, ip.parse().unwrap()));
    }
}
