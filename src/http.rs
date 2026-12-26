use crate::{
    auth,
    game::{Game, LOGGED_OUT, REPLACED},
    now, staff,
    store::{self, Account, Store},
    world::{Character, Look},
};
use axum::{
    Json, Router,
    extract::{
        DefaultBodyLimit, Path, Query, Request, State, WebSocketUpgrade, rejection::JsonRejection,
    },
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::json;
use std::{sync::Arc, time::Duration};
use tokio::{sync::Semaphore, time::timeout};
use tower_http::services::ServeDir;

#[derive(Clone)]
struct App {
    local_qa: bool,
    store: Store,
    game: Game,
    hashes: Arc<Semaphore>,
}

#[derive(Deserialize)]
struct Credentials {
    email: String,
    password: String,
}

#[derive(Deserialize)]
struct CreateCharacter {
    slot: usize,
    email: Option<String>,
    name: String,
    #[serde(flatten)]
    look: Look,
}

#[derive(Deserialize)]
struct DeleteCharacter {
    slot: usize,
    id: i64,
    name: String,
}

#[derive(Deserialize)]
struct Leave {
    id: i64,
}

enum Error {
    Http(StatusCode, &'static str),
    SlotChanged,
}

use Error::Http;

const INVALID_LOGIN: Error = Http(StatusCode::UNAUTHORIZED, "Incorrect email or password.");
const SIGN_IN: Error = Http(StatusCode::UNAUTHORIZED, "Sign in again to continue.");
const INVALID_SLOT: Error = Http(StatusCode::BAD_REQUEST, "Choose a valid character slot.");
const INVALID_CHARACTER: Error = Http(StatusCode::BAD_REQUEST, "Choose a valid character.");

impl From<anyhow::Error> for Error {
    fn from(error: anyhow::Error) -> Self {
        eprintln!("Request failed: {error:#}");
        Http(
            StatusCode::INTERNAL_SERVER_ERROR,
            "The game is unavailable. Try again in a moment.",
        )
    }
}

impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let (status, body) = match self {
            Http(status, message) => (status, json!({ "error": message })),
            Self::SlotChanged => (
                StatusCode::CONFLICT,
                json!({
                    "error": "This slot has changed. Choose a character slot again.",
                    "code": "slot_changed",
                }),
            ),
        };
        (status, Json(body)).into_response()
    }
}

type Reply = Result<Response, Error>;
type Body<T> = Result<Json<T>, JsonRejection>;

impl App {
    fn session(&self, account: Option<Account>, cookie: Option<String>) -> Response {
        let email = account.as_ref().map(|a| a.email.as_str());
        let characters = account
            .as_ref()
            .map(|a| {
                a.characters
                    .iter()
                    .map(|c| c.as_ref().map(Character::summary))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_else(|| vec![None; store::GM_SLOT]);
        let world = characters
            .iter()
            .any(Option::is_some)
            .then(|| self.game.map_hash());
        let mut response = Json(json!({
            "email": email,
            "accountId": account.as_ref().map(|a| staff::encode(a.id)),
            "role": account.as_ref().map(|a| &a.role),
            "characters": characters,
            "world": world,
            "online": self.game.online(),
        }))
        .into_response();
        if let Some(cookie) = cookie {
            response
                .headers_mut()
                .insert(header::SET_COOKIE, cookie.parse().unwrap());
        }
        response
    }

    async fn authenticated<T: Send + 'static>(
        &self,
        token: store::Digest,
        work: impl FnOnce(&rusqlite::Connection, Account) -> Result<T, Error> + Send + 'static,
    ) -> Result<T, Error> {
        self.store
            .request(move |db| {
                let Some(account) = store::account(db, token)? else {
                    return Ok(Err(SIGN_IN));
                };
                Ok(work(db, account))
            })
            .await?
    }

    async fn compute<T: Send + 'static>(
        &self,
        work: impl FnOnce() -> anyhow::Result<T> + Send + 'static,
    ) -> Result<T, Error> {
        let guard = self.hashes.clone().try_acquire_owned().map_err(|_| {
            Http(
                StatusCode::TOO_MANY_REQUESTS,
                "Sign-in is busy. Try again in a moment.",
            )
        })?;
        let result = tokio::task::spawn_blocking(move || {
            let _guard = guard;
            work()
        })
        .await
        .map_err(anyhow::Error::from)??;
        Ok(result)
    }
}

