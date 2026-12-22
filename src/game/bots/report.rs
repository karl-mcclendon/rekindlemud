use super::*;

#[derive(Default, Serialize)]
pub struct Report {
    pub setup_ms: f64,
    pub join_ms: f64,
    pub interactive: bool,
    pub samples: Vec<Sample>,
    pub verified_before_logout: usize,
    pub verified_reopened: usize,
    pub metrics: BTreeMap<String, f64>,
    pub roles: BTreeMap<Role, Value>,
    pub metadata: Value,
    pub comparisons: Value,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

impl Report {
    pub fn summarize(&mut self, bots: &[Bot], s: &Settings) {
        let first = self.samples[0].tick;
        for t in &mut self.samples {
            t.changes = match s.scenario {
                Scenario::DirtySave if t.tick == first => s.players,
                Scenario::Health if t.tick.is_multiple_of(60) => bots
                    .iter()
                    .filter(|b| b.healed.contains(&(t.tick, 1)))
                    .count(),
                Scenario::Equip | Scenario::Reconnect => bots
                    .iter()
                    .filter(|b| b.equipped == Some(t.tick) || b.followup == Some(t.tick))
                    .count(),
                _ => 0,
            };
            t.scheduled =
                t.changes > 0 || (s.scenario == Scenario::Health && t.tick.is_multiple_of(60));
        }
        for b in bots {
            let totals = self.roles.entry(b.role).or_insert_with(|| json!({}));
            for (k, v) in serde_json::to_value(&b.progress)
                .unwrap()
                .as_object()
                .unwrap()
            {
                totals[k] = (totals[k].as_u64().unwrap_or(0) + v.as_u64().unwrap()).into();
            }
        }
        for prefix in ["", "scheduled.", "incidental."] {
            let ticks: Vec<_> = self
                .samples
                .iter()
                .filter(|t| match prefix {
                    "scheduled." => t.scheduled,
                    "incidental." => !t.scheduled,
                    _ => true,
                })
                .collect();
            if ticks.is_empty() {
                continue;
            }
            let saves: Vec<_> = ticks.iter().flat_map(|t| &t.saves).collect();
            let metrics = &mut self.metrics;
            metrics.insert(
                format!("{prefix}missed"),
                ticks.iter().filter(|t| t.missed).count() as f64,
            );
            let mut add = |name: &str, values: Vec<f64>| {
                distribution(metrics, &format!("{prefix}{name}"), values)
            };
            add("tick_ms", ticks.iter().map(|t| t.tick_ms).collect());
            add(
                "start_delay_ms",
                ticks.iter().map(|t| t.start_delay_ms).collect(),
            );
            add("late_ms", ticks.iter().map(|t| t.late_ms).collect());
            add("bytes", ticks.iter().map(|t| t.bytes as f64).collect());
            add(
                "messages",
                ticks.iter().map(|t| t.messages as f64).collect(),
            );
            add("queue_ms", saves.iter().map(|w| w.queue_ms).collect());
            add("sqlite_ms", saves.iter().map(|w| w.sqlite_ms).collect());
            add("commit_ms", saves.iter().map(|w| w.commit_ms).collect());
        }
        distribution(
            &mut self.metrics,
            "rejoin_ms",
            bots.iter().filter_map(|b| b.rejoined_ms).collect(),
        );
    }

    pub fn new(options: &Options) -> Result<Self> {
        let s = &options.settings;
        let mut population = BTreeMap::new();
        for role in s.roles() {
            *population.entry(role).or_insert(0) += 1;
        }
        let host = json!({"platform":command("uname",&["-smr"])?,"cpu_count":thread::available_parallelism()?.get(),"name":command("uname",&["-n"])?});
        let mut settings = json!(s);
        settings.as_object_mut().unwrap().remove("limits");
        let workload = json!({"settings":settings,"population":population,"host":host,"map":format!("{:x}",Sha256::digest(fs::read("data/world.json")?))});
        let build = json!({"commit":command("git",&["rev-parse","HEAD"])?,"modified":!command("git",&["status","--porcelain","--","src","tools/bots","Cargo.toml","Cargo.lock","data"])?.is_empty(),"profile":"release"});
        if let Some(name) = &options.baseline {
            let previous = baseline(name)?;
            ensure!(
                previous.workload == workload,
                "Baseline {name} does not match the host, map, mode or workload"
            );
        }
        Ok(Self {
            metadata: json!({"workload":workload,"build":build,"settings":s,"baseline":options.baseline}),
            ..Self::default()
        })
    }

