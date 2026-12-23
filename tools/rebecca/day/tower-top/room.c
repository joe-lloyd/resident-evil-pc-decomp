// tower-top (41E), written by day/scripts.ts from day/tower-top/scene.py: edit the scene, not this file.
// init procedure 0
// To tower-stairs.
door_aot_set(0, 5865, 8160, 5100, 2720, 1, 11, 27, 64, 0, ROOM_41D, 12240, 0, 5270, 1024, UNLOCKED, 193);
if (ck(FG_ITEM, 164, 0)) {  // switch key (switch-key)
    item_aot_set(1, 11830, 13086, 1500, 1621, 55, 1, 2, 255, 36, 49, 146, 246, 133, 54, 0, 0, 164, 129, 0, 0);
}
if (ck(FG_ITEM, 190, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(2, 14400, 4880, 1200, 1200, 12, 7, 1, 255, 152, 58, 0, 0, 104, 21, 0, 0, 190, 129, 0, 0);
    } else {
        item_aot_set(2, 14400, 4880, 1200, 1200, 11, 15, 0, 255, 152, 58, 0, 0, 104, 21, 0, 0, 190, 129, 0, 0);
    }
}
aot_set(3, 10200, 10200, 2720, 2720, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(4, 8840, 5780, 1955, 2380, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
// Lookout log, a file.
if (ck(FG_ITEM, 234, 0)) {
    item_aot_set(5, 10795, 5780, 1445, 2040, 105, 1, 3, 255, 0, 0, 0, 0, 0, 0, 0, 0, 234, 129, 0, 0);
}
aot_set(7, 11900, 12920, 1870, 1700, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 12410, 7480, 1190, 3230, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(9, 14110, 11050, 2210, 3400, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(10, 14280, 4080, 2040, 4420, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
if (ck(FG_COMMON, 124, 0)) {
    if (ck(FG_COMMON, 110, 0)) {
        enemy(5, 0, 218, 1, 2, 0, 0, 2387, 0, 0, 14810, 0, 6990, 0, 0, 0, 0);  // a crow
        enemy(5, 0, 219, 1, 2, 0, 0, 1887, 0, 0, 14810, 0, 13450, 1, 0, 0, 0);  // a crow
    } else {
        if (ck(FG_COMMON, 132, 1)) {
            enemy(5, 0, 218, 1, 2, 0, 0, 2387, 0, 0, 14810, 0, 6990, 0, 0, 0, 0);  // a crow
            enemy(5, 0, 219, 1, 2, 0, 0, 1887, 0, 0, 14810, 0, 13450, 1, 0, 0, 0);  // a crow
        }
    }
}
// cut-tower (day/cutscenes.ts): its people, and what starts it. FG_COMMON 124 once it has run.
// cut-partner-radio (day/cutscenes.ts): its people, and what starts it. FG_COMMON 110 once it has run.
if (ck(FG_COMMON, 110, 1)) {
    aot_set(6, 12240, 6290, 2040, 1530, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
} else {
    aot_set(6, 12240, 6290, 2040, 1530, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
}
return;

// main procedure 0
if (ck(FG_COMMON, 124, 1) && ck(FG_STATUS, 15, 1)) {
    set(FG_COMMON, 124, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
if (ck(FG_COMMON, 110, 1) && ck(FG_STATUS, 15, 1) && ck(FG_COMMON, 132, 0)) {
    set(FG_COMMON, 110, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 1);
}
return;

// event procedure 0
// cut-tower (day/cutscenes.ts)
scd {
    set(FG_COMMON, 124, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 3072, 0, 6970, 0, 11475);  // her, in from tower-stairs
cutnext(3);
sleep(40);
message(136, 0, 0);  // her
wait_voice();
message(137, 0, 0);  // her
wait_voice();
message(138, 0, 0);  // her
wait_voice();
message(139, 0, 0);  // her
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
// cut-partner-radio (day/cutscenes.ts)
scd {
    set(FG_COMMON, 110, 0);
    aot_set(6, 12240, 6290, 2040, 1530, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
    tbl37_set(7, 0, 8);   // its theme
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 3072, 0, 6970, 0, 11475);  // her, in from tower-stairs
cutnext(1);
dir_set(0, 0, 430, 0, 11500, 0, 8300);  // her
message(141, 0, 0);  // her
wait_voice();
message(142, 0, 0);  // Dana
wait_voice();
message(143, 0, 0);  // her
wait_voice();
message(144, 0, 0);  // Dana
wait_voice();
message(145, 0, 0);  // her
wait_voice();
message(146, 0, 0);  // Dana
wait_voice();
message(147, 0, 0);  // Dana
wait_voice();
message(148, 0, 0);  // Dana
wait_voice();
message(149, 0, 0);  // Dana
wait_voice();
message(150, 0, 0);  // Dana
wait_voice();
message(151, 0, 0);  // her
wait_voice();
message(152, 0, 0);  // Dana
wait_voice();
sleep(20);
message(153, 0, 0);  // her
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
