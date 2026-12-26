# Equipment quality

Recipes show Standard stats. When a craft succeeds, each finished weapon,
shield, tool or armor piece receives one grade. Starter gear and purchases
are Standard. The [catalog](../data/crafting.json) defines the multipliers
and base combat values.

| Grade | Effectiveness | Sword damage | Leather armor | Hardened armor | Shield | Sword durability |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Shoddy | 60% | 11 | 5 | 8 | 4 | 24 |
| Poor | 80% | 14 | 6 | 10 | 6 | 32 |
| Standard | 100% | 18 | 8 | 13 | 7 | 40 |
| Exceptional | 110% | 20 | 9 | 14 | 8 | 44 |
| Masterwork | 120% | 22 | 10 | 16 | 8 | 48 |

Multiply each base value once and round to the nearest integer, with
halves rounded up. Add character damage bonuses after grading the weapon.
Grade the struck armor and shield separately. Strength costs, attack
speed and reach stay fixed. Wear reduces condition and eventually maximum
durability. Grade stays fixed through wear, transfers, death and storage.

## Crafting

The recipe minimum and training ceiling determine the chance of success.
Failures consume materials. A successful craft rolls separately for grade.
The initial distribution shifts with skill across that same range.

| Recipe success chance | Shoddy | Poor | Standard | Exceptional | Masterwork |
| --- | ---: | ---: | ---: | ---: | ---: |
| 50% at minimum | 20% | 40% | 40% | 0% | 0% |
| 75% halfway | 10% | 20% | 50% | 15% | 5% |
| 100% at ceiling | 0% | 0% | 60% | 30% | 10% |

Each attempt in a batch uses the skill at the start of that attempt.
Hides and leather stack by species and treatment. Tanning preserves species.
A batch draws from one selected stack. Straps are interchangeable.

## Materials and tools

Standard armor starts with 30 durability for deer or 40 for bear.
Hardening adds 10 before applying the grade. Spears and shields start
at 20, copper weapons and tools at 40.

Mining, chopping and skinning apply the tool multiplier to the chance of
a second ore, log or hide, capped at 100%. Success and training chances
stay unchanged. Shears scale the usual two wool. A fractional remainder
gives a proportional chance of one extra wool. Exceptional shears produce
two wool with a 20% chance of a third.
