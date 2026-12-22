use crate::store::Digest;
use anyhow::{Result, anyhow};
use argon2::{Argon2, PasswordHash, PasswordHasher, PasswordVerifier, password_hash::SaltString};
use axum::http::{HeaderMap, header};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rand_core::{OsRng, RngCore};
use sha2::{Digest as _, Sha256};

pub const LIFETIME: i64 = 7 * 24 * 60 * 60;

pub fn valid_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    email.len() <= 254
        && (1..=64).contains(&local.len())
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".!#$%&'*+/=?^_`{|}~-".contains(&b))
        && domain.contains('.')
        && domain.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

pub fn valid_name(name: &str) -> bool {
    let mut after_letter = false;
    for ch in name.chars() {
        if ch.is_alphabetic() {
            after_letter = true;
        } else if after_letter && matches!(ch, ' ' | '-' | '\'' | '’') {
            after_letter = false;
        } else {
            return false;
        }
    }
    after_letter && (2..=20).contains(&name.chars().count())
}

pub fn hash(password: &str) -> Result<String> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|value| value.to_string())
        .map_err(|err| anyhow!("Cannot hash password: {err}"))
}

pub fn verify(password: &str, credentials: Option<(i64, String)>) -> Result<Option<i64>> {
    let Some((id, stored)) = credentials else {
        hash(password)?;
        return Ok(None);
    };
    let hash = PasswordHash::new(&stored).map_err(|_| anyhow!("Invalid stored password hash"))?;
    Ok(Argon2::default()
        .verify_password(password.as_bytes(), &hash)
        .is_ok()
        .then_some(id))
}

pub fn issue() -> (String, Digest) {
    let mut secret = [0; 32];
    OsRng.fill_bytes(&mut secret);
    let token = URL_SAFE_NO_PAD.encode(secret);
    let digest = Sha256::digest(token.as_bytes()).into();
    (token, digest)
}

#[cfg(not(test))]
const SESSION: &str = "rekindlemud=";
#[cfg(test)]
pub const SESSION: &str = "rekindlemud_sim=";

pub fn token(headers: &HeaderMap) -> Option<Digest> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|h| h.to_str().ok())
        .flat_map(|h| h.split(';'))
        .filter_map(|c| c.trim().strip_prefix(SESSION))
        .find(|value| value.len() == 43)
        .map(|value| Sha256::digest(value.as_bytes()).into())
}

pub fn cookie(token: &str, secure: bool) -> String {
    let ttl = if token.is_empty() { 0 } else { LIFETIME };
    let secure = if secure { "; Secure" } else { "" };
    format!("{SESSION}{token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={ttl}{secure}")
}

pub fn allowed_origin(headers: &HeaderMap, required: bool) -> bool {
    let Some(origin) = headers.get(header::ORIGIN) else {
        return !required;
    };
    let Some(host) = headers.get(header::HOST) else {
        return false;
    };
    let (Ok(origin), Ok(host)) = (origin.to_str(), host.to_str()) else {
        return false;
    };
    origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
        .is_some_and(|authority| authority.eq_ignore_ascii_case(host))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_validation() {
        assert!(valid_email("river+test@west-valley.example"));
        for email in ["a@b", "@a.b", "a .b@a.b", "a@b..c", "a@b.c@d", "a@-b.c"] {
            assert!(!valid_email(email));
        }
        assert!(valid_name("Róisín O'Neil"));
        assert!(valid_name("Rae-Al"));
        for name in ["R", "-Oren", "Rae  Alba", "Moss-", "<Rae>", "A123", "A\nB"] {
            assert!(!valid_name(name));
        }
    }

    #[test]
    fn password_hashes_are_salted_and_verified() -> Result<()> {
        let secret = "blue flag lane";
        let stored = hash(secret)?;
        assert!(stored.starts_with("$argon2id$"));
        assert_ne!(stored, hash(secret)?);
        assert_eq!(verify(secret, Some((42, stored.clone())))?, Some(42));
        assert_eq!(verify("wrong secret", Some((42, stored)))?, None);
        Ok(())
    }

    #[test]
    fn cookie_and_origin() {
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, "localhost:4000".parse().unwrap());
        assert!(!allowed_origin(&headers, true));
        headers.insert(header::ORIGIN, "http://localhost:4000".parse().unwrap());
        assert!(allowed_origin(&headers, true));
        headers.insert(header::ORIGIN, "http://localhost:4001".parse().unwrap());
        assert!(!allowed_origin(&headers, false));
        headers.insert(header::ORIGIN, "null".parse().unwrap());
        assert!(!allowed_origin(&headers, true));

        let (secret, expected) = issue();
        let set = cookie(&secret, true);
        assert!(set.contains("HttpOnly; SameSite=Strict"));
        assert!(set.ends_with("; Secure"));
        assert!(cookie("", false).ends_with("Max-Age=0"));
        headers.insert(
            header::COOKIE,
            format!("other=1; {SESSION}{secret}").parse().unwrap(),
        );
        assert_eq!(token(&headers), Some(expected));
    }
}
