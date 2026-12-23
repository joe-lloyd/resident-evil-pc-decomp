// junction (51E), written by day/scripts.ts from day/junction/scene.py: edit the scene, not this file.
// init procedure 0
// To tunnel.
door_aot_set(0, 1190, 7650, 2040, 4420, 0, 1, 8, 0, 0, ROOM_51C, 29920, 0, 13600, 2048, UNLOCKED, 193);
// To mine-lift.
door_aot_set(1, 10115, 1445, 4037, 2040, 0, 1, 8, 0, 0, ROOM_509, 3315, 0, 2805, 1024, UNLOCKED, 193);
// To gallery.
if (ck(FG_COMMON, 135, 1)) {
    aot_set(2, 6630, 13090, 7140, 1530, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
} else {
    door_aot_set(2, 6630, 13090, 7140, 1530, 0, 1, 8, 0, 0, ROOM_51F, 4420, 0, 8500, 0, UNLOCKED, 193);
}
if (ck(FG_ITEM, 221, 0)) {  // blueHerb
    item_aot_set(3, 1650, 1650, 1200, 1200, 69, 1, 0, 255, 202, 8, 0, 0, 202, 8, 0, 0, 221, 129, 1, 0);
}
if (ck(FG_ITEM, 222, 0)) {  // clip
    if (ck(FG_COMMON, 129, 0)) {  // a shotgun day
        item_aot_set(4, 4030, 1650, 1200, 1200, 12, 7, 2, 255, 22, 18, 0, 0, 202, 8, 0, 0, 222, 129, 0, 0);
    } else {
        item_aot_set(4, 4030, 1650, 1200, 1200, 11, 15, 1, 255, 22, 18, 0, 0, 202, 8, 0, 0, 222, 129, 0, 0);
    }
}
aot_set(5, 14153, 1190, 2507, 2380, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
aot_set(6, 6630, 11815, 7140, 1275, SCE_MESSAGE, 129, 131, 0, 255, 0, 0, 0);
aot_set(7, 16320, 5610, 1360, 3230, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(8, 8670, 9010, 4420, 2805, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
enemy(3, 2, 229, 1, 2, 0, 0, 1796, 0, 0, 21100, 0, 16000, 0, 0, 0, 0);  // a spinner
enemy(3, 2, 230, 1, 2, 0, 0, 2307, 0, 0, 21100, 0, 2400, 1, 0, 0, 0);  // a spinner
// drain (day/events.ts), FG_COMMON 135 once it has happened.
if (ck(FG_COMMON, 135, 1)) {
    if (ck(FG_COMMON, 131, 0)) {
        aot_set(9, 17000, 8840, 1870, 2890, SCE_USEITEM, 1, 9, 0, 4, 0, 1, 0);   // the jerrycan can be used here
        aot_set(10, 17000, 8840, 1870, 2890, SCE_MESSAGE, 129, 137, 0, 255, 0, 0, 0);
    } else {
        aot_set(10, 17000, 8840, 1870, 2890, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
    }
} else {
    aot_set(10, 17000, 8840, 1870, 2890, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
}
return;

// main procedure 0
if (ck(FG_COMMON, 135, 1)) {
    if (ck(FG_COMMON, 131, 0) && ck(FG_ROOM, 13, 1)) {
        set(FG_ROOM, 13, 0);
        aot_set(9, 17000, 8840, 1870, 2890, SCE_USEITEM, 1, 9, 0, 4, 0, 1, 0);   // the jerrycan can be used here
        aot_set(10, 17000, 8840, 1870, 2890, SCE_MESSAGE, 129, 137, 0, 255, 0, 0, 0);
    }
    if (ck(FG_ROOM, 12, 1) && testitem(31)) {
        set(FG_ROOM, 12, 0);
        setw(4, 0, 0);
    }
    if (ck(FG_ROOM, 12, 0) && cmpw(0, 4, 1, 0)) {
        set(FG_ROOM, 12, 1);
        if (ck(FG_COMMON, 130, 0)) {
            if (item_ck(31)) {
                remove_item(31);
            }
        }
        set(FG_COMMON, 135, 0);
        door_aot_set(2, 6630, 13090, 7140, 1530, 0, 1, 8, 0, 0, ROOM_51F, 4420, 0, 8500, 0, UNLOCKED, 193);
        aot_set(10, 17000, 8840, 1870, 2890, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
        tbl37_set(4, 28, 40);   // tunnel
        tbl37_set(4, 30, 40);   // junction
        bgm_stop(1);
        message(136, 255, 0);
    }
}
return;
