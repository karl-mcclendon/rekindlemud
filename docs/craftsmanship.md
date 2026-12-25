# Game design — Craftsmanship

A grade describes how well an item was made. Durability describes how much
wear it can take. A worn Flawless helm remains Flawless, even at 0/1.

## Universal quality ladder

Every quality-bearing item uses these inclusive ranges. The
[crafting catalog](../data/crafting.json) defines the thresholds, skill
curves and base protection. The server, client and tannery prototype
read the same catalog. Tests compare this table with all 200 scores.

| Quality | Grade |
| ---: | --- |
| 1–5% | Unrecognizable |
| 6–10% | Junk |
| 11–15% | Shoddy |
| 16–25% | Poor |
| 26–35% | Crude |
| 36–45% | Common |
| 46–60% | Good |
| 61–70% | Fine |
| 71–80% | Superior |
| 81–90% | Excellent |
| 91–99% | Pristine |
| 100% | Flawless |
| 101–110% | Exceptional |
| 111–125% | Peerless |
| 126–140% | Masterwork |
| 141–150% | Magnificent |
| 151–165% | Heroic |
| 166–175% | Legendary |
| 176–190% | Mythic |
| 191–200% | Transcendent |

**Flawless is the 100% baseline.** Apply the whole quality percentage to
positive equipment effects, then round down. Strength costs, penalties,
durability and material identity stay fixed. Any species can reach 200%.

## From animal to armor

Start with 100% potential. On success, each worker applies their skill
before the advancement roll. Gathering failures leave the carcass intact.
Crafting failures consume materials and produce nothing. The table shows
quality at each skill level, independent of recipe requirements and the
training ceilings of available activities.

| Stage | Skill 0 | Skill 50 | Skill 90 | Skill 100 |
| --- | ---: | ---: | ---: | ---: |
| Skinning | 60% | 80% | 100% | 100% + 33⅓ points |
| Tanning | 80% | 100% | 100% | 100% + 33⅓ points |
| Leatherworking | 50% | 75% | 100% | 100% + 33⅓ points |

1. Multiply incoming quality by the retention percentage. Interpolate
   linearly between the skill breakpoints through 90.
2. Above 90, add one third of a percentage point per tenth of skill.
   Each profession can add 33⅓ points. The next worker receives the
   result, including any mastery bonus.
3. Keep whole thirds of a point, rounding down after each stage. Clamp
   to 1–200%. Round down to whole percentages for grades and stats.
   Three grandmasters reach exactly 200%.

| Skill at all three stages | Hide | Leather | Armor | Plain / hardened protection |
| ---: | ---: | ---: | --- | ---: |
| 0 | 60% | 48% | Poor, 24% | 1 / 3 |
| 50 | 80% | 80% | Good, 60% | 4 / 7 |
| 90 | 100% | 100% | Flawless, 100% | 8 / 13 |
| 100 | 133⅓% | 166⅔% | Transcendent, 200% | 16 / 26 |

## Stacks and recipes

- Hides and leather stack by species, treatment and grade. Preserve each
  unit's actual craftsmanship and durability within the stack.
- Use one species and the treatment the recipe requires. Before applying
  Leatherworking, average the selected scores by quantity, rounding down
  to whole thirds. Average durability separately. **All** repeats the
  chosen quantities while the exact mix is available.
- A cuirass made from two 40% leathers and one 70% leather starts the
  sewing step at 50%. At skill 90 it finishes as Good. If those pieces
  have 24, 24 and 36 durability, the cuirass starts at 28/28.
- A merchant can stock specific scores. Use the same grade labels and
  stacking rules for purchased and gathered goods. Trading, dropping,
  equipping, dying and reloading preserve quality.

## Durability and combat

Deer roll 20–40 natural durability and bears roll 30–50. Skinning retains
60–100% and Tanning multiplies the result by 80–120%, both linear over
skill 0–100. Hardening adds 10 durability after tanning. Round down when
setting the finished piece's starting durability.

Only the struck region applies its armor. Plain leather has 8 base armor
and hardened leather has 13. Add 7 for an equipped shield after scaling
the armor. Damage cannot fall below zero. Wear changes condition only.

Hides, both leather treatments and all 18 leather armor pieces have
craftsmanship today. Other goods, including thread, straps, weapons and
shields, have no quality score. Any future graded goods use this ladder.
