# Kestrel Vale playtest · 2026-12-25

Played on the normal local server at game revision `48d1232` with the pending
doorway and crafting changes in the working tree. Qabot started at 192,192 with
all 24 skills at zero, one axe, one knife and no coins. Normal speed, no staff
commands or save edits. One character, several reconnects.

## Findings

1. **The starter axe covers the entire deer hunt.** At 13 Strength the Poor
   spear hit for 11 and the Standard axe for 10. Both killed an 18 HP deer in
   two strikes. The axe also skinned it on the second try. The spear has extra
   reach. Compare chase time and damage taken before changing weapon balance.
2. **The gorget request worked locally.** Two attempts with hand-tanned
   leather consumed materials without producing an item. A third attempt with
   purchased leather produced an equippable Poor gorget. No “Unknown action”
   response. These three rolls give no evidence of a material-source bonus.
   If the error recurs, capture the browser's outgoing action and the running
   client and server revisions.
3. **Automatic retaliation interrupted recovery.** After dying to a bear,
   Qabot fought barehanded on two return trips and died both times. The bot now
   suppresses retaliation while a cairn exists. On the successful trip with
   retaliation off, the bear was four tiles away at pickup and did not growl.
   Its position changed between trips, so safe recovery remains unproven.
   Equipment and clothing returned to the pack and required re-equipping.

## What happened

| Activity | Observed result |
| --- | --- |
| Woodcutting | First eight attempts yielded five logs and two bark. Four failed. Carpentry rose to 0.6, including a gain on failure. |
| Field crafting | First log became a Poor spear. Carpentry reached 0.7. |
| Hunting | Nine deer killed and skinned, eight with the spear as the hunting weapon and one with the axe. Eleven hides and 18 raw meat total. No damage taken from deer. |
| Tannery | Five hides produced two leather and three failed attempts. Selling six meat and three logs funded three thread. Selling eight more meat and two bark funded the 18-coin leather purchase. |
| Equipment | At 0.9 Leatherworking the server rejected the helm with a 15-skill requirement. The successful gorget had 6 armor and 24/24 durability. |
| Bear | The growl triggered retaliation. Five spear strikes took the bear from 84 to 34 HP. Four 27-damage hits killed Qabot. None struck the protected neck. Revived at 173,211. Cairn at 203,313. |
| Campfire | First kit failed. Another log produced a kit. Lit a fire at 175,254. Two cooking attempts used four meat, yielding two roast meat and one failure. |
| Banking | Deposited and withdrew two deer hides twice. Six hides remained in the pack, none in the bank. |

## Doorway checks

- Opening the tannery stopped Qabot outside at 235,247 with no movement goal.
  Moving to 234,243 landed there. The rack at 233,240 and bench at 237,240
  both opened from adjacent tiles.
- The bank opened from 181,156. The teller at 181,151 accepted a deposit.
  Walking to 181,158 closed the box and the teller rejected access. Walking to
  182,154 landed on that tile and restored access. Closing the door from the
  entrance closed the box.

These checks exercise server actions and the web client's state decoding.
Browser double-clicks, recipe visibility, lighting and cutaways remain unverified.
The bot uses the client camera bounds because the network stream also includes
animals outside targeting range.

## Resume

Qabot is back at 192,192 with full health and stamina, the spear and gorget
equipped, six deer hides and two roast meat. Strength 13, Dexterity 12,
Intelligence 10. Tactics 2.3, Melee 2.0, Leatherworking 1.5, Wrestling 0.9,
Carpentry 0.7 and Cooking 0.2. This run is too short to estimate time to mastery.

[Run the bot](README.md)
