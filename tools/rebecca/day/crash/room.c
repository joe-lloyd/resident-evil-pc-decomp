// crash (21B), written by day/scripts.ts from day/crash/scene.py: edit the scene, not this file.
// init procedure 0
// To valley-path.
door_aot_set(0, 31280, 12920, 1020, 3740, 0, 15, 48, 4, 0, ROOM_218, 4420, 0, 15470, 0, UNLOCKED, 1);
if (ck(FG_ITEM, 169, 0)) {  // crowbar (crowbar)
    item_aot_set(1, 16760, 15145, 1500, 1500, 43, 2, 3, 255, 102, 68, 1, 0, 23, 62, 0, 0, 169, 129, 0, 0);
}
if (ck(FG_ITEM, 198, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(2, 970, 3350, 1200, 1200, 12, 7, 2, 255, 34, 6, 0, 0, 110, 15, 0, 0, 198, 129, 0, 0);
    } else {
        item_aot_set(2, 970, 3350, 1200, 1200, 11, 15, 0, 255, 34, 6, 0, 0, 110, 15, 0, 0, 198, 129, 0, 0);
    }
}
if (ck(FG_ITEM, 199, 0)) {  // greenHerb
    item_aot_set(3, 970, 5050, 1200, 1200, 68, 1, 1, 255, 34, 6, 0, 0, 18, 22, 0, 0, 199, 129, 1, 0);
}
aot_set(4, 10710, 15980, 3145, 2975, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(5, 13855, 13770, 3060, 3060, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(6, 13090, 19040, 3740, 2890, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(7, 17085, 16320, 6375, 4675, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 8160, 18955, 3740, 3145, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(9, 16915, 11390, 4335, 3400, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(10, 16830, 21250, 2890, 2720, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
aot_set(11, 22440, 11900, 3570, 4420, SCE_MESSAGE, 129, 136, 0, 255, 0, 0, 0);
aot_set(12, 29495, 12410, 2125, 1530, SCE_MESSAGE, 129, 137, 0, 255, 0, 0, 0);
aot_set(13, 26350, 13770, 3145, 2040, SCE_MESSAGE, 129, 138, 0, 255, 0, 0, 0);
// cut-kevin (day/cutscenes.ts): its people, and what starts it. FG_COMMON 120 once it has run.
return;

// main procedure 0
if (ck(FG_COMMON, 120, 1) && ck(FG_STATUS, 15, 1)) {
    set(FG_COMMON, 120, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
return;

// event procedure 0
// cut-kevin (day/cutscenes.ts)
scd {
    set(FG_COMMON, 120, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 2048, 0, 29750, 0, 14790);  // her, in from valley-path
cutnext(7);
message(139, 0, 0);  // her
wait_voice();
// She walks to (24500, 14000).
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(2, 24500, 14000, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
cutnext(3);
sleep(30);
message(140, 0, 0);  // her
wait_voice();
message(141, 0, 0);  // her
wait_voice();
message(142, 0, 0);  // her
wait_voice();
sleep(30);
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
