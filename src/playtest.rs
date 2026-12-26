pub mod world;

use anyhow::Result;
use axum::{
    Router,
    extract::{
        State, WebSocketUpgrade,
        ws::{CloseFrame, Message, WebSocket},
    },
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::Deserialize;
use serde_json::Value;
use std::{
    env,
    io::{self, Write},
    net::Ipv4Addr,
    num::NonZeroU16,
    thread,
    time::Duration,
};
use tokio::{
    net::TcpListener,
    sync::{mpsc, oneshot},
    time::{MissedTickBehavior, interval, timeout},
};
use world::{Character, Input, Look, Output, TICK_MS, World};

const MAX_MAP: usize = 8 * 1024 * 1024;
const PLAYER: u64 = 1;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Start {
    x: i16,
    z: i16,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Session {
    world: Value,
    start: Option<Start>,
}

fn open(text: &str) -> Result<World> {
    let session: Session = serde_json::from_str(text)?;
    let mut world = World::parse(session.world)?;
    let mut traveler = Character::new(1, "Traveler".into(), Look::default());
    traveler.gm = true;
    world.join_at(PLAYER, traveler, session.start.map(|t| (t.x, t.z)));
    Ok(world)
}

async fn play(mut socket: WebSocket) {
    let Ok(Some(Ok(Message::Text(text)))) = timeout(Duration::from_secs(10), socket.recv()).await
    else {
        return;
    };
    let mut world = match open(&text) {
        Ok(world) => world,
        Err(error) => {
            eprintln!("Invalid playtest map: {error}");
            let _ = socket
                .send(Message::Close(Some(CloseFrame {
                    code: 1008,
                    reason: "Invalid playtest map or starting tile".into(),
                })))
                .await;
            return;
        }
    };
    if socket.send(Message::text(world.frame())).await.is_err() {
        return;
    }
    let mut timer = interval(Duration::from_millis(TICK_MS));
    timer.set_missed_tick_behavior(MissedTickBehavior::Skip);
    let mut actions = 0;
    loop {
        tokio::select! {
            biased;
            _ = timer.tick() => {
                actions = 0;
                for output in world.tick() {
                    if let Output::Send(PLAYER, text) = output
                        && socket.send(Message::text(text)).await.is_err() {
                        return;
                    }
                }
            }
            message = socket.recv(), if actions < 4 => match message {
                Some(Ok(Message::Text(text))) if text.len() <= 4096 => {
                    actions += 1;
                    match serde_json::from_str::<Input>(&text) {
                        Ok(input) => world.input(PLAYER, input),
                        Err(_) => {
                            let _ = socket.send(Message::text(r#"{"type":"line","kind":"error","text":"Unknown action."}"#)).await;
                        }
                    }
                }
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                _ => return,
            }
        }
    }
}

async fn upgrade(
    State((port, session)): State<(NonZeroU16, mpsc::Sender<WebSocket>)>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if !from_editor(&headers, port) {
        return StatusCode::FORBIDDEN.into_response();
    }
    ws.max_frame_size(MAX_MAP)
        .max_message_size(MAX_MAP)
        .on_upgrade(move |socket| async move {
            let _ = session.send(socket).await;
        })
}

fn from_editor(headers: &HeaderMap, port: NonZeroU16) -> bool {
    let mut origins = headers.get_all(header::ORIGIN).iter();
    let Some(origin) = origins.next() else {
        return false;
    };
    origins.next().is_none()
        && (origin == &format!("http://127.0.0.1:{port}")
            || origin == &format!("http://localhost:{port}"))
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> Result<()> {
    let port = env::var("REKINDLEMUD_EDITOR_PORT")?.parse::<NonZeroU16>()?;
    let (session, mut connections) = mpsc::channel(1);
    let app = Router::new()
        .route("/playtest", get(upgrade))
        .with_state((port, session));
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await?;
    println!("http://{}", listener.local_addr()?);
    io::stdout().flush()?;
    let (done, exit) = oneshot::channel();
    thread::spawn(move || {
        let _ = io::copy(&mut io::stdin().lock(), &mut io::sink());
        let _ = done.send(());
    });
    let session = async {
        let socket = tokio::select! {
            result = axum::serve(listener, app) => return result,
            incoming = timeout(Duration::from_secs(30), connections.recv()) => incoming,
        };
        if let Ok(Some(socket)) = socket {
            play(socket).await;
        }
        Ok(())
    };
    tokio::select! {
        result = session => result?,
        _ = exit => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn playtest_requires_one_local_origin_on_the_editor_port() {
        let port = NonZeroU16::new(4100).unwrap();
        let mut headers = HeaderMap::new();
        assert!(!from_editor(&headers, port));
        for origin in ["http://127.0.0.1:4100", "http://localhost:4100"] {
            headers.insert(header::ORIGIN, origin.parse().unwrap());
            assert!(from_editor(&headers, port));
        }
        headers.append(header::ORIGIN, "http://localhost:4100".parse().unwrap());
        assert!(!from_editor(&headers, port));
        for invalid in [
            "http://127.0.0.1",
            "http://127.0.0.1:0",
            "http://localhost:4101",
            "http://localhost.example:4100",
            "https://127.0.0.1:4100",
            "http://127.0.0.2:4100",
            "http://127.0.0.1:4100/",
        ] {
            headers.insert(header::ORIGIN, invalid.parse().unwrap());
            assert!(!from_editor(&headers, port));
        }
    }

    fn position(world: &mut World) -> (i64, i64) {
        let frame = world
            .tick()
            .into_iter()
            .find_map(|out| match out {
                Output::Send(PLAYER, text) => Some(serde_json::from_str::<Value>(&text).unwrap()),
                _ => None,
            })
            .unwrap();
        if frame["type"] == "delta" {
            let step = &frame["moves"][0];
            assert_eq!(step[0], "p1");
            return (step[1].as_i64().unwrap(), step[2].as_i64().unwrap());
        }
        let player = &frame["actors"][0];
        assert_eq!(player["name"], "[GM] Traveler");
        assert_eq!(frame["inventory"], json!({"axes":1,"knife":1,"logs":0}));
        (player["x"].as_i64().unwrap(), player["z"].as_i64().unwrap())
    }

    #[test]
    fn blocked_start_uses_nearest_clear_tile_and_does_not_change_recall() {
        let mut data = json!({"world":{
            "version":1,"name":"Test",
            "terrain":vec!["gggggggg";8],"spawn":{"x":1,"z":1},
            "objects":[{"kind":"rock","x":7,"z":7},{"kind":"rock","x":7,"z":6}]
        }});
        let mut first = open(&data.to_string()).unwrap();
        data["start"] = json!({"x":7,"z":7});
        let mut second = open(&data.to_string()).unwrap();
        assert_eq!(position(&mut first), (1, 1));
        assert_eq!(position(&mut second), (6, 7));
        second.input(
            PLAYER,
            Input::Command {
                text: "recall".into(),
            },
        );
        assert_eq!(position(&mut second), (1, 1));
        data["world"]["spawn"] = json!({"x":7,"z":7});
        assert!(open(&data.to_string()).is_err());
    }
}
