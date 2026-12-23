# Angular Northern Frontier

> A world worth protecting, despite its dangers

Kestrel Vale after an early summer rain. The river runs fast below a busy market.
A carpenter works beside the hall. Someone has laid the tables inside.
Give the player a reason to care about the people who live here.

## Early summer palette

![Aspens, firs and grass beside the forge in early summer](early-summer.jpg)

Use this frame for foliage color throughout the valley. Vary the greens
between trees, from silver sage to muted moss. Keep the undersides cool
and the firs dark. Let sunlight catch the tips of a few branches. Keep
the leaves matte and the wildflowers sparse.

## Fire

![Campfire and forge in editor Game mode at normal zoom](fire.jpg)

Use the [shared fire effect](../../web/town/flames.ts) for every open flame.
Keep the brightest amber close to the fuel. Let the edges curl slowly and
fade into translucent wisps. Coals, logs and iron should remain visible
through the fire. Keep sparks small and sparse. Scale the fire to the wick,
grate or firepit.

## Great Hall

![Great Hall with a slate roof, a kestrel mosaic and a working market](great-hall.jpg)

**Build for generations.** A Roman-inspired empire once powered its
infrastructure with magic. Its fall is generations past. People dismantled
most of its works and quarried the stone. Magic survives. Functioning
imperial magitech is exceptionally rare. A dressed block set into a
foundation can carry that history on its own.

**Let different hands interpret the same motif.** In Kestrel Vale, a
mason sets a kestrel into the paving, a carver perches one on a bridge
pier and a weaver spreads its wings across cloth. Change the silhouette
to suit each material. Give other communities their own traditions.

**Show care through use.** Set heavy oak posts on stone feet. Let deep
eaves shelter carved lintels and ironwork. Wear the mosaic along the
walking line. Keep roofs sound and joinery deliberate. Avoid patchwork
repairs, ornamental clutter and exposed imperial machinery.

## North Bridge

![Timber crossing, stone birds, wind-shaped firs and broken river foam](north-bridge.jpg)

**Keep the gameplay view.** Use a high orthographic camera with parallel
diagonals. At normal outdoor zoom an adult occupies roughly one eighth of
the frame height. Keep the player, route and destination distinct in
silhouette. Frame them with foreground branches and steep banks.

**Paint in broad planes.** Start with the cut angles and strong light
and dark shapes of a woodcut. Add restrained matte brushwork. Keep the
long shadows blue-violet and the daylight pale ivory. Slate, dark firs
and wet stone stay cool beside sunlit leaves and a vermilion cloak.
Reserve concentrated amber light for windows, lamps and fire.

**Make weather local.** Break up the fir skyline with uneven heights,
fine tips and layered, drooping boughs. Let a gust pass through foliage,
cloth and flame with different amounts of movement. Break foam around
rocks and turn it with the current. Leave stretches of dark water quiet.

## Inside the hall

![Hall cutaway with a central aisle, long tables and a raised dais](inside.jpg)

**Size the building from the inside.** Fit the people, benches, serving
space and clear paths first. The hall occupies 15 by 15 tiles. From the
entrance, the runner leads between the tables to the dais. Cut away
the roof and near walls without losing the connection to the street.
Let light fall across the tables and leave the far corners in shadow.

## Compare the game with the reference

The fire reference comes from editor Game mode. The other frames come from
the WebGPU mock at 1440×900 with the controls cropped out.
Run from the repository root with project dependencies installed.

```sh
node art/renewal/build.mjs
python3 -m http.server 4198 --bind 127.0.0.1 --directory .local/renewal
```

Open the [mock](http://127.0.0.1:4198/). Press **1** for the hall,
**2** for the bridge, **3** for the interior and **Space** to pause.

| Light | Color | Intensity |
| --- | --- | ---: |
| Outdoor sun | `#F3E6D4` | 7.1 |
| Interior sun | `#FFDFAC` | 7.9 |
| Sky and ground fill | `#ABCAFF` / `#928981` | 1.52 |
| Hall lamps | `#FFAC56` | 4.55 outside, 12 inside |

These values depend on the [scene lighting](../../web/town/light.ts) and
[shading](../../web/town/lighting.wgsl). Compare the rendered result to the frames
at normal zoom. Check the player in sun and shadow, the route across
the bridge in motion and the space around occupied tables.
