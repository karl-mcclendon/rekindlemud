# QA console playtest

Continued the [bear hunt](bear-hunt.md) character on the normal local server.
Used interactive commands, a piped sequence and the TypeScript deer hunt.
No staff commands or save edits. These are observations from one character
with a Standard spear and two pieces of armor.

## Combat

| Target | Kills | Damage taken per fight | Hides recovered |
| --- | ---: | --- | ---: |
| Wolf | 3 | 3, 9, 9 | 5 |
| Boar | 3 | 26, 26, 32 | 3 |
| Deer | 1 | 0 | 1 |

No deaths. The spear dealt 14 damage. A wolf hit on armored forearms cost
3 HP. The same attack on the torso cost 9. A boar hit twice for 16 each
on the unarmored torso. The character regenerated 2 HP during that command,
so comparing starting and ending HP understated damage by 2.

At 91 HP the bot declined a bear hunt with an estimate of 108 incoming
damage and 48 stamina. A bandage restored full health. Manual retreat
returned the character to spawn. Automatic emergency healing and retreat
were tested with simulated server messages. No emergency occurred in play.

## Production and trade

- Tanned two wolf hides into one leather. Crafted and equipped a Poor wolf
  gorget. It provided the same 6 armor as the Poor deer gorget with 26
  maximum durability instead of 24. A helm required 15 Leatherworking.
- Sold five raw meat for 10 coins, enough to replace one bandage. Cooking
  consumed eight raw meat across four attempts. Two succeeded, yielding
  four portions.
- Bought a pickaxe for 6 coins. Mined two copper ore in four attempts.
  Three consecutive charcoal failures consumed all three logs. The bot
  caught the missing charcoal before traveling to the anvil.
- The retry took 14 chops for five logs in 39 seconds. Five charcoal
  attempts produced six charcoal, including two failed attempts. Smelting
  consumed two ore and one charcoal for one copper ingot. The retry took
  61 seconds including travel and recall.

Melee rose from 4.8 to 6.6, Tactics from 4.9 to 6.7, Leatherworking from
5.0 to 5.8 and Carpentry from 0.9 to 2.6. Mining and Blacksmithing each
reached 0.1. Qabot ended at spawn with 116/116 HP, 12 coins and 8/20
spear durability.

## Findings

- A clock jump interrupted skinning after the first boar kill. The bot
  now counts timer intervals and isolates each timeout. The remaining
  hunts completed through skinning and re-equipping the spear.
- Stopping immediately could leave a route running. Verified that an
  immediate stop now leaves the character at the starting tile.
- A concurrent screenshot inherited skill gains from gathering. Read-only
  commands now report no changes. The log records damage independently of
  regeneration and reports failed crafting attempts separately from output.
- In the 1440×900 inventory capture, the Inventory tab overlaps the Main
  Hand label. The equipped wolf gorget and deer bracers both read
  `Plain · 1` in their slots. The text readout distinguishes species,
  grade, armor and durability. The game UI was unchanged in this pass.
