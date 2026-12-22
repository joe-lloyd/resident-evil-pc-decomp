// mast (215), written by day/scripts.ts from day/mast/scene.py: edit the scene, not this file.
// init procedure 0
// To summit-trail.
door_aot_set(0, 12240, 31280, 4080, 1020, 0, 15, 48, 4, 0, ROOM_213, 17000, 0, 4760, 3072, UNLOCKED, 1);
if (ck(FG_ITEM, 194, 0)) {  // greenHerb
    item_aot_set(1, 27150, 1650, 1200, 1200, 68, 1, 0, 255, 102, 108, 0, 0, 202, 8, 0, 0, 194, 129, 1, 0);
}
if (ck(FG_ITEM, 195, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(2, 25450, 1650, 1200, 1200, 12, 7, 3, 255, 194, 101, 0, 0, 202, 8, 0, 0, 195, 129, 0, 0);
    } else {
        item_aot_set(2, 25450, 1650, 1200, 1200, 11, 15, 1, 255, 194, 101, 0, 0, 202, 8, 0, 0, 195, 129, 0, 0);
    }
}
if (ck(FG_ITEM, 196, 0)) {  // spray
    item_aot_set(3, 23750, 1650, 1200, 1200, 65, 1, 2, 255, 30, 95, 0, 0, 202, 8, 0, 0, 196, 129, 0, 0);
}
aot_set(4, 5780, 10030, 4420, 3570, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(5, 6800, 13600, 3570, 2550, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(6, 26520, 10710, 2465, 4080, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(7, 3570, 10880, 3570, 2720, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 15470, 11900, 3060, 2210, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(9, 3060, 6630, 5440, 2040, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(10, 13600, 25500, 2040, 2380, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
aot_set(11, 15300, 28730, 1530, 2550, SCE_MESSAGE, 129, 136, 0, 255, 0, 0, 0);
return;

// main procedure 0
return;
