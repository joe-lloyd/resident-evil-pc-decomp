// The cutscenes of her day, most important first. Each is a room, what
// starts it, its people and its beats (day/cutscene.ts); scripts.ts writes
// them into the rooms' scripts. docs/REBECCA_CUTSCENES.md says how to add one.
//
// Positions are game units: a scene's metres times 1700 (blender/reb.py), its
// x and y becoming x and z. Cameras are numbered as the scene's room.camera
// calls are.
import { anim, attack, cut, dash, face, fade, give, gone, happens, herd, line, loose, pack, place, say, scd, shake, wait, walk, run, type Cutscene } from './cutscene.ts';
import { EVENT_FLAGS } from './events.ts';
import { GRABBED } from '../npc/people.ts';
import { LEAVE_GEAR } from './gear.ts';

export const CUTSCENES: readonly Cutscene[] = [
  {
    // The booth (day/booth/scene.py): the wall phone hangs by its cord on the
    // east wall at (4.15, 2.7) m. Camera 1 looks at it from the north-west.
    id: 'cut-phone',
    room: 'booth',
    trigger: { on: 'enter', from: 'platform', check: 'The handset' },
    after: "The handset, back on its hook.\nHal's in the mine. He has the key.\nThe pump needs the generator west of the ranger station.",
    // Once cut-hal (FG_COMMON 119) has run, Hal is dead: no late call, and no line saying he is in the mine.
    lapse: { bank: 'FG_COMMON', flag: 119, after: "The handset, back on its hook. The line's dead." },
    beats: [
      cut(1),
      line('hal', '"Hello? Can anybody hear me?"'),
      face('her', { x: 7140, z: 4590 }),
      say("It's coming from the phone."),
      walk('her', { x: 6260, z: 4590 }),
      face('her', { x: 7140, z: 4590 }),
      say('"Hello? I can hear you."'),
      wait(20),
      line('hal', '"...Who\'s this? You\'re not one of my crew."'),
      say('"Rebecca Chambers, S.T.A.R.S. Who are you?"'),
      line('hal', '"Hal. I run the gondola. I\'m down in the mine."'),
      say('"I need to get off this mountain. Can it run?"'),
      line('hal', '"Take the west road by the ranger station."'),
      line('hal', '"Start the generator there."'),
      line('hal', '"Throw the breakers to power the line."'),
      line('hal', '"Camp 4 has a spare cog. Across the woods."'),
      line('hal', '"F3 blew too. Spares are in the switch house."'),
      line('hal', '"I need that generator for the mine pump."'),
      line('hal', '"I\'ve got the key. Come and find me... I got bit."'),
      wait(30),
      say('"Hal? Hal!"'),
      say("The mine... Past the quarry, east of here."),
    ],
  },
  {
    // The woods (day/woods/scene.py): she comes in from the yard at the west
    // edge. Dana kneels over the drag marks by the flashlight; the drag goes
    // north past the blowdown to the hollow (den), whose way out is at the
    // north edge. Camera 0 looks up the drag from the south-west; 4, from
    // over the old blowdown, has the two of them side by side.
    id: 'cut-partner',
    room: 'woods',
    trigger: { on: 'enter', from: 'yard' },
    cast: [{ who: 'dana', at: { x: 11300, z: 10000, angle: 1024 }, pose: [9, 24] }],
    beats: [
      cut(0),
      say('The drag marks go into the trees. So does the blood.'),
      say("Someone's up ahead, crouched over the marks."),
      walk('her', { x: 9600, z: 10600 }),
      cut(4),
      say('"Hello?"'),
      anim('dana', 0, true),
      face('dana', { x: 9600, z: 10600 }),
      line('dana', '"Don\'t move! ...You\'re not one of them."'),
      line('dana', '"Dana Whitlock, Forest Service. Who are you?"'),
      say('"Rebecca Chambers, S.T.A.R.S. I\'m a medic."'),
      line('dana', '"My partner\'s tracks. The dogs took him."'),
      say('"I was at his cabin. I\'m sorry."'),
      line('dana', '"They dragged him north, into the hollow."'),
      say('"Then I\'m coming with you."'),
      line('dana', '"Stay close. They\'re fast."'),
      walk('dana', { x: 14000, z: 5600 }),
      gone('dana'),
      say("She knows these woods. I'd better keep up."),
    ],
  },
  {
    // The hollow (day/den/scene.py): she comes down from the woods at the
    // south edge. The ranger lies under the lip, his keys by him. Dana is
    // there first, kneeling by him. Camera 0 looks in from the way down, 2
    // from the east bank.
    id: 'cut-den',
    room: 'den',
    trigger: { on: 'enter', from: 'woods' },
    cast: [{ who: 'dana', at: { x: 16000, z: 10600, angle: 1024 }, pose: [9, 24] }],
    beats: [
      cut(0),
      say('The smell hits first. Then the flies.'),
      walk('her', { x: 15200, z: 13600 }),
      line('dana', '"It\'s him."'),
      anim('dana', 0, true),
      face('dana', { x: 15200, z: 13600 }),
      cut(2),
      line('dana', '"His keys. The truck and the fire tower."'),
      give('truck-keys', "No room. I'll leave the keys on his belt."),
      line('dana', '"Bolt cutters in the truck bed. Take them."'),
      say('"Come with me."'),
      line('dana', '"Not yet. I\'m not leaving him like this."'),
    ],
  },
  {
    // The flooded gallery (day/gallery/scene.py), the first time in: she
    // wades down from the junction at the west end, and the floor gives way
    // under the water. She keeps her gear. Camera 0
    // looks in from the foot of the decline; 1, from the far south-east,
    // has her in the water as the floor goes.
    id: 'cut-mine-collapse',
    room: 'gallery',
    trigger: { on: 'enter', from: 'junction' },
    beats: [
      cut(0),
      say("Cold, black water. I can't see the floor."),
      walk('her', { x: 6400, z: 11200 }),
      cut(1),
      shake(true),
      wait(25),
      say("The floor's gone under me!"),
      shake(false),
      say('My foot caught on a rail. I can stand.'),
      say('Someone is still down here. I have to find him.'),
    ],
  },
  {
    // The gallery again: Hal on the ore cart, by its south side. The scene
    // starts as she wades past the half-sunk cart towards him. Camera 3
    // looks back over the cart from the winze, 0 in from the decline.
    id: 'cut-hal',
    room: 'gallery',
    trigger: { on: 'zone', zone: { x0: 8000, z0: 3400, x1: 10000, z1: 10700 } },
    cast: [{ who: 'hal', at: { x: 12300, z: 9400, angle: 2048 }, after: { x: 12300, z: 9400, angle: 2048, pose: [4, 29] } }],
    beats: [
      cut(3),
      line('hal', '"Over here... Don\'t come too close."'),
      walk('her', { x: 10500, z: 9500 }),
      face('hal', { x: 10500, z: 9500 }),
      say('"Hal? I\'m Rebecca. I\'m a medic."'),
      cut(0),
      line('hal', '"Then you know what this bite means."'),
      say('"Let me look at your arm."'),
      line('hal', '"It\'s past that. I can feel it in my blood."'),
      line('hal', '"The drive key. Use it in the booth."'),
      give('op-key', "No room. I'll leave the key on the cart."),
      line('hal', '"Past those boards... A way to the station."'),
      anim('hal', 9),
      say('"Hal!"'),
      anim('hal', 4),
      wait(30),
      say("He's gone. There was nothing I could do."),
    ],
  },
  {
    // Bravo's helicopter (day/crash/scene.py): she comes in from the valley
    // path at the east edge. Kevin is in the pilot's seat, in the scene.
    // Camera 7 looks back down the swath to the helicopter, 3 is close on the
    // cockpit.
    id: 'cut-kevin',
    room: 'crash',
    trigger: { on: 'enter', from: 'valley-path' },
    beats: [
      cut(7),
      say('The helicopter. This is where we came down.'),
      walk('her', { x: 24500, z: 14000 }),
      cut(3),
      wait(30),
      say("Kevin. He's still belted into his seat."),
      say('He flew us out here, and he stayed with her.'),
      say('"I\'m sorry, Kevin. We never came back for you."'),
      wait(30),
    ],
  },
  {
    // The mansion's 1F save room, RE1's own (rooms/ROOM1000.c): she comes up
    // through the hatch at (5200, 5600). Rebecca waits by the item box in
    // Chris's game, at (7280, 3920); she sits down there. Chris comes in by
    // the door from the hall. Camera 0 has the item box and that door;
    // camera 2 is close on the door alone.
    // Her own model cannot sit, so in the dark she gives way to her double
    // (PEOPLE.double), RE1's Rebecca as a person, on the floor with her back
    // to the item box in its sitting pose (EM1023 animation 48, a still:
    // legs out, leaning back on one arm), and she herself is out of sight.
    // She sleeps through the footsteps. While camera 2 holds Chris in the
    // doorway she is on her feet again, and camera 0 finds her up.
    // The scene is both tracker rows, cut-sleep and cut-chris.
    id: 'cut-sleep',
    room: 'save',
    trigger: { on: 'enter', from: 'crawl' },
    cast: [
      { who: 'chris', at: { x: -30000, z: -30000 } },
      { who: 'double', at: { x: -30000, z: -30000 }, pose: [48, 0] },
    ],
    beats: [
      cut(0),
      say('A typewriter. Nothing in here wants me dead.'),
      walk('her', { x: 7100, z: 4200 }),
      face('her', { x: 5200, z: 5600 }),
      say("I can't go on. Not tonight."),
      say("I'll close my eyes. Just for a minute."),
      fade('black'),
      place('her', { x: -30000, z: -30000 }),
      // Her back to the box's front (z 3438), her legs out towards camera 0.
      place('double', { x: 7000, z: 3850, angle: 1024 }),
      wait(30),
      fade('clear'),
      wait(150),
      say('...Footsteps.'),
      place('chris', { x: 3550, z: 2700, angle: 3890 }),
      cut(2),
      line('chris', '"Freeze!"'),
      gone('double'),
      place('her', { x: 7100, z: 4200, angle: 1788 }),
      cut(0),
      walk('chris', { x: 5900, z: 4400 }),
      face('her', { x: 5900, z: 4400 }),
      line('chris', '"...Wait. You\'re S.T.A.R.S.? Bravo team?"'),
      say('"Rebecca Chambers. I\'m the team\'s medic."'),
      line('chris', '"Chris Redfield, Alpha. Where\'s the rest of you?"'),
      say('"I don\'t know. We got separated."'),
      line('chris', '"Stay here. It\'s safe. I\'ll check the house."'),
      walk('chris', { x: 3550, z: 2700 }),
      gone('chris'),
      scd('set(FG_COMMON, 36, 0);  // canon: Chris met Rebecca'),
    ],
  },
  {
    // The gondola station (day/platform/scene.py), back out of the booth once
    // Hal's key has turned: the bullwheel runs. The booth is the only way
    // out to here from the key switch, so she stands at its door. Camera 2,
    // from in front of the booth, has the car, the wheel house and the valley.
    id: 'cut-gondola',
    room: 'platform',
    trigger: { on: 'step', step: 'gondola-runs' },
    beats: [
      place('her', { x: 22355, z: 10710, angle: 3072 }),
      cut(2),
      say("The wheel's turning. The cable's running again."),
      walk('her', { x: 14500, z: 14500 }),
      say('Car 4 is waiting for me. Whatever happened in it.'),
      say("It beats staying up here. I'm going down."),
    ],
  },
  {
    // The car (day/car/scene.py), stepping in from the platform: it lurches
    // off, runs, and stops at the pylon with something on its roof. Camera 1
    // has the clawed door and the valley; 0 the pylon through the south glass.
    id: 'cut-pylon',
    room: 'car',
    trigger: { on: 'enter', from: 'platform' },
    beats: [
      cut(1),
      shake(true),
      say('The car lurches out over the gorge. Here we go.'),
      wait(60),
      shake(false),
      wait(30),
      say("It's stopped. We're hanging over the trees."),
      shake(true),
      wait(8),
      shake(false),
      say('Something just landed on the roof.'),
      cut(0),
      wait(20),
      say("A pylon, right ahead. There's a ladder down it."),
    ],
  },
  {
    // The lookout tower's top (day/tower-top/scene.py), up through the hatch
    // from the stairs. Camera 3, out along the north catwalk, has the smoke
    // in the valley and the mansion far off.
    id: 'cut-tower',
    room: 'tower-top',
    trigger: { on: 'enter', from: 'tower-stairs' },
    beats: [
      cut(3),
      wait(40),
      say('From up here I can see the whole valley.'),
      say("Smoke in the trees. That's where we came down."),
      say('Past it, a roof. A big old house in the forest.'),
      say('A key on the board inside. SWITCH HOUSE.'),
    ],
  },
  {
    // The ridge (day/ridge/scene.py, a hand-written room) as her day starts:
    // Billy has just gone into the trees. She walks out between the boulders
    // towards the edge. Camera 0 looks from the back of the clearing out over
    // the edge to the valley; 1 from the edge back at the rock face.
    id: 'cut-opening',
    room: 'ridge',
    trigger: { on: 'enter' },
    beats: [
      cut(0),
      place('her', { x: 7000, z: 6200, angle: 3072 }),
      wait(30),
      say('July 24th, 1998. 5:40 AM.'),
      say('The sun is coming up over the Arklay Mountains.'),
      walk('her', { x: 7000, z: 8400 }),
      wait(20),
      say("Billy's gone. It's just me now."),
      say('A mansion in the trees. The others might be there.'),
    ],
  },
  {
    // Yard camera 1 looks along the cabin front. Her arrival from the cabin
    // is at its porch steps. The dog starts at the cabin's far corner, as
    // the hand-written yard script has always placed it.
    id: 'cut-dog',
    room: 'yard',
    trigger: { on: 'enter' },
    requires: [{ bank: 'FG_ITEM', flag: 242, set: false }],
    beats: [
      place('her', { x: 22015, z: 13515, angle: 3072 }),
      cut(1),
      face('her', { x: 29750, z: 5100 }),
      wait(15),
      say('Something is coming round the cabin.'),
      say('"Stay back!"'),
      // yard/room.c's init sets the dog in slot 0 with behaviour 0x80, so
      // the script holds it at the corner through the lines. Only init can
      // set it: the room loads no model for an enemy set later. Here it is
      // let go: behaviour 12, the stalk (cmd_enemy_prop_set sub-command 0).
      scd('scd {', '    eml_state(0, 0, 0, 12, 0);', '    return;', '}'),
    ],
  },
  {
    // The existing junction spinners are the pursuers on the playable run
    // from the gallery to the lift. The cage is too small for a pursuer.
    // mine-lift/scene.py: camera 1 faces the junction through the gate;
    // camera 0 faces the controls. The short run stays inside the cage.
    id: 'cut-mine-chase',
    room: 'mine-lift',
    trigger: { on: 'enter', from: 'junction' },
    requires: [
      { bank: 'FG_COMMON', flag: 118, set: true },
      { bank: 'FG_COMMON', flag: 119, set: true },
    ],
    beats: [
      cut(1),
      run('her', { x: 3315, z: 2500 }),
      face('her', { x: 3315, z: 5000 }),
      say("They can't fit through the cage."),
      say("More of them in the dark. I can't stay here."),
      cut(0),
      face('her', { x: 4500, z: 3000 }),
      say('The lift controls. Up to the surface.'),
    ],
  },
  {
    // RE1's save room, camera 0 and the resting place from cut-sleep.
    // Flag 36 is set only after Chris leaves. The compiler also waits for
    // the letterbox to clear, so the meeting finishes before these begin.
    id: 'cut-credits',
    room: 'save',
    trigger: { on: 'enter' },
    requires: [{ bank: 'FG_COMMON', flag: 36, set: true }],
    beats: [
      cut(0),
      wait(60),
      say('For now, I can rest.'),
      fade('black'),
      say("REBECCA'S DAY"),
      say('A Resident Evil scenario.'),
      say('Original game by CAPCOM.'),
      say('Thank you for playing.'),
      wait(60),
      fade('clear'),
    ],
  },
  {
    // crawl/scene.py: the passage turns north at x 6.4-8 m. Camera 2
    // looks up that leg to the ladder. This zone spans the leg before the
    // ladder door. Her short walk ends below the ladder footprint.
    id: 'cut-leave-gear',
    room: 'crawl',
    trigger: { on: 'zone', zone: { x0: 10880, z0: 6460, x1: 13600, z1: 7480 } },
    beats: [
      cut(2),
      place('her', { x: 12240, z: 6800, angle: 1024 }),
      say('The beams are too close. My pack keeps catching.'),
      say('I have to leave it here. Just take the pistol.'),
      fade('black'),
      scd(...LEAVE_GEAR),
      wait(20),
      fade('clear'),
      say('Footsteps overhead. Getting closer.'),
      walk('her', { x: 12240, z: 5440 }),
      say('The hatch. Up the ladder. Now.'),
    ],
  },
  // Dana's ending (docs/handoffs/2026-12-19-cameras.md): she splits off at
  // the camp, calls on the lookout's radio once the line is live, meets
  // Rebecca on the valley path, and the pack takes her at the kennels.
  {
    // The camp gate (day/camp-gate/scene.py), once Dana has given up the
    // keys in the hollow (cut-den, FG_COMMON 117). She can come in from the
    // road or out of the camp, so she is stood on the turning space first.
    // Camera 0 looks up the road to the gate from the south-west; 1, from
    // the pickup, has Dana before the gap.
    id: 'cut-partner-camp',
    room: 'camp-gate',
    trigger: { on: 'enter' },
    requires: [{ bank: 'FG_COMMON', flag: 117, set: true }],
    cast: [{ who: 'dana', at: { x: 17170, z: 9860, angle: 2304 } }],
    beats: [
      place('her', { x: 12000, z: 12000, angle: 256 }),
      cut(0),
      line('dana', '"Rebecca. You found the camp too."'),
      say('"Dana. Is anyone alive in there?"'),
      cut(1),
      line('dana', '"I heard someone shouting from the huts."'),
      line('dana', '"I\'m going in. You find a way off this mountain."'),
      say('"Then I\'m coming with you."'),
      line('dana', '"No. Somebody has to get help."'),
      line('dana', '"The station has a radio. I\'ll call when I can."'),
      walk('dana', { x: 17170, z: 5500 }),
      gone('dana'),
      say("She's gone through the gap, into the camp."),
    ],
  },
  {
    // The lookout's cab (day/tower-top/scene.py), up the stairs once the
    // breakers have put power on the line. The set is on the desk on the
    // north wall; the hatch and the fire finder lie between it and the
    // stairs, so she is stood at it. Camera 1 looks across the cab from the
    // south-east corner.
    id: 'cut-partner-radio',
    room: 'tower-top',
    trigger: { on: 'enter', from: 'tower-stairs', check: "The radio set's dead" },
    requires: [{ bank: 'FG_COMMON', flag: EVENT_FLAGS.get('line-on')!, set: true }],
    after: "The radio. Only static now.\nDana's gone down to the estate's kennels.",
    beats: [
      cut(1),
      place('her', { x: 11500, z: 8300, angle: 430 }),
      say("The radio's live. Someone's calling."),
      line('dana', '"...lookout, come in. Is anyone up there?"'),
      say('"Dana? It\'s Rebecca. I\'m in the tower."'),
      line('dana', '"The power came back. Was that you?"'),
      say('"The line\'s live. The gondola\'s next."'),
      line('dana', '"I\'m back at the station. The camp\'s gone."'),
      line('dana', '"Nobody left. I\'m sorry."'),
      line('dana', '"The dogs came from the estate in the valley."'),
      line('dana', '"Its kennels, by the back wall."'),
      line('dana', '"I\'m taking the old trail down there."'),
      say('"Dana, wait. I\'m on my way down too."'),
      line('dana', '"Then meet me at the kennels. Be careful."'),
      wait(20),
      say('Static.'),
    ],
  },
  {
    // The kennels (day/kennels/scene.py), through the back gate. Camera 6,
    // inside the back wall west of the gate, looks south-east down the yard:
    // Dana in the middle of it, Rebecca on the left by the runs (the framing
    // search in docs/REBECCA_CUTSCENES.md, "Dana's end"). The pack is held out
    // of sight until she has spoken. Then one dog is stood inside the wall
    // east of the gate, just off the right of the picture, and sent at her
    // (the dog's behaviour 13): it kills her with the grab a dog kills the
    // player with. At the end the other two are stood beside where it came
    // from, and all three are let go on Rebecca.
    id: 'cut-partner-death',
    room: 'kennels',
    trigger: { on: 'enter', from: 'estate-wall' },
    holds: true,
    cast: [{ who: 'dana', at: { x: 17075, z: 9825, angle: 2048 }, after: { x: 17075, z: 9825, angle: 2048, pose: [GRABBED, 144] } }],
    beats: [
      cut(6),
      say('"Dana?"'),
      walk('her', { x: 14950, z: 11950 }),
      face('dana', { x: 14950, z: 11950 }),
      face('her', { x: 17075, z: 9825 }),
      line('dana', '"Rebecca. I came in over the wall."'),
      line('dana', '"The runs are torn open. From the inside."'),
      line('dana', '"Their handler\'s in that one. They turned on him."'),
      say('"Where are the dogs?"'),
      line('dana', '"Out hunting. We should go before they..."'),
      wait(20),
      say('Growling. Behind us, at the gate.'),
      face('dana', { x: 19625, z: 4425 }),
      line('dana', '"Rebecca, run!"'),
      pack({ x: 19625, z: 4425, angle: 2786 }),
      attack(),
      wait(40),
      say('"DANA!"'),
      wait(60),
      say("She's gone. And now they've seen me."),
      pack({ x: 20900, z: 4425, angle: 2700 }, { x: 21750, z: 4850, angle: 2650 }),
      loose(),
    ],
  },
  {
    // The pack shut in (day/events.ts pen-pack), played as she uses the meat:
    // before, the dogs were gone the moment her line about them began.
    // Camera 7, down into the last run, has the throw, and covers the dogs
    // being stood in the yard. Camera 5, by the yard lamp, has the rest: they
    // cross it from the right and go in through the sound gate at its left
    // (z 19380-21080), out of the picture, so nobody sees them leave the
    // room. The line is clear from x 17000 to the dog house at x 6000. She is
    // south of the gate, where its leaf hangs, and camera 5 keeps her there.
    // The gate's shut picture follows the step's flag, so it closes at `happens`.
    id: 'cut-pen',
    room: 'kennels',
    trigger: { on: 'use', step: 'pen-pack' },
    beats: [
      herd({ x: 15700, z: 20230, angle: 2048 }, { x: 16500, z: 20000, angle: 2048 }, { x: 17000, z: 20450, angle: 2048 }),
      place('her', { x: 12400, z: 21900, angle: 1536 }),
      cut(7),
      say('I throw the meat into the run.'),
      cut(5),
      dash(44),
      happens(),
      wait(30),
    ],
  },
];

/**
 * FG_COMMON flags for the scenes, in order: set as each starts, so it runs
 * once. 115-129, then 109-114: runs no shipped room script or engine flag
 * uses, which the kit rooms' first thoughts once had (scripts.ts
 * ENTRY_FLAGS).
 */
const SCENE_FLAGS = [...Array.from({ length: 15 }, (_, i) => 115 + i), ...Array.from({ length: 6 }, (_, i) => 109 + i)];
if (CUTSCENES.length > SCENE_FLAGS.length) throw new Error(`the scenes have ${SCENE_FLAGS.length} flags, FG_COMMON 115-129 and 109-114`);
export const CUT_FLAGS = new Map(CUTSCENES.map((c, i) => [c.id, SCENE_FLAGS[i]!]));

export const scenesIn = (room: string) => CUTSCENES.filter((c) => c.room === room);
