// The ranger station's yard (ROOM3150), outside the lookout, morning.
//
// The puzzle: the trail down the mountain is blocked by a fallen pine. The
// truck's winch can drag it clear, but its crank is in the shed, and the shed
// is padlocked. The key hangs by the cabin door. Once she has it, a Cerberus
// comes out of the trees.
//
// Game units are metres * 1700 (scene.py). Flags: FG_COMMON 205 the pine is dragged clear (the background shows
// it moved while this is set, src/game/BgAnim.cpp); FG_ITEM 242 clear once she
// has the shed key; FG_LOCK 60 the shed's padlock is open; FG_ENEMY 200 the
// dog is dead; FG_COMMON 126 the dog has come round the cabin (cut-dog), which
// opens the ways into the woods and down the forestry road (the plan's 'dog'
// gate): until then the road's line sends her to the cabin, where the shed
// key is. ck(bank, n, 1) is true while flag n is clear.
// Outdoor doors walk rather than open: door bytes 0, 15, 48 play walk 0 with
// the footsteps of sound row 15 (src/game/PathWalk.cpp).
// init procedure 0
// Back up the trail to the ridge, on touch at the yard's north-west corner.
door_aot_set(0, 3400, 3400, 4250, 850, 0, 15, 48, 4, 0, ROOM_312, 3500, 0, 14400, 1024, UNLOCKED, 1);
// The cabin door, from the porch steps: inside the door, facing in (-Z).
door_aot_set(1, 20570, 11815, 2890, 2040, 1, 0, 7, 1, 0, ROOM_314, 6715, 0, 9180, 1024, UNLOCKED, 129);
// The shed, padlocked: lock 60 (0x80 | 60 = 188) opens with the Small Key.
door_aot_set(2, 8670, 11900, 2210, 2380, 1, 0, 7, 1, 188, ROOM_316, 4845, 0, 3570, 2048, 61 /* Small Key */, 129);
// The trail down: the pine blocks it until it is dragged clear.
// In front of the winch, while the pine is down: the Hex Crank can be used
// here (item-use bank 9, bit 30 - 27 = 3). Only then: the crank also fits the
// pond sluice and the crane at the mine.
if (ck(FG_COMMON, 205, 1)) {
    aot_set(3, 23800, 18870, 5950, 2380, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
    aot_set(5, 18700, 16660, 2720, 3400, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
    aot_set(4, 18700, 16660, 2720, 3400, SCE_USEITEM, 1, 9, 0, 3, 0, 1, 0);
} else {
    aot_set(5, 18700, 16660, 2720, 3400, SCE_MESSAGE, 129, 142, 0, 255, 0, 0, 0);
    door_aot_set(3, 23800, 18870, 5950, 2380, 0, 15, 48, 4, 0, ROOM_317, 10200, 0, 6120, 3072, UNLOCKED, 1);
}
aot_set(6, 14025, 13770, 3145, 2040, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);   // the truck's open door
aot_set(7, 8670, 5610, 3740, 2380, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);     // the station sign
aot_set(8, 25500, 12750, 3230, 3060, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);   // his rifle in the grass
aot_set(9, 27030, 3910, 2380, 2720, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);    // the smashed window
// The drag marks into the trees: she won't follow them until the dog has
// come for her; after, the line says where they lead. FG_ROOM 12 once the
// after line is set, so main sets it the moment cut-dog starts.
if (ck(FG_COMMON, 126, 1)) {
    aot_set(10, 27030, 9860, 2890, 2550, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
} else {
    aot_set(10, 27030, 9860, 2890, 2550, SCE_MESSAGE, 129, 139, 0, 255, 0, 0, 0);
    set(FG_ROOM, 12, 0);
}
// The truck's toolbox, in the bed behind the cab, examined from the bed's
// south side: locked until she carries the ranger's keys (RANGER KEYS, item
// 57); then the bolt cutters inside (BOLT CUTTERS, item 28), model slot 0 at
// (13940, -2040, 18360). FG_ITEM 246: still there. item_ck searches her
// case; testitem would test the item last used, which is none on entering.
if (ck(FG_ITEM, 246, 0)) {
    if (item_ck(57)) {
        // Three uses: the depot's padlock, the road gate's chain and the workshop's
        // padlock (its second way) each spend one.
        item_aot_set(13, 10540, 14790, 3485, 2210, 28, 3, 0, 255, 116, 54, 8, 248, 184, 71, 0, 0, 246, 129, 0, 0);
        // FG_ROOM 9: the cutters were hers to take when she came in (main
        // says her line about the cabin's box once she has taken them).
        set(FG_ROOM, 9, 0);
    } else {
        aot_set(13, 10540, 14790, 3485, 2210, SCE_MESSAGE, 129, 137, 0, 255, 0, 0, 0);   // the toolbox, locked
    }
}
// The dog comes out of the trees once she has the key: from behind the
// cabin's far corner, so she sees it come round before it reaches her.
// It is set here, in init, on every visit: the room loads the models of the
// enemies its init sets and of no others (room_set, RoomInit.cpp), so a dog
// set later has no model and the game crashes drawing it. Until cut-dog
// (FG_COMMON 126) has run, behaviour 0x80 gives the dog to the script: it
// stands at the corner while she sees it, and the scene's end sets its
// behaviour to 12, the stalk it has on later visits.
if (ck(FG_ITEM, 242, 1)) {
    if (ck(FG_COMMON, 126, 1)) {
        enemy(2 /* Cerberus */, 128, 200, 1, 2, 0, 0, 2048, 0, 0, 29750, 0, 5100, 0, 0, 0, 0);
    } else {
        enemy(2 /* Cerberus */, 12, 200, 1, 2, 0, 0, 2048, 0, 0, 29750, 0, 5100, 0, 0, 0, 0);
    }
}
// CUTSCENES INIT (day/scripts.ts writes these)
// cut-dog (day/cutscenes.ts): its people, and what starts it. FG_COMMON 126 once it has run.
// END CUTSCENES INIT
// KIT DOORS (day/scripts.ts writes these)
// West along the tyre tracks to the forestry road.
// Shut until cut-dog has run (FG_COMMON 126); FG_ROOM 13 once the door is written.
if (ck(FG_COMMON, 126, 1)) {
    aot_set(11, 3400, 16320, 1020, 4080, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
} else {
    door_aot_set(11, 3400, 16320, 1020, 4080, 0, 15, 48, 4, 0, ROOM_419, 29580, 0, 11900, 2048, UNLOCKED, 1);
    set(FG_ROOM, 13, 0);
}
// East after the drag marks into the woods.
// Shut until cut-dog has run (FG_COMMON 126); FG_ROOM 11 once the door is written.
if (ck(FG_COMMON, 126, 1)) {
    aot_set(12, 29580, 7650, 1020, 5100, SCE_MESSAGE, 129, 138, 0, 255, 0, 0, 0);
} else {
    door_aot_set(12, 29580, 7650, 1020, 5100, 0, 15, 48, 4, 0, ROOM_31A, 6120, 0, 13770, 0, UNLOCKED, 1);
    set(FG_ROOM, 11, 0);
}
// END KIT DOORS
return;

// main procedure 0
// CUTSCENES MAIN (day/scripts.ts writes these)
if (ck(FG_COMMON, 126, 1) && ck(FG_STATUS, 15, 1) && ck(FG_ITEM, 242, 1)) {
    set(FG_COMMON, 126, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
// END CUTSCENES MAIN
// KIT DOORS MAIN (day/scripts.ts writes these)
// The way to road, the moment cut-dog starts.
if (ck(FG_COMMON, 126, 0) && ck(FG_ROOM, 13, 1)) {
    set(FG_ROOM, 13, 0);
    door_aot_set(11, 3400, 16320, 1020, 4080, 0, 15, 48, 4, 0, ROOM_419, 29580, 0, 11900, 2048, UNLOCKED, 1);
}
// The way to woods, the moment cut-dog starts.
if (ck(FG_COMMON, 126, 0) && ck(FG_ROOM, 11, 1)) {
    set(FG_ROOM, 11, 0);
    door_aot_set(12, 29580, 7650, 1020, 5100, 0, 15, 48, 4, 0, ROOM_31A, 6120, 0, 13770, 0, UNLOCKED, 1);
}
// END KIT DOORS MAIN
if (ck(FG_COMMON, 126, 0) && ck(FG_ROOM, 12, 1)) {
    set(FG_ROOM, 12, 0);
    aot_set(10, 27030, 9860, 2890, 2550, SCE_MESSAGE, 129, 139, 0, 255, 0, 0, 0);
}
// The bolt cutters taken, with the cabin a few steps away: she thinks of its
// box, once. FG_ITEM 246 clears only when they go into her case, not when she
// leaves them or has no room. They are taken on the status screen (a map is
// not, so the lookout's map line needs no wait), so as with the crank below
// the line waits a second. FG_ROOM 9: they were hers to take when she came in
// (init); 8: taken, her line still to come.
if (ck(FG_ROOM, 9, 0) && ck(FG_ITEM, 246, 1)) {
    set(FG_ROOM, 9, 1);
    set(FG_ROOM, 8, 0);
    setw(4, 0, 0);
}
if (ck(FG_ROOM, 8, 0) && cmpw(0, 4, 1, 0)) {
    set(FG_ROOM, 8, 1);
    message(141, 255, 0);
}
// The crank used at the winch. The status screen is still closing on the
// frame she uses it, and a message opened then is dropped, so the line waits
// a second (the state word 4 counts seconds; setw restarts it). The pine
// moves as she says it drags clear: FG_COMMON 205 switches the background.
// FG_ROOM 10: the crank is on the winch, her line still to come. She
// keeps the crank for the sluice and the mine (day/events.ts).
if (ck(FG_COMMON, 205, 1)) {
    if (ck(FG_ROOM, 10, 1) && testitem(30 /* Hex Crank */)) {
        set(FG_ROOM, 10, 0);
        setw(4, 0, 0);
    }
    if (ck(FG_ROOM, 10, 0) && cmpw(0, 4, 1, 0)) {
        // Using a crank puts her in the scripted crank pose (MainMenu.cpp);
        // the player-property op's sub-command 7 stands her back up.
        sys_multi(7);
        set(FG_COMMON, 205, 0);
        door_aot_set(3, 23800, 18870, 5950, 2380, 0, 15, 48, 4, 0, ROOM_317, 10200, 0, 6120, 3072, UNLOCKED, 1);
        aot_set(5, 18700, 16660, 2720, 3400, SCE_MESSAGE, 129, 142, 0, 255, 0, 0, 0);
        message(136, 255, 0);
    }
}
return;

// CUTSCENE EVENTS (day/scripts.ts writes these, to the end of the file)

// event procedure 0
// cut-dog (day/cutscenes.ts)
scd {
    set(FG_COMMON, 126, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 3072, 0, 22015, 0, 13515);  // her
cutnext(1);
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(6, 29750, 5100, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
sleep(15);
message(143, 0, 0);  // her
wait_voice();
message(144, 0, 0);  // her
wait_voice();
scd {
    eml_state(0, 0, 0, 12, 0);
    return;
}
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_idle();
anim_end_release();
scd {
    set(FG_STATUS, 15, 1);
    cut_auto(0);
    set(FG_6, 23, 0);
    return;
}
return;