fn secure(headers: &HeaderMap) -> bool {
    headers
        .get(header::ORIGIN)
        .is_some_and(|value| value.as_bytes().starts_with(b"https://"))
}

async fn session(State(app): State<App>, headers: HeaderMap) -> Reply {
    let account = if let Some(token) = auth::token(&headers) {
        app.store
            .request(move |db| store::account(db, token))
            .await?
    } else {
        None
    };
    Ok(app.session(account, None))
}

async fn health(State(app): State<App>) -> StatusCode {
    match timeout(Duration::from_secs(2), app.store.request(store::health)).await {
        Ok(Ok(())) => StatusCode::OK,
        _ => StatusCode::SERVICE_UNAVAILABLE,
    }
}

async fn register(State(app): State<App>, headers: HeaderMap, body: Body<Credentials>) -> Reply {
    let Json(Credentials { email, password }) = body.map_err(|_| {
        Http(
            StatusCode::BAD_REQUEST,
            "Enter your email address and password.",
        )
    })?;
    let email = email.trim().to_ascii_lowercase();
    if !auth::valid_email(&email) {
        return Err(Http(
            StatusCode::BAD_REQUEST,
            "Enter a valid email address.",
        ));
    }
    if !(8..=128).contains(&password.chars().count()) {
        return Err(Http(
            StatusCode::BAD_REQUEST,
            "Use 8 to 128 characters for your password.",
        ));
    }
    let hash = app.compute(move || auth::hash(&password)).await?;
    let (token, digest) = auth::issue();
    let account = app
        .store
        .request(move |db| store::register(db, email, hash, digest, now() + auth::LIFETIME))
        .await?
        .ok_or(Http(
            StatusCode::CONFLICT,
            "That email is already registered. Sign in instead.",
        ))?;
    Ok(app.session(Some(account), Some(auth::cookie(&token, secure(&headers)))))
}

async fn login(State(app): State<App>, headers: HeaderMap, body: Body<Credentials>) -> Reply {
    let Json(Credentials { email, password }) = body.map_err(|_| INVALID_LOGIN)?;
    let email = email.trim().to_ascii_lowercase();
    if !auth::valid_email(&email) || !(8..=128).contains(&password.chars().count()) {
        return Err(INVALID_LOGIN);
    }
    let credentials = app
        .store
        .request(move |db| store::credentials(db, email))
        .await?;
    let id = app
        .compute(move || auth::verify(&password, credentials))
        .await?
        .ok_or(INVALID_LOGIN)?;
    let (token, digest) = auth::issue();
    let _access = app.game.logins.read().await;
    let game = app.game.clone();
    let account = app
        .store
        .request(move |db| {
            let Some(account) = store::login(db, id, digest, now() + auth::LIFETIME)? else {
                return Ok(None);
            };
            game.disconnect(id, REPLACED)?;
            Ok(Some(account))
        })
        .await?
        .ok_or(INVALID_LOGIN)?;
    Ok(app.session(Some(account), Some(auth::cookie(&token, secure(&headers)))))
}

async fn logout(State(app): State<App>, headers: HeaderMap) -> Reply {
    if let Some(token) = auth::token(&headers) {
        let game = app.game.clone();
        app.store
            .request(move |db| {
                if let Some(id) = store::logout(db, token)? {
                    game.disconnect(id, LOGGED_OUT)?;
                }
                Ok(())
            })
            .await?;
    }
    Ok(app.session(None, Some(auth::cookie("", secure(&headers)))))
}

