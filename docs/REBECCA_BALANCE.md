# Supply budget for Rebecca's day

This counts room pickups, not her starting 15 loaded rounds, and not
carry-over from the previous act. She starts with no spare handgun rounds.
Enemy counts are the spawn totals in day/foes.ts and the hand-written rooms.
`tools/rebecca/plan/storyboard.test.ts` holds this table to the game: change
the supplies or the enemies, and the test says which number moved.

| Act | Enemies | Larger, always there | Larger, brought by a step | Handgun rounds | Green herbs | Red herbs | Sprays |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 8 | 1 | 0 | 15 | 1 | 0 | 1 |
| 2 | 46 | 18 | 10 | 90 | 5 | 1 | 2 |
| 3 | 13 | 5 | 2 | 30 | 3 | 1 | 1 |
| 4 | 1 | 1 | 0 | 5 | 1 | 0 | 0 |

Act 1's 15 rounds are the ones loaded in her Beretta; it has no handgun
pickups. "Larger" is every enemy but the crows and the adders, which she can
mostly avoid.

## The pistol, and a shotgun day (22 December 2026)

Joe settled her weapons: the Beretta and the knife, from the ridge to the
save room. The shotgun the summit held since 19 December is gone, with its
shells in Bravo's helicopter, and so is the scene in the crawl where she left
her pack behind. The summit keeps its clip, spray and herb.

Finishing the day unlocks a second way to play it. OPTIONS > BONUS then has
REBECCA'S SHOTGUN, switched off until the player wants it. With it on, a new
game puts the shotgun in her hands, loaded with seven shells, in place of the
Beretta (`src/game/Bonus.cpp`), and raises `FG_COMMON` 129. Every room then
lays shells where its rounds would lie, under the same item flag
(`day/supplies.ts`): seven for a clip, three for the cellar's five loose
rounds. A save keeps the kind of day it was started as.

| Act | Larger, always there | Shells | Shells for each |
| --- | --- | --- | --- |
| 1 | 1 | 7 | 7 |
| 2 | 18 | 42 | 2.3 |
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

Act 2's eighteen larger enemies that are always there now have 5.0 rounds
each, up from 4.17. Counting every one a step can bring, it is 3.2. The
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
