// test_layout.cpp - the pointer slots of the pinned records sit at the
// original offsets on a 64-bit host. The records' sizes are pinned by the
// static_asserts beside them; these pin where each 4-byte slot sits, which a
// size check alone would miss if two fields traded places.
#include "Globals.h"
#include "game/Entities.h"
#include "marni/MarniBits.h"
#include "marni/MarniSound.h"
#include "marni/MarniSystem.h"
#include "marni/PSXTexture.h"

#include <stddef.h>

static_assert(offsetof(JointStruct, data_ptr) == 0x10, "JointStruct.data_ptr");
static_assert(offsetof(JointStruct, anim_object) == 0x18, "JointStruct.anim_object");
static_assert(offsetof(JointStruct, transform) == 0x24, "JointStruct.transform");
static_assert(offsetof(RDT, cam_switch_zones) == 0x48, "RDT.cam_switch_zones");
static_assert(offsetof(RDT, scd_opcodes2) == 0x68, "RDT.scd_opcodes2");
static_assert(offsetof(RDT, vab_sound_file) == 0x90, "RDT.vab_sound_file");
static_assert(offsetof(RDT_BoundaryHeader, group) == 0x04, "RDT_BoundaryHeader.group");
static_assert(offsetof(ScdEventEntry, entity) == 0x04, "ScdEventEntry.entity");
static_assert(offsetof(ScdEventEntry, scriptPtr) == 0x08, "ScdEventEntry.scriptPtr");
static_assert(offsetof(ScdEventEntry, returnStack) == 0x0C, "ScdEventEntry.returnStack");
static_assert(offsetof(SpriteAnimSlot, dataPtr) == 0x04, "SpriteAnimSlot.dataPtr");
static_assert(offsetof(AnimSlot, data1) == 0x08, "AnimSlot.data1");
static_assert(offsetof(AnimSlot, data2) == 0x10, "AnimSlot.data2");
static_assert(offsetof(Entity, jointsStructs) == 0x98, "Entity.jointsStructs");
static_assert(offsetof(Entity, scd_target_ptr) == 0xB8, "Entity.scd_target_ptr");
static_assert(offsetof(Entity, sca_data_ptr) == 0x15C, "Entity.sca_data_ptr");
static_assert(offsetof(PlayerEntity, jointsStructs) == 0x98, "PlayerEntity.jointsStructs");
static_assert(offsetof(PlayerEntity, jointMoveData3) == 0x168, "PlayerEntity.jointMoveData3");
static_assert(offsetof(CMarniBits, m_pPixelData) == 0x04, "CMarniBits.m_pPixelData");
static_assert(offsetof(CMarniBits, m_pPalette) == 0x08, "CMarniBits.m_pPalette");
static_assert(offsetof(PSXTexture, m_pPixelData) == 0x04, "PSXTexture.m_pPixelData");
static_assert(offsetof(CMarniDirect3D, m_isInitialized) == 0x3C, "CMarniDirect3D.m_isInitialized");
static_assert(offsetof(CMarniDirect3D, m_deviceType) == 0x30C, "CMarniDirect3D.m_deviceType");
static_assert(offsetof(DirectSound, m_bankSlots) == 0x1470, "DirectSound.m_bankSlots");
static_assert(offsetof(BioCardLayout, stageId) == 0x200, "BioCardLayout.stageId");
static_assert(offsetof(BioCardLayout, itemsSlots) == 0x324, "BioCardLayout.itemsSlots");
