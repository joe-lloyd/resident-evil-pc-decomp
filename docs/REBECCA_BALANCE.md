# Supply budget for Rebecca's day

This counts room pickups, not her starting 15 loaded rounds, and not
carry-over from the previous act. She starts with no spare handgun rounds.
Enemy counts are the spawn totals in day/foes.ts and the hand-written rooms.
`tools/rebecca/plan/storyboard.test.ts` holds this table to the game: change
the supplies or the enemies, and the test says which number moved.

| Act | Enemies | Larger, always there | Larger, brought by a step | Handgun rounds | Green herbs | Blue herbs | Red herbs | Sprays |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 8 | 1 | 0 | 30 | 1 | 1 | 0 | 1 |
| 2 | 46 | 18 | 10 | 165 | 10 | 4 | 2 | 2 |
| 3 | 13 | 5 | 2 | 30 | 3 | 1 | 1 | 1 |
| 4 | 1 | 1 | 0 | 5 | 1 | 0 | 0 | 0 |

Act 1's 30 rounds are the 15 loaded in her Beretta and the booth's clip.
"Larger" is every enemy but the crows and the adders, which she can mostly
avoid.

## What the engine takes (24 December 2026)

The budgets below were set without knowing what a kill costs. The engine
says (`Zombie.cpp`, `Cerberus.cpp`, `WebSpinner.cpp`, `WeaponDamage.cpp`):

| | Health | A pistol hit | Hits to kill | A hit on her, of her 88 |
| --- | --- | --- | --- | --- |
| Zombie | 18 to 99, mostly 38 to 79 | 9 | 6.8 on average, 4 to 10 | 10 every 19 frames of a bite: 20 to 40, less if she struggles |
| Cerberus | 59 to 122 | 20 | 5.6 | 12 |
| Web spinner | 89 to 119 | 20 | 5.2 | 10, and venom |
| Adder | 10 to 52 | | | 6, and venom |

On the route of the filmed day (23 December) she meets 29 larger enemies,
180 hits' worth, and had 125 rounds for them, the mast's optional clip apart.
Six stood before the first clip, 33 hits' worth against 15 rounds. Six clips
were added: the booth, the quarry office, the woods, the camp gate, the depot
and the junction. The camp yard and the mess hall have no memory left for a
pickup's model beside their loggers'.

A quarter of the adders' bites and of the spinners' venom poisons her: 2
health every four seconds, down to 1, until it is cured. Only a blue herb
cures it, alone or mixed, and the day had none. It has six: the platform,
past the bridge's snakes; the depot; the generator hut, between the washout's
and the line track's; the mine office and the junction, before and after the
spiders; and the lodge, by the creek's. Five green herbs and a red one went
to the woods, the tower's foot, the camp gate, the sawmill, the gallery and
the workshop.

Played through 6,000 to 8,000 times on paper, on that route:

| | Before | Now |
| --- | --- | --- |
| Out of rounds at some point: hits four in five, walks round a quarter | every day | 15% of days |
| The same, never missing, killing everything | every day | 7% |
| Health lost to venom in a day | 60 to 160 | under 15 |
| Dies at least once: bitten by one zombie in four | 64% | 4% |
| Dies at least once: bitten by three zombies in five | 98% | 53% |

This is arithmetic on one route, with guesses for how often she is bitten.
Whether it is tense but fair is still for a person to say.

## The pistol, and a shotgun day (22 December 2026)

The shells below are counted with the clips added on 24 December.

Joe settled her weapons: the Beretta and the knife, from the ridge to the
save room. The shotgun the summit held since 19 December is gone, with its
shells in Bravo's helicopter, and so is the scene in the crawl where she left
her pack behind. The summit keeps its clip, spray and herb.

Finishing the day unlocks a second way to play it. OPTIONS > BONUS then has
SHOTGUN, switched off until the player wants it. With it on, a new
game puts the shotgun in her hands, loaded with seven shells, in place of the
Beretta (`src/game/Bonus.cpp`), and raises `FG_COMMON` 129. Every room then
lays shells where its rounds would lie, under the same item flag
(`day/supplies.ts`): seven for a clip, three for the cellar's five loose
rounds. A save keeps the kind of day it was started as.

| Act | Larger, always there | Shells | Shells for each |
| --- | --- | --- | --- |
| 1 | 1 | 14 | 14 |
| 2 | 18 | 77 | 4.3 |
| 3 | 5 | 14 | 2.8 |
| 4 | 1 | 3 | 3 |

Whether that is fair has not been played by a person. Her shotgun art in her
hands is arms.ts's.

## After the puzzle climb (December 2026)

The climb brought enemies with a step, so the way back is not the way she
came: two loggers into the camp yard when the cutters crack the workshop's
padlock, two into the mess hall at the bell, one each to the sawmill and the
flume when the mill runs, a dog to the washout with the generator and one to
the mine entrance after the crank, two spinners into the drained tunnel, and
two dogs into the back garden down the coal chute. Some belong to the other
ways (the cutters or the key, the bell, the crank or the dynamite, the chute
or the hoist), so no run meets all of them. It also put 15 handgun rounds in
the foreman's safe.

As of that climb, act 2's eighteen larger enemies that are always there had
5.0 rounds each, up from 4.17. Counting every one a step can bring, it is 3.2. The
supplies are left as they are: the steps' enemies are the price of the way
back and of the other ways, and a player who returns through those rooms is
meant to feel it.

The harness cannot settle this. It plays with god mode and aims badly at
dogs: in the measured run of 2026-12-15 it fired only 4 of its 14 rounds at
the woods' two Cerberus and took 3,156 damage that god mode gave back
(`hurt` in the test mode's state). Whether 15 rounds carry a player through
act 1 and the woods, and whether act 2 is tense but fair, is for a human
playthrough.

## The October budget

Act 2 has eleven zombies, four dogs and three spinners. Those eighteen
larger enemies get a budget of 4.17 new rounds each, up from 3.33. The
other eighteen enemies are twelve crows and six adders. They are intended
to be avoided when possible. This is a pickup budget, not a promise that
every larger enemy must be killed or takes the same number of hits.

The only extra clip is at the optional mast detour, together with its
planned first aid spray. It rewards taking the lift and exploring the
summit. A green herb in Hal's cottage gives one more chance to heal before
entering the mine. There are no extra caches to recover from a gallery loss.

The cellar's clip becomes five loose handgun rounds for its one zombie.
The optional wine-store spray becomes one green herb and its plan step
says so. The final approach stays sparse.

None of this balance has been played. Route choice, aim, damage taken,
the number of enemies she can safely avoid, and rounds left at the final
loss still need an in-game pass.

## Act 1 after the ridge review

Rebecca starts with the Beretta loaded with 15 rounds and the knife. There
are no handgun pickups in act 1. The total falls from 30 to 15 rounds;
no other room supplies change.

Act 1 has eight spawns: two crows on the trail, one Cerberus in the yard,
three adders at the bridge, and two crows at the platform. That is 1.875
rounds per spawn. If she avoids all four crows and three adders, she has
15 rounds for the yard dog. The woods and den dogs belong to act 2.
The cabin has one first aid spray; the booth has one green herb. Neither
adds ammunition.

This is a tight avoidance budget. The source tables do not give enemy HP
or hit counts, so they cannot establish that 15 rounds are enough for every
encounter. The ridge recording checks the starting kit and the exit;
it does not test act 1 combat. A route test with normal damage is still
needed to judge ammunition sufficiency. No supplies have been rebalanced.
