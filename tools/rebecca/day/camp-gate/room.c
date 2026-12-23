// camp-gate (31D), written by day/scripts.ts from day/camp-gate/scene.py: edit the scene, not this file.
// init procedure 0
// To logging-road.
door_aot_set(0, 1700, 14280, 1020, 5100, 0, 15, 48, 4, 0, ROOM_31C, 29410, 0, 18020, 2048, UNLOCKED, 1);
// To camp-yard.
door_aot_set(1, 15300, 3400, 3740, 1020, 0, 15, 48, 4, 0, ROOM_31E, 17170, 0, 28730, 1024, UNLOCKED, 1);
if (ck(FG_ITEM, 249, 0)) {  // the camp plan (maps/pickups.ts)
    item_aot_set(2, 27870, 18690, 1800, 1800, 79, 1, 3, 255, 98, 112, 0, 0, 134, 76, 0, 0, 249, 129, 0, 0);
}
if (ck(FG_ITEM, 211, 0)) {  // greenHerb
    item_aot_set(3, 26810, 18990, 1200, 1200, 68, 1, 0, 255, 18, 107, 0, 0, 134, 76, 0, 0, 211, 129, 1, 0);
}
if (ck(FG_ITEM, 212, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(4, 28170, 17630, 1200, 1200, 12, 7, 2, 255, 98, 112, 0, 0, 54, 71, 0, 0, 212, 129, 0, 0);
    } else {
        item_aot_set(4, 28170, 17630, 1200, 1200, 11, 15, 1, 255, 98, 112, 0, 0, 54, 71, 0, 0, 212, 129, 0, 0);
    }
}
aot_set(5, 6460, 2890, 4080, 2380, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(6, 14790, 4420, 4250, 1785, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(7, 18360, 4080, 2550, 2550, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(8, 8160, 7310, 5270, 4080, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(9, 21930, 10710, 4080, 3060, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(10, 13770, 6205, 2720, 2125, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(11, 1190, 6970, 6970, 2380, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
// cut-partner-camp (day/cutscenes.ts): its people, and what starts it. FG_COMMON 109 once it has run.
if (ck(FG_COMMON, 109, 1)) {
    if (ck(FG_COMMON, 117, 0)) {
        enemy(33, 0, 255, 1, 2, 0, 0, 2304, 0, 0, 17170, 0, 9860, 6, 0, 0, 0);  // Dana
    }
}
if (ck(FG_ITEM, 249, 0)) {
    set(FG_ROOM, 14, 0);
}
return;

// main procedure 0
if (ck(FG_COMMON, 109, 1) && ck(FG_COMMON, 117, 0) && ck(FG_ROOM, 13, 1)) {
    if (ck(FG_ROOM, 12, 0)) {
        eml_state(0, 6, 2, 9, 0);
        set(FG_ROOM, 13, 0);
    }
    set(FG_ROOM, 12, 0);
}
if (ck(FG_COMMON, 109, 1) && ck(FG_STATUS, 15, 1) && ck(FG_COMMON, 117, 0) && ck(FG_ROOM, 13, 0)) {
    set(FG_COMMON, 109, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
if (ck(FG_ROOM, 14, 0) && ck(FG_ITEM, 249, 1)) {
    set(FG_ROOM, 14, 1);
    message(144, 255, 0);
}
return;

// event procedure 0
// cut-partner-camp (day/cutscenes.ts)
scd {
    set(FG_COMMON, 109, 0);
    tbl37_set(7, 0, 8);   // its theme
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 256, 0, 12000, 0, 12000);  // her
cutnext(0);
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(136, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
message(137, 0, 0);  // her
wait_voice();
cutnext(1);
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(33, 63, 0);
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
    anim_play(37, 63, 0);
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
    anim_play(35, 63, 0);
    anim_flags(0, 16);
anim_end();
message(141, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(142, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
// Dana walks to (17170, 5500).
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(2, 17170, 5500, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
pos_set(6, 0, 0, 0, -30000, 0, -30000);  // Dana leaves
message(143, 0, 0);  // her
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
