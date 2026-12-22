use super::*;
use std::{env, fs};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Scenario {
    Idle,
    Mixed,
    Crowd,
    Health,
    Equip,
    DirtySave,
    Reconnect,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    InProcess,
    Websocket,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, PartialOrd, Ord, Default)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Miner,
    Lumberjack,
    Fighter,
    Wanderer,
    #[default]
    Idle,
}

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Limit {
    pub warn: Option<f64>,
    pub fail: Option<f64>,
    pub warn_percent: Option<f64>,
    pub fail_percent: Option<f64>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub scenario: Scenario,
    pub mode: Mode,
    pub players: usize,
    pub seed: u64,
    pub seconds: u64,
    #[serde(default)]
    pub mix: BTreeMap<Role, u32>,
    #[serde(default)]
    pub behavior: Behavior,
    #[serde(default)]
    pub limits: BTreeMap<String, Limit>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Behavior {
    pub think_ticks: u64,
    pub sell_at: u32,
    pub starting_skill: u16,
    pub starting_coins: u32,
}

impl Default for Behavior {
    fn default() -> Self {
        Self {
            think_ticks: 10,
            sell_at: 1,
            starting_skill: 500,
            starting_coins: 0,
        }
    }
}

pub struct Options {
    pub settings: Settings,
    pub baseline: Option<String>,
    pub save: Option<String>,
}

fn option(key: &str) -> Option<String> {
    env::var(key).ok().filter(|s| !s.is_empty())
}

impl Options {
    pub fn load() -> Result<Self> {
        let scenario = option("BOT_SCENARIO").unwrap_or_else(|| "mixed".into());
        let path = if scenario.ends_with(".json") {
            scenario
        } else {
            ensure!(
                scenario
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c == b'-'),
                "Expected preset name or JSON path"
            );
            format!("tools/bots/{scenario}.json")
        };
        let mut settings: Settings =
            serde_json::from_slice(&fs::read(&path).with_context(|| path.clone())?)?;
        if let Some(v) = option("BOT_MODE") {
            settings.mode = serde_json::from_value(v.into())?;
        }
        if let Some(v) = option("BOT_PLAYERS") {
            settings.players = v.parse()?;
        }
        if let Some(v) = option("BOT_SEED") {
            settings.seed = v.parse()?;
        }
        if let Some(v) = option("BOT_SECONDS") {
            settings.seconds = v.parse()?;
        }
        let baseline = option("BOT_BASELINE");
        let save = option("BOT_SAVE");
        for name in baseline.iter().chain(save.iter()) {
            ensure!(
                name.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c)),
                "Invalid baseline name"
            );
        }
        settings.validate(baseline.is_some())?;
        Ok(Self {
            settings,
            baseline,
            save,
        })
    }
}

impl Settings {
    pub fn ticks(&self) -> u64 {
        self.seconds * 1000 / TICK_MS
    }

    pub fn roles(&self) -> Vec<Role> {
        if self.scenario == Scenario::Crowd {
            return vec![Role::Wanderer; self.players];
        }
        if self.scenario != Scenario::Mixed {
            return vec![Role::Idle; self.players];
        }
        let mut roles = Vec::new();
        let total: u64 = self.mix.values().map(|&v| u64::from(v)).sum();
        let mut weight = 0;
        for (&role, &v) in &self.mix {
            weight += u64::from(v);
            roles.resize((weight * self.players as u64 / total) as usize, role);
        }
        roles
    }

    pub fn validate(&self, baseline: bool) -> Result<()> {
        use Scenario::*;
        ensure!(
            (1..=2000).contains(&self.players)
                && (1..=3600).contains(&self.seconds)
                && self.seed != 0,
            "Use 1–2000 players, 1–3600 seconds and a positive seed"
        );
        ensure!(
            !matches!(
                (self.scenario, self.mode),
                (DirtySave, Mode::Websocket) | (Reconnect, Mode::InProcess)
            ),
            "dirty-save requires in-process and reconnect requires websocket"
        );
        ensure!(
            self.scenario != Health || (3..=240).contains(&self.seconds),
            "Health needs 3–240 seconds for complete healing pulses"
        );
        ensure!(
            self.scenario != Mixed || self.mix.values().any(|&w| w > 0),
            "Mixed needs positive role weights"
        );
        ensure!(
            self.scenario == Mixed || self.mix.is_empty(),
            "Only mixed accepts role weights"
        );
        ensure!(
            self.scenario != Reconnect || self.ticks() >= 12 + (self.players as u64 - 1) / 12 * 4,
            "Reconnect duration too short for the specified player count"
        );
        let b = &self.behavior;
        ensure!(
            (1..=200).contains(&b.think_ticks)
                && b.sell_at > 0
                && b.starting_skill <= 1000
                && b.starting_coins <= 1_000_000,
            "Invalid behavior"
        );
        for (name, l) in &self.limits {
            let metric = name
                .strip_prefix("scheduled.")
                .or_else(|| name.strip_prefix("incidental."))
                .unwrap_or(name);
            ensure!(
                metric == "missed"
                    || metric.split_once('.').is_some_and(|(k, q)| matches!(
                        k,
                        "tick_ms"
                            | "start_delay_ms"
                            | "late_ms"
                            | "queue_ms"
                            | "sqlite_ms"
                            | "commit_ms"
                            | "bytes"
                            | "messages"
                            | "rejoin_ms"
                    ) && matches!(
                        q,
                        "median" | "p95" | "p99" | "max"
                    )),
                "Unknown limit {name}"
            );
            let limits = [l.warn, l.fail, l.warn_percent, l.fail_percent];
            ensure!(
                limits.iter().any(Option::is_some) && limits.iter().flatten().all(|&v| v >= 0.),
                "Invalid limit for {name}"
            );
            ensure!(
                baseline || (l.warn_percent.is_none() && l.fail_percent.is_none()),
                "Relative limits require BASELINE"
            );
        }
        Ok(())
    }
}