#[derive(Deserialize)]
struct AccountSearch {
    search: String,
    after: Option<String>,
}

async fn accounts(State(app): State<App>, headers: HeaderMap, body: Body<AccountSearch>) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    const INVALID: Error = Http(StatusCode::BAD_REQUEST, "Invalid account search.");
    let Json(input) = body.map_err(|_| INVALID)?;
    app.authenticated(token, move |db, actor| {
        if actor.role != "admin" {
            return Err(Http(StatusCode::FORBIDDEN, "Administrator required."));
        }
        let search = input.search.trim();
        let after = input.after.as_deref().unwrap_or_default();
        if search.len() > 254 || after.len() > 254 {
            return Err(INVALID);
        }
        Ok(Json(staff::accounts(db, search, after, actor.id)?).into_response())
    })
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteAccount {
    account_id: String,
    email: String,
    password: Option<String>,
    as_admin: bool,
}

const ACCOUNT_CHANGED: Error = Http(
    StatusCode::CONFLICT,
    "Check the account ID and email and try again.",
);

async fn delete_account(
    State(app): State<App>,
    headers: HeaderMap,
    body: Body<DeleteAccount>,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    const INVALID: Error = Http(StatusCode::BAD_REQUEST, "Invalid account confirmation.");
    let Json(DeleteAccount {
        account_id,
        email,
        password,
        as_admin,
    }) = body.map_err(|_| INVALID)?;
    let target = staff::decode(&account_id).map_err(|_| ACCOUNT_CHANGED)?;
    let email = email.trim().to_ascii_lowercase();
    let authorize = move |actor: &Account| {
        if as_admin && actor.role != "admin" {
            return Err(Http(StatusCode::FORBIDDEN, "Administrator required."));
        }
        if (as_admin && actor.id == target) || (!as_admin && actor.id != target) {
            return Err(ACCOUNT_CHANGED);
        }
        Ok(())
    };
    let verified = match (as_admin, password) {
        (true, None) => {
            app.authenticated(token, move |_, actor| {
                authorize(&actor)?;
                Ok(actor.id)
            })
            .await?
        }
        (false, Some(password)) => {
            let credentials = app
                .authenticated(token, move |db, actor| {
                    authorize(&actor)?;
                    Ok(store::credentials(db, actor.email)?)
                })
                .await?;
            app.compute(move || auth::verify(&password, credentials))
                .await?
                .ok_or(Http(StatusCode::FORBIDDEN, "Incorrect password."))?
        }
        _ => return Err(INVALID),
    };
    let _block = app.game.logins.write().await;
    let confirm = email.clone();
    app.authenticated(token, move |db, actor| {
        authorize(&actor)?;
        if actor.id != verified {
            return Err(SIGN_IN);
        }
        if !store::matches_account(db, target, &confirm)? {
            return Err(ACCOUNT_CHANGED);
        }
        Ok(())
    })
    .await?;
    app.game.retire(target).await?;
    app.authenticated(token, move |db, actor| {
        authorize(&actor)?;
        if !store::delete_account(db, verified, target, &email)? {
            return Err(ACCOUNT_CHANGED);
        }
        Ok(())
    })
    .await?;
    if as_admin {
        Ok(Json(json!({"deleted":account_id})).into_response())
    } else {
        Ok(app.session(None, Some(auth::cookie("", secure(&headers)))))
    }
}

