// estate-wall (21E), written by day/scripts.ts from day/estate-wall/scene.py: edit the scene, not this file.
// init procedure 0
// To creek.
door_aot_set(0, 19380, 1105, 4760, 1020, 0, 15, 48, 4, 0, ROOM_21C, 20740, 0, 21420, 1024, UNLOCKED, 1);
// To kennels.
if (ck(FG_LOCK, 48, 1)) {
    aot_set(1, 15725, 31280, 2975, 1530, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
} else {
    door_aot_set(1, 15725, 31280, 2975, 1530, 1, 16, 48, 4, 176, ROOM_21F, 17000, 0, 5780, 3072, 52, 193);
}
aot_set(2, 15810, 30770, 2890, 1530, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(3, 13430, 31110, 2210, 1190, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(4, 15300, 29580, 2720, 1190, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(5, 13770, 28305, 1700, 1785, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(6, 10540, 26010, 4080, 2295, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(7, 22780, 2125, 1870, 2125, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
aot_set(8, 21250, 5610, 2380, 2720, SCE_MESSAGE, 129, 136, 0, 255, 0, 0, 0);
enemy(5, 0, 240, 1, 2, 0, 0, 3504, 0, 0, 5800, 0, 15405, 0, 0, 0, 0);  // a crow
enemy(5, 0, 241, 1, 2, 0, 0, 2571, 0, 0, 27900, 0, 18465, 1, 0, 0, 0);  // a crow
return;

// main procedure 0
if (ck(FG_LOCK, 48, 1) && item_ck(52) && ck(FG_ROOM, 12, 1)) {
    set(FG_ROOM, 12, 0);
    door_aot_set(1, 15725, 31280, 2975, 1530, 1, 16, 48, 4, 176, ROOM_21F, 17000, 0, 5780, 3072, 52, 193);
}
return;