    fn evaluate(&mut self, o: &Options) -> Result<()> {
        let mut previous = None;
        if let Some(name) = &o.baseline {
            if self.interactive {
                self.warnings.push(format!(
                    "Interactive run excluded from comparison with {name}"
                ));
            } else {
                let baseline = baseline(name)?;
                ensure!(
                    baseline.workload == self.metadata["workload"],
                    "Baseline {name} changed during the run"
                );
                self.comparisons = json!({});
                for (key, &v) in &self.metrics {
                    if let Some(&old) = baseline.metrics.get(key) {
                        self.comparisons[key] = json!({"baseline":old,"change":v-old,"percent":(old>0.).then(||100.*(v-old)/old)});
                    }
                }
                previous = Some(baseline);
            }
        }
        for (name, l) in &o.settings.limits {
            let v = *self
                .metrics
                .get(name)
                .with_context(|| format!("Missing measurement {name}"))?;
            for (fail, absolute, relative) in [
                (true, l.fail, l.fail_percent),
                (false, l.warn, l.warn_percent),
            ] {
                let mut reason = None;
                if let Some(max) = absolute
                    && v > max
                {
                    reason = Some(format!("{name} {v:.3} exceeds {max}"));
                }
                if let (Some(percent), Some(base)) = (relative, &previous) {
                    let old = *base
                        .metrics
                        .get(name)
                        .with_context(|| format!("Baseline missing {name}"))?;
                    if v > old * (1. + percent / 100.) {
                        reason = Some(format!("{name} {v:.3} exceeds {old:.3} + {percent}%"));
                    }
                }
                if let Some(message) = reason {
                    if fail {
                        self.errors.push(message);
                    } else {
                        self.warnings.push(message);
                    }
                    break;
                }
            }
        }
        Ok(())
    }