async fn create_character(
    State(app): State<App>,
    headers: HeaderMap,
    body: Body<CreateCharacter>,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    let Json(CreateCharacter {
        slot,
        email,
        name,
        look,
    }) = body.map_err(|_| {
        Http(
            StatusCode::BAD_REQUEST,
            "Choose a slot, name and appearance.",
        )
    })?;
    let name = name.trim().replace('’', "'");
    if !auth::valid_name(&name) {
        return Err(Http(
            StatusCode::BAD_REQUEST,
            "Use 2 to 20 letters. Single spaces, apostrophes and hyphens may separate letters.",
        ));
    }
    if !look.valid() {
        return Err(Http(StatusCode::BAD_REQUEST, "Choose a valid appearance."));
    }
    let account = app
        .authenticated(token, move |db, mut account| {
            let entry = account.characters.get_mut(slot).ok_or(INVALID_SLOT)?;
            if entry.is_some() || email.is_some_and(|expected| expected != account.email) {
                return Err(Error::SlotChanged);
            }
            let avatar = store::create_character(db, account.id, slot, name, look)?
                .ok_or(Http(StatusCode::CONFLICT, "That name is already taken."))?;
            *entry = Some(avatar);
            Ok(account)
        })
        .await?;
    Ok(app.session(Some(account), None))
}

async fn delete_character(
    State(app): State<App>,
    headers: HeaderMap,
    body: Body<DeleteCharacter>,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    let Json(DeleteCharacter { slot, id, name }) = body.map_err(|_| INVALID_CHARACTER)?;
    if id <= 0 {
        return Err(INVALID_CHARACTER);
    }
    let game = app.game.clone();
    let account = app
        .authenticated(token, move |db, mut account| {
            let entry = account.characters.get_mut(slot).ok_or(INVALID_SLOT)?;
            let selected = entry
                .as_ref()
                .filter(|c| c.id == id)
                .ok_or(Error::SlotChanged)?;
            if selected.name != name {
                return Err(Http(
                    StatusCode::CONFLICT,
                    "Type the character’s name exactly.",
                ));
            }
            if !game.can_delete(id)? {
                return Err(Http(
                    StatusCode::CONFLICT,
                    "This character is in use. Leave the world and try again.",
                ));
            }
            if !store::delete_character(db, account.id, slot, id, &name)? {
                return Err(Error::SlotChanged);
            }
            *entry = None;
            Ok(account)
        })
        .await?;
    Ok(app.session(Some(account), None))
}

async fn leave(State(app): State<App>, headers: HeaderMap, body: Body<Leave>) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    let Json(Leave { id }) = body.map_err(|_| INVALID_CHARACTER)?;
    if id <= 0 {
        return Err(INVALID_CHARACTER);
    }
    let game = app.game.clone();
    let checkpoint = app
        .authenticated(token, move |_, account| {
            if !account.characters.iter().flatten().any(|c| c.id == id) {
                return Err(Error::SlotChanged);
            }
            Ok(game.leave(account.id, id)?)
        })
        .await?;
    checkpoint.await.map_err(anyhow::Error::from)?;
    let account = app.authenticated(token, |_, account| Ok(account)).await?;
    Ok(app.session(Some(account), None))
}

async fn map_asset(
    State(app): State<App>,
    Path(hash): Path<String>,
    method: Method,
    headers: HeaderMap,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    let authorized = app
        .authenticated(token, |_, account| {
            Ok(account.characters.iter().any(Option::is_some))
        })
        .await?;
    if !authorized {
        return Err(SIGN_IN);
    }
    if hash != app.game.map_hash() {
        return Err(Http(StatusCode::NOT_FOUND, "Map has changed."));
    }
    let gzip = headers
        .get_all(header::ACCEPT_ENCODING)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(','))
        .any(|v| v.trim().eq_ignore_ascii_case("gzip"));
    let data = app.game.map_body(gzip, method == Method::HEAD);
    let mut response = (
        [
            (header::CONTENT_TYPE, "application/json"),
            (
                header::CACHE_CONTROL,
                "private, max-age=31536000, immutable",
            ),
            (header::VARY, "Accept-Encoding"),
        ],
        data,
    )
        .into_response();
    if gzip {
        response
            .headers_mut()
            .insert(header::CONTENT_ENCODING, HeaderValue::from_static("gzip"));
    }
    Ok(response)
}

#[derive(Deserialize)]
struct Join {
    qa_gains: Option<u8>,
    character: i64,
    world: Option<String>,
}

