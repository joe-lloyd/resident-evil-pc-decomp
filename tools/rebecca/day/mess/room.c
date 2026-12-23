// mess (413), written by day/scripts.ts from day/mess/scene.py: edit the scene, not this file.
// init procedure 0
// To camp-yard.
door_aot_set(0, 9520, 7990, 1870, 2550, 1, 0, 7, 1, 0, ROOM_31E, 6290, 0, 16065, 0, UNLOCKED, 193);
if (ck(FG_ITEM, 162, 0)) {  // office key (office-key)
    item_aot_set(1, 4350, 7019, 1500, 1500, 58, 1, 3, 255, 236, 19, 0, 0, 89, 30, 0, 0, 162, 129, 0, 0);
}
if (ck(FG_ITEM, 186, 0)) {  // greenHerb
    item_aot_set(2, 9470, 15590, 1200, 1200, 68, 1, 0, 255, 86, 39, 0, 0, 62, 63, 0, 0, 186, 129, 1, 0);
}
if (ck(FG_ITEM, 213, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(3, 3690, 3690, 1200, 1200, 12, 7, 2, 255, 194, 16, 0, 0, 194, 16, 0, 0, 213, 129, 0, 0);
    } else {
        item_aot_set(3, 3690, 3690, 1200, 1200, 11, 15, 1, 255, 194, 16, 0, 0, 194, 16, 0, 0, 213, 129, 0, 0);
    }
}
aot_set(4, 3910, 7429, 2380, 1530, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
aot_set(5, 5780, 6749, 1530, 1360, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(6, 4250, 2635, 4080, 1785, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(7, 8075, 10710, 1955, 4080, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 4165, 10710, 1955, 4420, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(9, 1190, 7140, 1785, 2720, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(10, 2975, 6460, 1275, 1360, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
enemy(0, 0, 198, 1, 2, 0, 0, 1156, 0, 0, 9880, 0, 16000, 0, 0, 0, 0);  // a faller
enemy(17, 0, 199, 1, 2, 0, 0, 3528, 0, 0, 4440, 0, 4440, 1, 0, 0, 0);  // a rigger
if (ck(FG_COMMON, 143, 0)) {
    enemy(1, 4, 201, 1, 2, 0, 0, 31, 0, 0, 2740, 0, 9540, 2, 0, 0, 0);  // a bucker
}
if (ck(FG_COMMON, 143, 0)) {
    enemy(0, 0, 202, 1, 2, 0, 0, 638, 0, 0, 5800, 0, 13280, 3, 0, 0, 0);  // a faller
}
return;

// main procedure 0
return;
