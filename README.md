# RekindleMUD

RekindleMUD is a 3D sandbox MMORPG in the MUD tradition. You can
[run a server](#play), [host a persistent world](HOSTING.md), [edit the world](#edit-the-map) or
[build your own game](#license).

The Rust server simulates the shared world at 20 Hz on a single thread.
The TypeScript client uses Three.js with WebGPU and WGSL shaders.
The game and 3D editor preview require a WebGPU device and a secure
origin (HTTPS or loopback). The 2D map editor works without WebGPU.
The server loads [Kestrel Vale](data/world.json) at startup. Players arrive
outside the Great Hall in a 384×384 valley. The market and well lie
northwest of the hall. The north bridge leads to the forge and joinery.
The south bridge connects the weaving hall and clinic to the tannery.
Three farms supply the town with grain and wool.

## Edit the map

Run `make editor` and open the [local editor](http://127.0.0.1:4100).
The editor runs on loopback without a shared server, a login or a database.
Set `REKINDLEMUD_EDITOR_PORT` to change the port.
If an embedded browser reports no WebGPU adapter, open the same address
in desktop Chrome with graphics acceleration enabled. Paint remains
available without WebGPU.
The first run installs the locked packages and builds the local playtest
server. You need Node.js 22.18 or newer, npm, stable Rust, a C compiler
and Make. For Paint and 3D preview alone, run `npm ci` and `npm run editor`.

- Select the map name to rename or resize the map (8–384 tiles per
  axis). Resizing keeps the northwest corner fixed. **New blank map**
  clears the level and centers the player start.
- Select terrain or scenery and paint freehand, draw a line or drag a
  filled rectangle or ellipse. Brush and line widths run from 1 to 31 tiles.
  For woodland, lower **Density** to scatter on empty grass. Change
  **Seed** between passes to vary the pattern.
- Under **Land**, select **Height** to sculpt the terrain. Drag to **Raise**
  or **Lower** a hill. Hold Shift to reverse the direction. **Smooth**
  softens slopes. Alt-click (Option-click on Mac) samples a height for
  **Level**. The profile shows the row under the cursor.
- Use **Level** on a building to move the entire foundation, its entrance
  and any adjoining foundations together. Water, bridge spans and their
  shared banks stay at zero. **3D preview** opens at your last height edit.
  Elevation preserves movement rules and indoor floor numbers.
- Click to place a building at its center. Choose **Facing** or press R
  to rotate the next placement. Cabins and service buildings include a
  door and a furnished room. **Great hall** places both floors and the
  staircase together on a 15×15 footprint. **Town hall** places a smaller
  single-story building. Keep the front step clear. Right-click or
  use **Erase** to remove objects. Erasing any part removes the entire
  building. Escape cancels a stroke.
- Terrain and walls connect in all eight directions. **Auto** infers
  terrain connections from nearby tiles.
- Paint **Water** in a long, narrow channel for a river. The current
  follows bends and fades where the channel opens into a broad lake.
  Compact ponds ripple in place. Use **Game** to check the motion.
- To build a timber bridge, paint a straight strip of **Paving** three
  tiles wide across water, extending it at least one tile onto each
  bank. The 3D view adds a deck and railings where water borders both
  sides for two or more consecutive tiles.
- **Path** connects consecutive diagonal tiles in your stroke. New tiles
  that touch another path only at a corner stay separate. Trace over
  existing terrain to specify a route without repainting nearby cells.
- **Corners** shows dots at grid intersections where the selected terrain
  can connect. Hover to preview, then click to join it. **Square** keeps
  the four tile corners square. Gold dots mark saved choices. Right-click
  one or use **Reset** to restore the automatic connection.
- **Auto** smooths stepped shorelines and keeps rectangular pools square.
  In **Corners**, select **Water** to fill a notch or select the bordering
  land to trim a point of water. These choices preserve the painted tiles.
- Painting mountains clears wilderness objects within one tile, including
  diagonal corners. Wilderness brushes leave that space open for walking.
  Buildings, fences and other placed structures stay in place.
- Water, mountains and objects block movement. **Access** highlights
  disconnected land, blocked entrances and unreachable residents.
  Enable **Show 3×3 clearance** to highlight reachable tiles with all eight
  neighbors open in cyan. Gaps in the highlight reveal narrow passages.
  **Thin woods** reconnects isolated land by clearing wilderness objects.
  Undo reverses the whole operation.
- Select **Player start**, then click or drag an arrival area. The star
  marks the preferred tile. Players can leave the area freely.
- Select **Axe** under Details to place a pickup on open ground.
  Right-click to erase it. Players can walk across its tile.
- Placing a forge, joinery, weaving hall, tannery or bakery includes
  its indoor workstations. **Crafting and resources** also offers
  individual stations, harvestable wheat and decorative corn.
  Leave an aisle beside each wheat row and space to pass a villager
  at each entrance. Try the routes in **Game**.
- For villagers, sheep, deer and bears, set the name and count, then click a
  tile or drag a starting area. Select **Range** and draw a rectangle
  containing that area to allow roaming. Select a group from the list
  to edit it. The map supports up to 120 residents and animals.
- Scroll to zoom, hold Space and drag to pan, or press G to toggle the grid.
  **3D preview** renders the current edits with the game camera and a
  character at spawn, residents and wildlife. Drag to pan. Escape returns
  to painting.
- Choose **Player spawn** or **View center**, then select **Game** to
  play the current edits, even while autosave is pending. If the center
  tile is blocked, you start on the nearest open tile. Center the view
  on a building to start inside it. Walk with WASD or
  click the ground, click a villager to talk, or press M to open the map.
  **[GM] Traveler** starts with the same copper axe and skinning knife as
  a new character. Press **F2** or click **GM** to set your skills and stats.
  **Restart** starts a fresh session at the selected location. Choose **Stop**
  or open Settings with Escape and choose **Exit Game** to return to Paint
  with your view and undo history intact.
- Each completed stroke, spawn move, or settings change automatically
  updates [data/world.json](data/world.json). Undo (Cmd/Ctrl+Z) and redo
  (Shift+Cmd/Ctrl+Z) also update the file. Writes are atomic. The editor
  alerts you if a write fails or another process changed the file.

Each Game start or restart checks for simulation changes and rebuilds as
needed. Each playtest runs a private 20 Hz simulation that exits when you
stop, discarding its temporary character and state.

For scripted edits, request `GET /world` from the local editor and keep the
response `ETag`. Send the edited map to `PUT /world` with `If-Match` set to
that exact tag, `Content-Type: application/json` and `Origin` set to the
editor address (default `http://127.0.0.1:4100`). Save the new tag on
success. A 400 response describes an invalid map. On 409, fetch the latest
map and reapply your changes before retrying.

Restart the shared game server to pick up edits. The server reads, validates
and compresses the map once before listening. Map edits require no rebuild.
The editor and its file writer are separate from the production game.

The browser caches the static map by its SHA-256 hash. Signed-in players
with a character can fetch it from `/api/maps/{hash}`. The browser verifies
the map before connecting to `/ws?character={id}&world={hash}`. The server
checks that the selected character belongs to the signed-in account.
If the hash is missing or out of date, the server sends the current map
over the socket.

The server groups actors and ground objects by projected position. Each
player receives the maximum camera view plus a buffer for motion, height
and shadows. Actors leave the subscription one projected tile beyond the
entry boundary to avoid repeated updates when players reverse direction.
Each delta references the previous update sent to that connection.
Idle ticks send no state. Player health travels only to the owner.
Visible wounded animals show their current and maximum health.

The client reports the game canvas size in CSS pixels on entry and resize.
Until then, the server assumes 1440×900. The game scales the world uniformly
so neither axis shows more terrain than the 1920×1080 view. At 16:9, 1080p,
1440p and 4K show the same area. Wider windows show less vertically and
taller windows show less horizontally. Both sides account for elevation and
allow one projected tile beyond each edge for actor visibility and targeting.
Resizing changes targeting visibility while keeping the subscription fixed.

## Play

Run `make play` and open [RekindleMUD](http://127.0.0.1:4000). A clean
checkout also needs stable Rust, a C compiler and Make. Stop with Ctrl+C.
After a map change, restart the existing build with `target/debug/rekindlemud`.

Sign in or create an account to see four character slots. Select an empty
slot to create a character or a filled slot to enter the world. Choose
**Settings → Switch character** to save and return to the slots.
To permanently delete a character, leave the world, choose **Delete**,
type the displayed name and select **Delete character**. The other slots
stay in place.

Choose **Delete my account** in character selection or Settings to
permanently remove the account, all characters and their possessions.
Retype your email and enter your current password to confirm. This signs
you out and frees the email and character names for reuse. Audit history
remains. Older backups may contain the account until they expire.

Both figures offer seven hairstyles, ten hair colors, six facial hair
choices and the same glasses. Each column of the 22-color palette
matches across cloak, shirt, pants and boots. New characters start with
10 Strength, 10 Intelligence, 10 Dexterity and 24 skills at 0.0. Each stat
and skill can reach 100. The combined limits are 225 stat points and
500 skill points. Your backpack starts with one copper axe
and one copper skinning knife.

Copy your account ID from character selection or Settings. Game Masters
and Administrators have a fifth slot for a mortal **[GM]** character.
The four regular slots have ordinary player privileges.

As a GM, press **M**, click **Teleport**, then click an open tile on the
map to move there instantly. Closing the map cancels the selection.

On the GM character, press **F2** or click **GM** beside chat. Use the
arrow keys and **Tab** to complete a command, then **Enter** to apply it.
For example, `set skill self Mining 80.5` or `set stat "Tobin Reed" Strength 40`.
Only online targets are available. Skills accept tenths from 0 to 100
and stats accept integers from 1 to 100. Combined limits apply to GM edits.
The target receives a private
journal entry with the GM's name and both values.

Use `add coins self 100` or `add coins "Tobin Reed" 50` to grant coins.
Only positive whole amounts are accepted. The recipient sees the grant
and new balance privately. The audit history records both balances.

Administrators can open **Administration** at `/admin` from character
selection to review audit history and manage accounts. See
[staff roles](HOSTING.md#staff-roles).

You start wearing a cloak, shirt, pants and boots. Press **I** and click
an equipped item to move it to your backpack. Removing the shirt and pants
reveals a white undershirt and briefs. Each item keeps its color when you
give it to another player.

One character per account can be in the world at a time. Entering from
another tab ends the previous connection. Use a private window and a
second account for multiplayer.

| Action | Controls |
| --- | --- |
| Walk | Click or tap open ground, WASD or arrow keys |
| Approach a closed door | Click the building or choose a destination on the map |
| Open or close | Double-click the building or type `/door` nearby |
| Enter or leave | Click a visible floor tile, click the open doorway or walk through |
| Change floors | Click the stairs, use Upstairs or Downstairs, or type `/stairs` |
| Identify a resident | Hover over the resident or focus their name with Tab |
| Talk to a resident | Click or tap the resident, or press Enter on their name |
| Inventory | Press I to open or close the backpack, including from crafting or stats |
| Character | Press C, click your name or double-click your character. Switch between Inventory and Stats & Skills with the tabs |
| Craft | Click a workstation to walk up and open its recipes. Press K to browse. Moving closes crafting |
| Place a campfire | Select a kit in the backpack, then click open ground beside you. Escape or right-click cancels placement |
| Gather | Click wheat to reap it. Equip sheep shears and click a sheep to shear it |
| Mine | Equip a pickaxe and double-click a mountain |
| Hunt | Double-click a deer, bear or sheep. Unequip shears before hunting sheep. Move to break off the attack |
| Skin | Equip a skinning knife, axe or sword and double-click the carcass |
| Trade | Click a shopkeeper to open the store |
| Share items | Open the backpack and choose Give or Drop |
| Open the bank | Click the teller counter within sight, including through an open door |
| Recover gear and coins | Open the map (M) and select your cairn |
| Pick up an axe | Double-click it, drag it to the backpack or type `/pickup` |
| Equip or stow | Click gear or drag it between the backpack and paper doll |
| Chop | With an axe equipped, double-click a tree or type `/chop` |
| Run | Hold Shift while moving or selecting a destination |
| Follow the pointer | Hold the right mouse button and move farther away to run |
| Keep moving | Left-click while holding right. Right-click or Escape stops |
| World map | Press M. Choose Landmarks, Workshops or Resources and select a destination to walk there |
| Settings, volume and help | Press Escape or right-click the minimap |
| Hide or show the journal | Click the quill. Use the arrow to expand the history |
| Speak or enter a command | Enter for speech or / for commands. Up and down recall history. Type `/help` for commands |

Brackets mark a walking destination. A hollow brass diamond marks the target
of an action as you approach. It fills when work begins and disappears when
the action ends. Keyboard movement and right-click movement have no marker.

The game camera and minimap use a fixed scale for each window size.
Right-click a window to dismiss it. Escape cancels the active action or closes
the current window before opening Settings.

### First expedition

1. Press **I** and equip the copper axe from your backpack. Double-click
   a tree for each chop until it falls. Press **K** to craft a **Wooden spear**
   and equip it from the backpack with **I**.
2. Kill a deer, equip the skinning knife and double-click its carcass to
   skin it. Click a tannery and choose **Leather**. **Hardened Leather**
   requires 30 Leatherworking and costs one bark per hide.
   Buy sheep shears for six coins or forge them from one copper ingot at
   an anvil. Equip them and click a sheep, or hunt and skin an unshorn
   sheep. At the loom, make yarn from wool. At 10 Tailoring you can
   twist yarn into thread. Use the leatherworking bench in the same tanning house
   for straps and armor. Choose **One** or **All** beside a leather stack.
   Each piece uses leather from one species.
3. Roast two cuts of meat at a hearth, oven, fireplace or campfire.
   To light your own fire, make a kit from one log and place it outdoors.
   Anyone can click the fire to roast meat or make charcoal. The fire
   lasts 15 minutes or until the server restarts.
4. For a shield, cut one ordinary leather into two straps and saw logs
   into boards. Shields require 30 Carpentry. At 10 Carpentry, make a
   handle from a board. Char a log at the hearth, then smelt ore and
   forge a replacement axe at the anvil with 15 Blacksmithing.
5. Sell three logs to a trader for six coins and buy a pickaxe. Equip it
   and double-click a mountain face for each attempt to mine copper.
   At 20 Blacksmithing, forge another pickaxe with an ingot and a handle.

Select a material in the backpack to see recipes that use it. Hides and
leather stack by species and treatment. Equipment previews show Standard
stats. Each finished piece gets its own grade. Recipes appear when you
reach their minimum skill. Success chance rises from 50% at the minimum
to 100% at the training ceiling. **One** attempts the recipe once.
**All** repeats the selection while supplies last. Each failure consumes
one attempt’s materials. Press **Escape** to stop and keep completed items.

Each account shares one 25-slot box and a separate coin balance at all
banks. Drag items to an empty slot to keep stacks separate or onto a
matching stack to merge them. Hold **Shift** to choose a quantity.
Double-click or press **Enter** to transfer a full stack. Use **Space**
to select an item, then move to a destination and press **Enter**.
Combat or losing sight of the teller closes the box.

On death you keep your skills, attributes and bank deposits. Equipped
items, backpack contents and carried coins stay in a private cairn.
Further losses collect in that same cairn until you reclaim it. Dropped
items are public and disappear after 15 minutes or a server restart.

Inside the tannery, click **Inga the Tanner** to open her store.
She sells deer hides for 15 coins, deer leather for 18 and hardened deer
leather for 22. She also carries bark, thread and straps.

### Leather armor

A helm, gorget, spaulders, cuirass, bracers, gloves, cuisses, greaves
and armored boots cover nine regions. Shirts and pants stay underneath.
A cloak fits over armor. Armored boots replace ordinary boots.

Armor costs add up against Strength. A complete leather set costs 20
and hardened leather costs 30. Mix pieces within your limit. Each set
takes 15 matching leather, 14 thread and six straps. Straps always use
ordinary leather. Standard deer armor has 30 durability and bear armor
has 40. Hardening adds 10 before grading.

The [five equipment grades](docs/craftsmanship.md) affect damage,
protection, tool yield and maximum durability. At Standard grade, plain
leather absorbs 8 damage and hardened leather absorbs 13 on the struck
region. A Standard shield adds 7 anywhere. Wear affects durability only.
On damaging hits, the struck piece and shield each have an independent
15% chance to wear.

### Shared world

Each double-click starts one attempt. Mining and chopping take three
swings. Skinning takes two seconds. Wait for the attempt to finish before
trying again. Moving, changing equipment or pressing Escape cancels work.

- A tree holds three logs. Each successful chop that leaves the tree standing
  has a 1 in 3 chance to yield one bark. The final chop always yields one bark.
  Stumps grow back after an hour. Ground axes return after one minute.
- Each mountain tile holds 8–16 copper ore. An empty tile replenishes in
  10–15 minutes. Try another tile if the journal reports no ore left.
- The killer has 30 seconds of exclusive access to the carcass. It disappears
  after one successful cut or two minutes. Deer give two cuts of meat and
  bears give four, in addition to hides. Sheep give two cuts of meat and
  two wool if unshorn. A shorn sheep gives only meat.
- Supplies are shared. Restarting the server clears carcasses and restores
  resources. Wheat and fleece regrow after 30 seconds.

Mining, chopping and skinning use Mining, Carpentry and Leatherworking
respectively. At 0.0, half of attempts succeed. At 100.0, every valid
attempt succeeds. A success gives one or two ore, logs or hides, limited
by what remains. With Standard tools, the chance of two rises from 10% to 90%.
A failed attempt leaves the resource intact.

Walking takes eight ticks (400 ms) per tile and running takes four (200 ms).
The server handles movement, paths and collision. Visibility and targeting
extend one tile past each camera edge, subject to floor visibility. You
still need to approach a target to strike, trade or pick up items.
`find axe` can locate an axe beyond sight. Field recipes work anywhere.
Other recipes require an adjacent workstation or heat source.
Speech and emotes reach 15 tiles on the same floor. Each diagonal counts
as one tile. Closed doors block sound across the threshold. Use `/global`
for world chat and `/who` to check who is online. Logins and logouts are silent.
Try `look`, `directions`, `go 83 76`, `who`, `skills`, `score`, `recall`
or `help`. Recall returns you to spawn outside combat. Residents offer
directions outside the buildings.

Cabins have a 3×3 interior. The bank and clinic have 5×5 interiors.
The general store and town hall have 7×7 interiors. The inn, bakery,
forge, joinery, weaving hall and tannery have 9×9 interiors. The inn
and general store have stairs to an upper floor. Stand directly outside an
open door to see in. Click a floor tile to walk there. The room stays visible
while you're inside. Outside, stepping away from the doorway or closing
the door restores the roof. Players share door positions and can use
`open`, `close` or `door` within one tile of the doorway. Step clear before
closing a door. Doors start closed after a server or playtest restart.

The Great Hall has a ground-floor assembly hall and an upstairs council
chamber. Each has a 13×13 interior with space reserved for furniture and
stairs. You can walk the stairs manually, or type `up` or `down` to walk
to the other landing. Your character returns to the same floor when you
sign back in.

### Training

Press **C** and open **Stats & Skills**. **Raise** allows gains and is
the default. **Lock** holds a value fixed. **Lower** releases points only
when another value in the same pool needs room at the combined limit.
Strength cannot drop below the cost of equipped armor.

Each challenging success can raise a skill by 0.1. The chance falls
linearly from 75% at 0.0 to 5% at 100.0. Below 20.0, completed failures
get half that chance. Canceled or blocked actions never train you.

The [skill catalog](data/skills.json) groups all 24 skills and lists their
primary and secondary stats. The current world supports these activities.

| Skill | What trains it |
| --- | --- |
| Melee | Hits with a weapon |
| Wrestling | Unarmed hits |
| Tactics | Both armed and unarmed hits |
| Parrying | Taking a hit with a shield equipped |
| Healing | Making and using bandages |
| Mining | Extracting copper ore, up to 60 |
| Blacksmithing | Smelting ore and forging metal goods |
| Carpentry | Chopping trees, working wood and making charcoal |
| Cooking | Reaping wheat, milling, baking, preparing food and making campfire kits |
| Leatherworking | Skinning, tanning, making straps and sewing armor |
| Tailoring | Shearing sheep, spinning yarn, twisting thread and weaving cloth |

Chopping, reaping, skinning and shearing train the associated profession
up to 20.0. After that, gathering still works and the full profession
rank affects wood and hide yields. Continue training at the workshop.
Sheep, deer and bears teach combat up to 25, 45 and 80 respectively.
The remaining skills have no training activities yet.

Only skills set to Raise can train stats. Each successful gain roll,
including one blocked by a skill cap, has a 5% chance to add a stat point.
A skill favors its primary stat 75% of the time and its secondary stat
25%. If only one is set to Raise, it receives all rolls. A stat at 100
set to Raise still takes its share. Tasks below your skill no longer
train stats, except that master-level activities still qualify at 100.

## Files and runtime

- [Crafting](data/crafting.json) defines items, materials, associated skills
  and workshop requirements. [Market prices](data/market.json) define
  merchant offers. [Clothing](data/clothing.json) lists dyes in display
  order. Each dye has a stable ID per garment. Assign the next unused
  ID for each garment when adding a dye. Rebuild both server and client
  after editing these files.
- [data/world.json](data/world.json) contains the name, spawn,
  terrain rows and object placements. Coordinates are zero-based. X increases
  east across each row and Z increases south down the rows. Terrain uses
  `g` grass, `d` dirt, `s` sand, `p` paving, `w` water and `m` mountain.
  Object coordinates mark footprint centers. Optional `facing` runs from
  0 through 3 for south, east, north and west.
- Optional `heights[z][x]` stores elevations at tile corners. A map of
  width W and depth D needs D + 1 rows of W + 1 values. The northwest
  corner of tile (0, 0) is at world coordinates (−0.5, −0.5). Heights
  range from −6 to 12 in hundredths of a tile. Each tile splits along
  its northeast–southwest diagonal. Omit the grid for flat terrain.
- Optional `axes` entries use distinct open tiles (`x`, `z`).
- Optional `arrival` and each spawn group's `area` and `range` use
  northwest tile coordinates and dimensions (`x`, `z`, `w`, `h`).
  Entries in `spawns` also specify `kind`, `name` and `count`. Each
  villager has a group of one. Animal groups can contain 1–12 animals.
- Optional `joins` entries use the grid intersection at the northwest corner
  of tile (`x`, `z`) and a `mode` of `nw-se`, `ne-sw` or `square`. The editor
  drops invalid joins after terrain changes or cropping. The server uses
  these choices for diagonal steps beside water.
- Set `REKINDLEMUD_WORLD` to use another map file in either process.
  Both the editor and server reject unknown map fields, including
  `description`.
  Renaming a map or blocking a saved position sends the character back
  to spawn. Moving spawn alone preserves valid saved positions.
- `REKINDLEMUD_DATA` defaults to `saves/kestrel-vale-staff`. SQLite stores
  accounts, bank deposits, appearance,
  position, backpack, equipment, coins, attributes,
  skills, training settings and any
  unrecovered cairn in [relational tables](migrations/001_initial.sql)
  in `world.sqlite3`. The running world owns gameplay state. The storage
  worker commits affected characters together and writes only positions
  for movement checkpoints. See the [save baseline](HOSTING.md#save-baseline)
  before switching releases. Local builds use `target/debug/rekindlemud`.
  Use one server per save directory. `REKINDLEMUD_LISTEN` defaults to
  `127.0.0.1:4000`.
- The server saves movement every 30 seconds for characters that moved.
  Other character changes, disconnects and orderly shutdowns queue the
  latest state immediately. After a crash, a character can return to an
  earlier position.
- Hosted servers set `REKINDLEMUD_REQUIRE_SAVE=1`. Use `--init-save` once
  for a new world. Startup stops on missing or invalid saves. `/healthz`
  checks that the storage worker can read the account and character tables.
- The game needs the server binary, the built `dist/` directory and the map
  file. Keep the editor local. The login illustration and its generation
  prompt are in [art/title.md](art/title.md).

## Development

- `make build` builds the Rust server and static game client.
- `make bots` launches a [local multiplayer simulation](tools/bots/README.md) with a disposable save.
- `npm run dev` runs the game client with a proxy to the server on port 4000.
- `make test` checks formatting, Clippy, TypeScript and unit tests.
- `make -j4 check test-web network` runs the parallel CI checks locally.
  The sandbox runs the debug server at ten times normal speed. Use
  `uv run tests/sandbox.py` after `make server` for real-time gameplay.
- The project owner uses `make deploy` to deploy the verified main commit.
  Independent operators can [package and host the game](HOSTING.md).
- `make qa` adds 12-player network tests, crafting, trading, combat,
  recovery, desktop and mobile playtests, editor Game mode, autosave,
  camera stability and unsupported browser checks.
  It needs uv and a WebGPU-capable Google Chrome or Playwright Chromium.
  Tests edit temporary files and write screenshots to `.local/qa`.

### Profile camera stutter

In the game or editor Game mode, enter `/perf start` while movement is
smooth and start walking immediately. Walk the same route again when
movement degrades. Enter `/perf` for FPS and 95th percentile frame intervals
over the last five seconds. **Moving camera** reports the last five seconds
of camera motion separately, excluding time spent standing still.
Use `/perf save` to download JSON while recording continues. Use
`/perf stop` to discard the recording. These commands stay in the browser.

The file retains the first 600 frames and up to 7,200 subsequent frames,
keeping the most recent ones. A gap in frame indices marks discarded data.
Compare moving frames with similar draw counts and canvas dimensions.

- `frameMs` measures time between game frames. `maxRafGapMs` measures the
  largest browser animation timestamp gap between them. `skipped` counts
  callbacks the game skipped under its active or idle rate limit.
- `cpuMs` covers input, animation, rendering submission and HUD work.
  `cameraStep` measures camera travel in world units.
- `queueMs` samples WebGPU queue completion about once a second without
  blocking rendering. It includes callback scheduling delay. Unsampled
  frames have a null value.
- Geometry and texture counts track renderer resources. They do not
  measure memory in bytes.

## Contributing

The maintainer sets the roadmap and accepts contributions case by case.
Use [GitHub Issues](https://github.com/karl-mcclendon/rekindlemud/issues)
to report bugs or suggest features. Please
[discuss proposed changes](CONTRIBUTING.md#propose-a-change) before
starting work. Documentation corrections can go straight to a pull request.

## License

The [Apache License, Version 2.0](LICENSE) covers the server, client,
map editor, documentation, original artwork and game data, including
[Kestrel Vale](data/world.json). You can run a paid server, offer in-game
purchases or build and sell a separate game without publishing your changes.

When redistributing the game or a derivative, include the license and
clearly mark files you changed. Keep applicable notices in the source
and preserve the relevant attribution from [NOTICE](NOTICE).

You can credit RekindleMUD as the source of your work. The license does
not grant trademark rights to use the RekindleMUD name or
[logo](web/public/mark.svg) as your own brand.

Third-party components retain their own licenses. The web build includes
`LICENSE.txt` and `NOTICE.txt` alongside the
[Three.js MIT license](web/public/Three-LICENSE.txt) and the SIL Open Font
Licenses for [Cinzel](web/public/Cinzel-OFL.txt) and
[IBM Plex Mono](web/public/Plex-OFL.txt).