async fn socket(
    State(app): State<App>,
    headers: HeaderMap,
    Query(join): Query<Join>,
    ws: WebSocketUpgrade,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    if join.character <= 0 {
        return Err(INVALID_CHARACTER);
    }
    let local_qa = app.local_qa
        && !headers.contains_key("forwarded")
        && !headers.contains_key("x-forwarded-for")
        && !headers.contains_key("x-forwarded-proto");
    let game = app.game.clone();
    let _access = app.game.logins.read().await;
    let client = app
        .authenticated(token, move |_, account| {
            let mut character = account
                .characters
                .into_iter()
                .flatten()
                .find(|c| c.id == join.character)
                .ok_or(SIGN_IN)?;
            if let Some(gains) = join.qa_gains {
                if !local_qa
                    || account.email != "qabot@example.test"
                    || account.role != "player"
                    || character.name != "Qabot"
                    || !(1..=10).contains(&gains)
                {
                    return Err(Http(StatusCode::FORBIDDEN, "QA gains unavailable."));
                }
                character.qa_gains = gains;
            }
            Ok(game.join(
                account.id,
                character,
                account.expires,
                join.world.as_deref(),
            )?)
        })
        .await?;
    Ok(ws
        .max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |socket| client.play(socket)))
}

async fn admin(State(app): State<App>, headers: HeaderMap) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    app.authenticated(token, |_, account| {
        if account.role != "admin" {
            return Err(Http(StatusCode::FORBIDDEN, "Administrator required."));
        }
        Ok(axum::response::Html(include_str!("../web/admin.html")).into_response())
    })
    .await
}

async fn audit(
    State(app): State<App>,
    headers: HeaderMap,
    Query(filters): Query<staff::Filters>,
) -> Reply {
    let token = auth::token(&headers).ok_or(SIGN_IN)?;
    app.authenticated(token, move |db, account| {
        if account.role != "admin" {
            return Err(Http(StatusCode::FORBIDDEN, "Administrator required."));
        }
        Ok(Json(staff::history(db, filters)?).into_response())
    })
    .await
}

async fn protect(request: Request, next: Next) -> Response {
    let https = request
        .headers()
        .get("x-forwarded-proto")
        .is_some_and(|v| v == "https");
    let mut response = if auth::allowed_origin(request.headers(), request.uri().path() == "/ws") {
        next.run(request).await
    } else {
        Http(StatusCode::FORBIDDEN, "Open RekindleMUD on its own site.").into_response()
    };
    let headers = response.headers_mut();
    headers
        .entry(header::CACHE_CONTROL)
        .or_insert(HeaderValue::from_static("no-store"));
    if https {
        headers.insert(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000"),
        );
    }
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(concat!(
            "default-src 'self'; object-src 'none'; base-uri 'none'; ",
            "form-action 'self'; frame-src 'none'; frame-ancestors 'none'; ",
            "style-src 'self' 'sha256-YD2GZyqxG3+fWZOULLEn49uUlSPmoPq1HKWcrikTY8M='"
        )),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("strict-origin-when-cross-origin"),
    );
    response
}

pub fn routes(store: Store, game: Game, local_qa: bool) -> Router {
    Router::new()
        .route("/healthz", get(health))
        .route("/admin", get(admin))
        .route("/api/audit", get(audit))
        .route("/api/admin/accounts", post(accounts))
        .route("/api/account/delete", post(delete_account))
        .route("/api/session", get(session))
        .route("/api/maps/{hash}", get(map_asset))
        .route("/api/login", post(login))
        .route("/api/register", post(register))
        .route("/api/logout", post(logout))
        .route("/api/character", post(create_character))
        .route("/api/character/delete", post(delete_character))
        .route("/api/leave", post(leave))
        .route("/ws", get(socket))
        .layer(DefaultBodyLimit::max(4096))
        .fallback_service(ServeDir::new("dist"))
        .layer(middleware::from_fn(protect))
        .with_state(App {
            local_qa,
            store,
            game,
            hashes: Arc::new(Semaphore::new(4)),
        })
}
