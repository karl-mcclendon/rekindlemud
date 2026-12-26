# Bear hunt · 2026-12-25

Qabot killed a lone bear near 323,207 with **7 of 116 HP left**. This was the
first bear attempt after the upgrades. The [previous run](playtest.md) ended
in defeat. Both runs used the normal local server and the same player account.
No staff commands, boosted rates or save edits were used for the hunt.

## Progression

- Gathered one log and crafted a Standard spear. Base damage rose from 10 to
  13. At 14 Strength it dealt 14 damage per hit.
- Hunted ten deer, one wolf and two boars. Sold meat and straps to the tanner
  for supplies. Skinning, tanning and cutting straps raised Leatherworking
  from 1.5 to 5.0, unlocking bracers.
- Tanned one of two boar hides. The wolf hide and the first bracer attempt
  with boar leather failed. Deer leather produced Poor bracers with 6 armor.
  Kept the Poor gorget from the previous hunt.

## Combat log

| Opponent | HP | Qabot strikes to kill | Damage received per fight |
| --- | ---: | ---: | ---: |
| Deer | 18 | 2 | 0 |
| Wolf | 34 | 3 | 9 |
| Boar | 50 | 4 | 32 in each of two fights |
| Bear | 84 | 6 | 108 |

The bear struck first. Qabot had 115 HP at contact. Three hits to the torso and
one to the head dealt 27 each. Neither the neck nor the forearms were hit.
The new spear reduced the number of strikes needed. Increased health let
Qabot survive the fourth hit. This fight does not measure armor effectiveness.

Skinned the bear for one hide and four raw meat. Recalled, bought two bandages
and rested in town. Reconnected after the hunt and verified the bear hide and
equipment persisted. Finished at 192,192 with 116 HP, 112 stamina and 18 coins.

## New player safety

Four solitary wolves and four solitary boars patrol separate parts of the
valley. They retaliate against the player who hits them. The live encounters
started with a three-second pause and no incoming damage. Automated tests
also check an adjacent uninvolved player and a retreating attacker.

The first trip from the tannery to the southern wolf marker at 214,257 timed
out after 90 seconds. A later approach from the deer grounds succeeded. All
eight marker centers passed a terrain reachability check. The timeout's cause
is unresolved.

Separately, editor Game mode with the starter axe took four hits to kill a
wolf and six to kill a boar. The character took 18 and 48 damage respectively.
These are single encounters, not estimates of average damage.