    pub fn finish(mut self, options: Options, result: Result<()>) -> Result<()> {
        if let Err(err) = result.and_then(|_| self.evaluate(&options)) {
            self.errors.push(format!("{err:#}"));
        }
        if self.interactive && options.save.is_some() {
            self.errors
                .push("Cannot save an interactive baseline".into());
        }
        let dir = Path::new(".local/bots");
        fs::create_dir_all(dir.join("runs"))?;
        let file = dir.join(format!("runs/{}-{}.json", now(), std::process::id()));
        fs::write(&file, serde_json::to_vec_pretty(&self)?)?;
        if !self.metrics.is_empty() {
            let m = &self.metrics;
            println!(
                "Tick ms  median {:.2}  p95 {:.2}  p99 {:.2}  max {:.2}  missed {:.0}/{}  peak {:.0} bytes",
                m["tick_ms.median"],
                m["tick_ms.p95"],
                m["tick_ms.p99"],
                m["tick_ms.max"],
                m["missed"],
                self.samples.len(),
                m["bytes.max"]
            );
            if let Some(commit) = m.get("commit_ms.max") {
                println!(
                    "Save ms  max queue {:.2}  SQLite {:.2}  tick to commit {commit:.2}",
                    m["queue_ms.max"], m["sqlite_ms.max"]
                );
            }
            if self.verified_before_logout > 0 {
                println!(
                    "Verified {} characters before logout and {} after reopening",
                    self.verified_before_logout, self.verified_reopened
                );
            }
            for t in self.samples.iter().filter(|t| t.scheduled).take(12) {
                println!(
                    "Tick {}  {} changes  {:.2} ms  {} bytes  {} saved  start delay {:.2} ms  late {:.2} ms",
                    t.tick,
                    t.changes,
                    t.tick_ms,
                    t.bytes,
                    t.saves.iter().map(|s| s.ids.len()).sum::<usize>(),
                    t.start_delay_ms,
                    t.late_ms
                );
            }
            if let Some(ms) = m.get("rejoin_ms.p95") {
                println!("Usable rejoin p95 {ms:.2} ms");
            }
            if options.settings.scenario == Scenario::Mixed {
                for (role, p) in &self.roles {
                    println!(
                        "{role:?} × {}  moves {}  collected {}  sales {}  failed {}  depleted {}  blocked {} ticks",
                        p["bots"],
                        p["moves"],
                        p["collected"],
                        p["sales"],
                        p["failed"],
                        p["depleted"],
                        p["blocked_ticks"]
                    );
                }
            }
            if let Some(old) = self.comparisons["tick_ms.p95"]["baseline"].as_f64() {
                println!(
                    "Baseline p95 {old:.2} ms  change {:+.2} ms",
                    m["tick_ms.p95"] - old
                );
            }
        }
        println!(
            "Report {}{}",
            file.display(),
            if self.interactive {
                " (interactive)"
            } else {
                ""
            }
        );
        for warning in &self.warnings {
            println!("Warning  {warning}");
        }
        ensure!(self.errors.is_empty(), "{}", self.errors.join(", "));
        if let Some(name) = options.save {
            let folder = dir.join("baselines");
            fs::create_dir_all(&folder)?;
            let mut file = tempfile::NamedTempFile::new_in(&folder)?;
            serde_json::to_writer_pretty(
                &mut file,
                &Baseline {
                    workload: self.metadata["workload"].take(),
                    build: self.metadata["build"].take(),
                    metrics: self.metrics,
                },
            )?;
            file.persist(folder.join(format!("{name}.json")))?;
            println!("Saved baseline {name}");
        }
        Ok(())
    }
}

use std::{fs, process::Command};

#[derive(Serialize, Deserialize)]
struct Baseline {
    workload: Value,
    build: Value,
    metrics: BTreeMap<String, f64>,
}

fn baseline(name: &str) -> Result<Baseline> {
    Ok(serde_json::from_slice(
        &fs::read(format!(".local/bots/baselines/{name}.json"))
            .with_context(|| format!("Cannot read baseline {name}"))?,
    )?)
}

fn command(program: &str, args: &[&str]) -> Result<String> {
    let r = Command::new(program).args(args).output()?;
    ensure!(r.status.success(), "Cannot get {program} metadata");
    Ok(String::from_utf8(r.stdout)?.trim().to_owned())
}

pub(super) fn distribution(metrics: &mut BTreeMap<String, f64>, name: &str, mut values: Vec<f64>) {
    if values.is_empty() {
        return;
    }
    values.sort_by(f64::total_cmp);
    let n = values.len();
    for (suffix, v) in [
        ("median", (values[(n - 1) / 2] + values[n / 2]) / 2.),
        ("p95", values[(n * 95).div_ceil(100) - 1]),
        ("p99", values[(n * 99).div_ceil(100) - 1]),
        ("max", values[n - 1]),
    ] {
        metrics.insert(format!("{name}.{suffix}"), v);
    }
}

#[test]
fn absolute_limits_distinguish_warning_failure_and_missing_data() -> Result<()> {
    let mut settings: Settings =
        serde_json::from_str(include_str!("../../../tools/bots/idle.json"))?;
    settings.limits.insert(
        "tick_ms.p95".into(),
        Limit {
            warn: Some(15.),
            fail: Some(50.),
            ..Default::default()
        },
    );
    let options = Options {
        settings,
        baseline: None,
        save: None,
    };
    for (value, warnings, errors) in [(15., 0, 0), (16., 1, 0), (51., 0, 1)] {
        let mut r = Report::default();
        r.metrics.insert("tick_ms.p95".into(), value);
        r.evaluate(&options)?;
        assert_eq!((r.warnings.len(), r.errors.len()), (warnings, errors));
    }
    assert!(Report::default().evaluate(&options).is_err());
    Ok(())
}
