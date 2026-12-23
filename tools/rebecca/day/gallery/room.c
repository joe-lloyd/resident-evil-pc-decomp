// gallery (51F), written by day/scripts.ts from day/gallery/scene.py: edit the scene, not this file.
// init procedure 0
// To junction.
door_aot_set(0, 1190, 5610, 2040, 5780, 0, 1, 8, 0, 0, ROOM_51E, 10200, 0, 11560, 1024, UNLOCKED, 193);
// To east-path.
if (ck(FG_COMMON, 145, 1)) {
    aot_set(1, 24480, 9350, 1530, 3060, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
} else {
    door_aot_set(1, 24480, 9350, 1530, 3060, 0, 15, 48, 4, 0, ROOM_517, 6800, 0, 5100, 3072, UNLOCKED, 193);
}
if (ck(FG_ITEM, 168, 0)) {  // operator key (op-key)
    item_aot_set(2, 11660, 6203, 1500, 1857, 56, 1, 1, 255, 122, 48, 126, 249, 142, 28, 0, 0, 168, 129, 0, 0);
}
if (ck(FG_ITEM, 223, 0)) {  // greenHerb
    item_aot_set(3, 14230, 3350, 1200, 1200, 68, 1, 0, 255, 238, 57, 0, 0, 110, 15, 0, 0, 223, 129, 1, 0);
}
aot_set(4, 10200, 6120, 4080, 3400, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(5, 16830, 7310, 7480, 2040, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
if (ck(FG_COMMON, 118, 0) && ck(FG_COMMON, 119, 0)) {
    enemy(17, 0, 231, 1, 2, 0, 0, 3584, 0, 0, 14980, 0, 4100, 0, 0, 0, 0);  // a zombie
}
// adit (day/events.ts), FG_COMMON 145 once it has happened.
if (ck(FG_COMMON, 145, 1)) {
    aot_set(6, 22950, 9350, 1530, 3060, SCE_USEITEM, 129, 4, 0, 12, 0, 1, 0);   // the action button here raises FG_ROOM 12
} else {
    aot_set(7, 22950, 9350, 1530, 3060, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
}
// cut-mine-collapse (day/cutscenes.ts): its people, and what starts it. FG_COMMON 118 once it has run.
// cut-hal (day/cutscenes.ts): its people, and what starts it. FG_COMMON 119 once it has run.
if (ck(FG_COMMON, 119, 1)) {
    enemy(34, 0, 255, 1, 2, 0, 0, 2048, 0, 0, 12300, 0, 9400, 6, 0, 0, 0);  // Hal
} else {
    enemy(34, 0, 255, 1, 2, 0, 0, 2048, 0, 0, 12300, 0, 9400, 6, 4, 29, 0);  // Hal
}
if (ck(FG_COMMON, 119, 1)) {
    aot_set(8, 8000, 3400, 2000, 7300, SCE_EVENT, 1, 9, 0, 1, 0, 0, 0);
}
// The floor is about to give way (day/cutscenes.ts): the mine plays chase until she is out of it.
if (ck(FG_COMMON, 118, 1)) {
    tbl37_set(4, 27, 9);   // mine-entrance
    tbl37_set(4, 28, 9);   // tunnel
    tbl37_set(4, 30, 9);   // junction
    tbl37_set(4, 31, 9);   // gallery
    tbl37_set(4, 9, 9);   // mine-lift
}
return;

// main procedure 0
if (ck(FG_COMMON, 145, 1) && ck(FG_ROOM, 12, 0)) {
    set(FG_ROOM, 12, 1);
    if (ck(FG_COMMON, 135, 0)) {
        set(FG_COMMON, 145, 0);
        door_aot_set(1, 24480, 9350, 1530, 3060, 0, 15, 48, 4, 0, ROOM_517, 6800, 0, 5100, 3072, UNLOCKED, 193);
        aot_set(7, 22950, 9350, 1530, 3060, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
        message(134, 255, 0);
    } else {
        message(132, 255, 0);
    }
}
if (ck(FG_COMMON, 118, 1) && ck(FG_STATUS, 15, 1)) {
    set(FG_COMMON, 118, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
if (ck(FG_COMMON, 119, 1) && ck(FG_ROOM, 14, 1)) {
    if (ck(FG_ROOM, 13, 0)) {
        eml_state(0, 6, 2, 9, 0);
        set(FG_ROOM, 14, 0);
    }
    set(FG_ROOM, 13, 0);
}
return;

// event procedure 0
// cut-mine-collapse (day/cutscenes.ts)
scd {
    set(FG_COMMON, 118, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 0, 0, 4420, 0, 8500);  // her, in from junction
cutnext(0);
message(135, 0, 0);  // her
wait_voice();
// She walks to (6400, 11200).
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(2, 6400, 11200, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
cutnext(1);
set(FG_STATUS, 62, 0);
sleep(25);
message(136, 0, 0);  // her
wait_voice();
set(FG_STATUS, 62, 1);
message(137, 0, 0);  // her
wait_voice();
message(138, 0, 0);  // her
wait_voice();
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

// event procedure 1
// cut-hal (day/cutscenes.ts)
scd {
    set(FG_COMMON, 119, 0);
    aot_reset(8, SCE_NONE, 129, 0, 0, 0);
    tbl37_set(7, 1, 8);   // its theme
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
cutnext(3);
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(139, 0, 0);  // Hal
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
// She walks to (10500, 9500).
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(2, 10500, 9500, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(6, 10500, 9500, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
message(140, 0, 0);  // her
wait_voice();
cutnext(0);
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(33, 63, 0);
    anim_flags(0, 16);
anim_end();
message(141, 0, 0);  // Hal
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
message(142, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(37, 63, 0);
    anim_flags(0, 16);
anim_end();
message(143, 0, 0);  // Hal
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(35, 63, 0);
    anim_flags(0, 16);
anim_end();
message(144, 0, 0);  // Hal
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
// She takes the op-key if she has room.
scd {
    if (ck(FG_ITEM, 168, 0)) {
        if (cmpb(7, 2, 6)) {
            message(145, 0, 0);
        } else {
            set(FG_6, 23, 0);
            give_item(2, 4, 129);
        }
    }
    return;
}
sleep(1);
set(FG_6, 23, 1);
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(146, 0, 0);  // Hal
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(9, 62, 0);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
message(147, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(4, 62, 0);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
sleep(30);
message(148, 0, 0);  // her
wait_voice();
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_idle();
anim_end_release();
scd {
    tbl37_set(7, 0, 255);   // the room's own music again
    set(FG_STATUS, 15, 1);
    cut_auto(0);
    set(FG_6, 23, 0);
    return;
}
return;
