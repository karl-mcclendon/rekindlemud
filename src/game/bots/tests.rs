use super::*;

#[test]
fn supported_transports() -> Result<()> {
    for name in [
        "idle",
        "mixed",
        "crowd",
        "health",
        "equip",
        "dirty-save",
        "reconnect",
    ] {
        let mut s: Settings =
            serde_json::from_slice(&std::fs::read(format!("tools/bots/{name}.json"))?)?;
        s.validate(false)?;
        assert_eq!(s.roles().len(), s.players);
        for mode in [Mode::InProcess, Mode::Websocket] {
            s.mode = mode;
            assert_eq!(
                s.validate(false).is_err(),
                matches!(
                    (name, mode),
                    ("dirty-save", Mode::Websocket) | ("reconnect", Mode::InProcess)
                )
            );
        }
    }
    Ok(())
}

#[tokio::test]
async fn missing_write_is_detected_before_logout() -> Result<()> {
    let mut s: Settings =
        serde_json::from_str(include_str!("../../../tools/bots/dirty-save.json"))?;
    s.players = 2;
    let dir = tempfile::tempdir()?;
    let (db, done) = Store::open_with_sync(
        dir.path(),
        SaveMode::Local,
        Arc::new(Metrics::default()),
        || true,
    )?;
    let world = World::load(Path::new("data/world.json"))?;
    let players = setup::create(&db, Arc::new(world.terrain()), s).await?;
    let before: Vec<_> = players.into_iter().map(|p| p.character).collect();
    let want = setup::expected_dirty(&before);
    db.save(vec![want[0].clone()], vec![], vec![], || {})?;
    let err = setup::verify(&db, &want, "before logout")
        .await
        .unwrap_err();
    assert!(
        err.to_string()
            .contains("Character 2 differs from SQLite before logout")
    );
    db.save(want.clone(), vec![], vec![], || {})?;
    setup::verify(&db, &want, "after logout").await?;
    db.stop();
    done.await??;
    Ok(())
}

#[test]
fn miner_changes_target_only_after_depletion() -> Result<()> {
    let terrain = World::load(Path::new("data/world.json"))?.terrain();
    let mut bot = Bot::new(1, Role::Miner, 1);
    let target = terrain.mountains[0];
    bot.tile = terrain.approach[&target];
    let behavior = Behavior::default();
    let Some(Input::Gather { x, z }) = bot.decide(&terrain, &behavior, 1) else {
        panic!()
    };
    bot.observe(
        br#"{"type":"line","text":"You fail to extract any usable ore."}"#,
        2,
    )?;
    assert!(
        matches!(bot.decide(&terrain,&behavior,11),Some(Input::Gather{x:a,z:b}) if (a,b)==(x,z))
    );
    bot.observe(
        br#"{"type":"line","text":"There is no ore left here."}"#,
        12,
    )?;
    assert!(bot.decide(&terrain, &behavior, 21).is_none());
    assert!(
        !matches!(bot.decide(&terrain,&behavior,41),Some(Input::Gather{x:a,z:b}) if (a,b)==(x,z))
    );
    assert_eq!((bot.progress.failed, bot.progress.depleted), (1, 1));
    Ok(())
}
