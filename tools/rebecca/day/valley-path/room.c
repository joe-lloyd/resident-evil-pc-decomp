// valley-path (218), written by day/scripts.ts from day/valley-path/scene.py: edit the scene, not this file.
// init procedure 0
// To pylon.
door_aot_set(0, 14790, 2720, 2210, 1700, 0, 11, 27, 64, 0, ROOM_217, 11900, 0, 9520, 1024, UNLOCKED, 193);
// To crash.
door_aot_set(1, 1700, 13260, 1020, 4080, 0, 15, 48, 4, 0, ROOM_21B, 29750, 0, 14790, 2048, UNLOCKED, 1);
// To lower-yard.
door_aot_set(2, 31280, 13260, 1020, 4080, 0, 15, 48, 4, 0, ROOM_219, 3910, 0, 15980, 0, UNLOCKED, 1);
// To creek.
door_aot_set(3, 14960, 27880, 4080, 1020, 0, 15, 48, 4, 0, ROOM_21C, 17680, 0, 5780, 3072, UNLOCKED, 1);
aot_set(4, 24820, 16830, 3230, 3740, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(5, 6290, 11900, 2720, 2550, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(6, 16830, 12410, 3400, 2380, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(7, 18190, 17170, 2720, 3740, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 15130, 3910, 2890, 1700, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
if (ck(FG_COMMON, 111, 0)) {
    enemy(2, 1, 237, 1, 2, 0, 0, 3172, 0, 0, 2400, 0, 2400, 0, 0, 0, 0);  // a cerberus
}
// cut-partner-valley (day/cutscenes.ts): its people, and what starts it. FG_COMMON 111 once it has run.
if (ck(FG_COMMON, 111, 1)) {
    enemy(33, 0, 255, 1, 2, 0, 0, 0, 0, 0, 5600, 0, 15300, 6, 0, 0, 0);  // Dana
}
return;

// main procedure 0
if (ck(FG_COMMON, 111, 1) && ck(FG_ROOM, 13, 1)) {
    if (ck(FG_ROOM, 12, 0)) {
        eml_state(0, 6, 2, 9, 0);
        set(FG_ROOM, 13, 0);
    }
    set(FG_ROOM, 12, 0);
}
if (ck(FG_COMMON, 111, 1) && ck(FG_STATUS, 15, 1) && ck(FG_ROOM, 13, 0)) {
    set(FG_COMMON, 111, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
return;

// event procedure 0
// cut-partner-valley (day/cutscenes.ts)
scd {
    set(FG_COMMON, 111, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 3072, 0, 16320, 0, 6120);  // her, in from pylon
cutnext(2);
message(134, 0, 0);  // her
wait_voice();
// Dana walks to (13000, 13500).
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(2, 13000, 13500, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
// She walks to (15500, 11000).
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(2, 15500, 11000, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
cutnext(0);
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(135, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
message(136, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(33, 63, 0);
    anim_flags(0, 16);
anim_end();
message(137, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(37, 63, 0);
    anim_flags(0, 16);
anim_end();
message(138, 0, 0);  // Dana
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
message(139, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
message(140, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(141, 0, 0);  // Dana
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
    anim_play(33, 63, 0);
    anim_flags(0, 16);
anim_end();
message(143, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
// Dana walks to (17000, 25000).
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(2, 17000, 25000, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
pos_set(6, 0, 0, 0, -30000, 0, -30000);  // Dana leaves
message(144, 0, 0);  // her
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
