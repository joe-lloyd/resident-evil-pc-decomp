// kennels (21F), written by day/scripts.ts from day/kennels/scene.py: edit the scene, not this file.
// init procedure 0
// To estate-wall.
door_aot_set(0, 15810, 3400, 2380, 1020, 1, 16, 48, 4, 0, ROOM_21E, 17000, 0, 29750, 1024, UNLOCKED, 1);
// To back-garden.
door_aot_set(1, 15300, 22780, 3400, 1020, 0, 15, 48, 4, 0, ROOM_110, 17000, 0, 5780, 3072, UNLOCKED, 1);
// To cellar.
// Shut until she uses the cellar key on it: FG_LOCK 50 once she has.
if (ck(FG_LOCK, 50, 1)) {
    if (ck(FG_COMMON, 146, 0)) {
        aot_set(2, 19380, 20910, 2720, 1615, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
        aot_set(3, 19380, 20910, 2720, 1615, SCE_USEITEM, 1, 9, 0, 26, 0, 1, 0);   // the cellar key can be used here
    } else {
        aot_set(2, 19380, 20910, 2720, 1615, SCE_MESSAGE, 129, 130, 0, 255, 0, 0, 0);
    }
} else {
    door_aot_set(2, 19380, 20910, 2720, 1615, 1, 14, 20, 64, 178, ROOM_11D, 7820, 0, 3400, 3072, 53, 193);
}
if (ck(FG_ITEM, 204, 0)) {  // greenHerb
    item_aot_set(4, 3350, 22390, 1200, 1200, 68, 1, 0, 255, 110, 15, 0, 0, 206, 89, 0, 0, 204, 129, 1, 0);
}
aot_set(5, 11050, 14450, 1530, 3910, SCE_MESSAGE, 129, 132, 0, 255, 0, 0, 0);
aot_set(6, 4590, 13940, 6035, 4420, SCE_MESSAGE, 129, 133, 0, 255, 0, 0, 0);
aot_set(7, 8500, 5780, 2550, 3910, SCE_MESSAGE, 129, 134, 0, 255, 0, 0, 0);
aot_set(8, 11050, 5950, 1020, 12240, SCE_MESSAGE, 129, 135, 0, 255, 0, 0, 0);
aot_set(9, 20230, 7820, 2380, 3570, SCE_MESSAGE, 129, 136, 0, 255, 0, 0, 0);
aot_set(10, 18700, 17510, 4080, 2380, SCE_MESSAGE, 129, 137, 0, 255, 0, 0, 0);
aot_set(11, 12580, 8840, 4080, 5610, SCE_MESSAGE, 129, 138, 0, 255, 0, 0, 0);
// cut-partner-death (day/cutscenes.ts) holds them until it has run (FG_COMMON 111).
if (ck(FG_COMMON, 111, 1)) {
    if (ck(FG_COMMON, 146, 1)) {
        enemy(2, 128, 242, 1, 2, 0, 0, 3172, 0, 0, -30000, 0, -30000, 0, 0, 0, 0);  // a cerberus (held for its scene)
        enemy(2, 128, 243, 1, 2, 0, 0, 3856, 0, 0, -30000, 0, -30000, 1, 0, 0, 0);  // a cerberus (held for its scene)
        enemy(2, 128, 244, 1, 2, 0, 0, 1510, 0, 0, -30000, 0, -30000, 2, 0, 0, 0);  // a cerberus (held for its scene)
    }
} else {
    if (ck(FG_COMMON, 146, 1)) {
        enemy(2, 1, 242, 1, 2, 0, 0, 3172, 0, 0, 16000, 0, 13620, 0, 0, 0, 0);  // a cerberus
        enemy(2, 1, 243, 1, 2, 0, 0, 3856, 0, 0, 6480, 0, 16000, 1, 0, 0, 0);  // a cerberus
        enemy(2, 1, 244, 1, 2, 0, 0, 1510, 0, 0, 21100, 0, 10220, 2, 0, 0, 0);  // a cerberus
    }
}
// pen-pack (day/events.ts), FG_COMMON 146 once it has happened.
if (ck(FG_COMMON, 146, 1)) {
    aot_set(12, 10880, 18700, 2380, 2550, SCE_USEITEM, 1, 9, 0, 9, 0, 1, 0);   // the dog meat can be used here
    aot_set(13, 10880, 18700, 2380, 2550, SCE_MESSAGE, 129, 139, 0, 255, 0, 0, 0);
} else {
    aot_set(13, 10880, 18700, 2380, 2550, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
}
// cut-partner-death (day/cutscenes.ts): its people, and what starts it. FG_COMMON 111 once it has run.
if (ck(FG_COMMON, 111, 1)) {
    enemy(33, 0, 255, 1, 2, 0, 0, 2048, 0, 0, 17075, 0, 9825, 6, 0, 0, 0);  // Dana
} else {
    enemy(33, 0, 255, 1, 2, 0, 0, 2048, 0, 0, 17075, 0, 9825, 6, 59, 144, 0);  // Dana
}
// cut-pen (day/cutscenes.ts): its people, and what starts it. FG_COMMON 112 once it has run.
return;

// main procedure 0
if (ck(FG_COMMON, 146, 1)) {
    if (ck(FG_ROOM, 12, 1) && testitem(36) && ck(FG_COMMON, 112, 1)) {
        set(FG_ROOM, 12, 0);
        setw(4, 0, 0);
    }
    if (ck(FG_ROOM, 12, 0) && cmpw(0, 4, 1, 0)) {
        set(FG_ROOM, 12, 1);
        if (item_ck(36)) {
            remove_item(36);
        }
        set(FG_COMMON, 112, 0);
        set(FG_STATUS, 15, 0);
        evt_exec(0, 9, 1);
    }
}
if (ck(FG_COMMON, 146, 1) && ck(FG_ENEMY, 242, 0) && ck(FG_ENEMY, 243, 0) && ck(FG_ENEMY, 244, 0)) {
    set(FG_COMMON, 146, 0);
    if (item_ck(36)) {
        remove_item(36);
    }
    aot_set(13, 10880, 18700, 2380, 2550, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
}
if (ck(FG_LOCK, 50, 1) && ck(FG_COMMON, 146, 0) && ck(FG_ROOM, 13, 1)) {
    set(FG_ROOM, 13, 0);
    aot_set(2, 19380, 20910, 2720, 1615, SCE_MESSAGE, 129, 129, 0, 255, 0, 0, 0);
    aot_set(3, 19380, 20910, 2720, 1615, SCE_USEITEM, 1, 9, 0, 26, 0, 1, 0);   // the cellar key can be used here
}
if (ck(FG_LOCK, 50, 1)) {
    if (ck(FG_ROOM, 14, 1) && testitem(53)) {
        set(FG_ROOM, 14, 0);
        setw(4, 0, 0);
    }
    if (ck(FG_ROOM, 14, 0) && cmpw(0, 4, 1, 0)) {
        set(FG_ROOM, 14, 1);
        set(FG_LOCK, 50, 0);
        if (item_ck(53)) {
            remove_item(53);
        }
        if (ck(FG_LOCK, 47, 0)) {
            if (item_ck(43)) {
                remove_item(43);
            }
        }
        door_aot_set(2, 19380, 20910, 2720, 1615, 1, 14, 20, 64, 178, ROOM_11D, 7820, 0, 3400, 3072, 53, 193);
        message(131, 255, 0);
    }
}
if (ck(FG_COMMON, 111, 1) && ck(FG_ROOM, 16, 1)) {
    if (ck(FG_ROOM, 15, 0)) {
        eml_state(0, 6, 2, 9, 0);
        set(FG_ROOM, 16, 0);
    }
    set(FG_ROOM, 15, 0);
}
if (ck(FG_COMMON, 111, 1) && ck(FG_STATUS, 15, 1) && ck(FG_ROOM, 16, 0)) {
    set(FG_COMMON, 111, 0);
    set(FG_STATUS, 15, 0);
    evt_exec(0, 9, 0);
}
return;

// event procedure 0
// cut-partner-death (day/cutscenes.ts)
scd {
    set(FG_COMMON, 111, 0);
    tbl37_set(7, 0, 8);   // its theme
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
dir_set(0, 0, 3072, 0, 17000, 0, 5780);  // her, in from estate-wall
cutnext(6);
message(142, 0, 0);  // her
wait_voice();
// She walks to (14950, 11950).
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(2, 14950, 11950, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(6, 14950, 11950, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_pose(6, 17075, 9825, 62);
anim_end_release();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(143, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(33, 63, 0);
    anim_flags(0, 16);
anim_end();
message(144, 0, 0);  // Dana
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
message(145, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
message(146, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(35, 63, 0);
    anim_flags(0, 16);
anim_end();
message(147, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
sleep(20);
message(148, 0, 0);  // her
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_pose(6, 19625, 4425, 62);
anim_end();
do {
    yield();
} while (ck(FG_ROOM, 62, 1));
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(34, 63, 0);
    anim_flags(0, 16);
anim_end();
message(149, 0, 0);  // Dana
wait_voice();
set_entity(ENT_ENEMY, 6);
anim_begin();
    anim_play(0, 63, 0);
    anim_flags(0, 16);
anim_end();
pos_set(0, 0, 2786, 0, 19625, 0, 4425);  // a held enemy
scd {
    eml_state(0, 0, 0, 13, 0);
    return;
}
sleep(40);
message(150, 0, 0);  // her
wait_voice();
sleep(60);
message(151, 0, 0);  // her
wait_voice();
pos_set(1, 0, 2700, 0, 20900, 0, 4425);  // a held enemy
pos_set(2, 0, 2650, 0, 21750, 0, 4850);  // a held enemy
scd {
    eml_state(0, 0, 0, 12, 0);
    eml_state(0, 1, 0, 12, 0);
    eml_state(0, 2, 0, 12, 0);
    return;
}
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

// event procedure 1
// cut-pen (day/cutscenes.ts)
scd {
    set(FG_COMMON, 112, 0);
    set(FG_STATUS, 15, 0);
    set(FG_6, 23, 1);
    return;
}
scd {
    if (ck(FG_ENEMY, 242, 1)) {
        eml_state(0, 0, 0, 128, 0);
        pos_set(0, 0, 2048, 0, 15300, 0, 20230);
    }
    if (ck(FG_ENEMY, 243, 1)) {
        eml_state(0, 1, 0, 128, 0);
        pos_set(1, 0, 2048, 0, 15900, 0, 20000);
    }
    if (ck(FG_ENEMY, 244, 1)) {
        eml_state(0, 2, 0, 128, 0);
        pos_set(2, 0, 2048, 0, 16400, 0, 20450);
    }
    return;
}
dir_set(0, 0, 1700, 0, 13400, 0, 21700);  // her
cutnext(7);
message(152, 0, 0);  // her
wait_voice();
cutnext(5);
scd {
    if (ck(FG_ENEMY, 242, 1)) {
        eml_state(0, 0, 0, 14, 0);
    }
    if (ck(FG_ENEMY, 243, 1)) {
        eml_state(0, 1, 0, 14, 0);
    }
    if (ck(FG_ENEMY, 244, 1)) {
        eml_state(0, 2, 0, 14, 0);
    }
    return;
}
sleep(44);
scd {
    if (ck(FG_ENEMY, 242, 1)) {
        eml_state(0, 0, 0, 128, 0);
    }
    if (ck(FG_ENEMY, 243, 1)) {
        eml_state(0, 1, 0, 128, 0);
    }
    if (ck(FG_ENEMY, 244, 1)) {
        eml_state(0, 2, 0, 128, 0);
    }
    return;
}
scd {
    set(FG_COMMON, 146, 0);
    set(FG_ENEMY, 242, 0);
    set(FG_ENEMY, 243, 0);
    set(FG_ENEMY, 244, 0);
    aot_set(13, 10880, 18700, 2380, 2550, SCE_MESSAGE, 129, 140, 0, 255, 0, 0, 0);
    return;
}
message(141, 0, 0);  // her
wait_voice();
sleep(30);
set_entity(ENT_PLAYER, 0);
anim_begin();
    anim_idle();
anim_end_release();
scd {
    eml_state(0, 0, 3, 0, 0);
    eml_state(0, 1, 3, 0, 0);
    eml_state(0, 2, 3, 0, 0);
    set(FG_STATUS, 15, 1);
    cut_auto(0);
    set(FG_6, 23, 0);
    return;
}
return;
