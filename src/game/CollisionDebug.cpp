// CollisionDebug.cpp - debug-only overlay that draws the room's RDT collision
// boundaries on top of the pre-rendered background.
//
// Starts off; F8 toggles it at runtime (WindowProc.cpp) while debug features
// are enabled ([Debug] EnableDebug in config.ini). Not part of the original
// game; this is a diagnostic
// for comparing the collision data against the background photo and against
// where the player actually stops. It is drawn between the background and the
// 3D models, so characters occlude it.
//
// What is drawn:
//   green  outline  shape 1/5 rectangle, as stored in the RDT
//   cyan   outline  shape 3 circle, as stored
//   yellow outline  shape 4 soft zone (no push)
//   red    outline  the same record grown by the player's radius + 18 - this is
//                   where the player's CENTRE is stopped
//   blue   circle   the player's collision radius at his current position
//
// Every record in the room is drawn, from all four quadrant lists, deduplicated:
// a record whose box straddles a quadrant split is stored once per quadrant it
// touches, and drawing only the player's own quadrant made geometry pop in and
// out as he crossed a split. Note that at runtime check_room_collision still
// only tests the player's quadrant - the overlay shows the whole room because
// that is what is useful to look at.
#include "../Globals.h"
#include "Types.h"
#include "Entities.h"
#include "SpriteRenderer.h"
#include "../marni/MarniDX.h"
#include "../marni/MarniSystem.h"
#include <cmath>

// Compiled into both configurations; only active while g_debugFeaturesEnabled
// is set (Globals.h). The F8 toggle (WindowProc) and the [Debug]
// ShowCollision/CollisionY config reads (main.cpp) are gated with the same
// flag, and CollisionDebug_Draw early-returns on g_bShowCollisionDebug.

// Set from config.ini by LoadIniConfiguration (main.cpp).
BOOL g_bShowCollisionDebug = FALSE;
int  g_iCollisionDebugY    = 0;    // world Y of the plane the overlay is drawn on

// MarniDX::DrawTriangles takes at most 1024 triangles per call, so the batch is
// flushed as it fills rather than silently dropping the tail.
#define COLL_DBG_MAX_TRIS 1024

static float    s_tris[COLL_DBG_MAX_TRIS * 3 * 8];
static int      s_triCount   = 0;
static int      s_vtxCursor  = 0;   // in floats
static MarniDX* s_dx         = NULL;
static float    s_viewW      = 640.0f;
static float    s_viewH      = 480.0f;

// ---------------------------------------------------------------------------
// Projection.
//
// This builds its own orthonormal basis straight from the RDT camera rather than
// reusing g_RoomCameraData. That matrix's rows live in a Y-FLIPPED frame (which
// is what m[2][1] = -dy/len means) and its translation mixes conventions, so
// feeding raw world points into it puts the overlay at the wrong height in a
// depth-dependent way. Deriving the basis here is both simpler and verifiable:
// the camera's look-at point projects to the screen centre by construction, and
// this is the same construction whose y=0 grid lines up with the pre-rendered
// checkerboard.
//
// It also makes the overlay an INDEPENDENT reference: if the outlines agree with
// the background but the character does not, the fault is in the game's own
// camera path, not in the collision data.
//
//   n = (to - from) / |to - from|        forward
//   r = (dz, 0, -dx) / hypot(dx, dz)     horizontal right
//   u = n x r                            up-ish; u.y > 0 because PS1 -Y is up
//   sx = cx + (r . (p-from)) * f / (n . (p-from))
//   sy = cy + (u . (p-from)) * f / (n . (p-from))
// ---------------------------------------------------------------------------
#define COLL_DBG_NEAR 64.0f

struct CollDbgView {
    float cx, cy, f;
    float fromX, fromY, fromZ;
    float n[3], r[3], u[3];
};

static bool CollDbg_BuildView(CollDbgView& V, float scaleX)
{
    if (g_RdtPointer == NULL) return false;
    if ((unsigned int)g_roomCameraId >= (unsigned int)g_RdtPointer->cameras_count) return false;

    RDT_Camera* cams = (RDT_Camera*)((char*)g_RdtPointer + sizeof(RDT));
    RDT_Camera* C = &cams[g_roomCameraId];

    float dx = (float)(C->cam_to_x - C->cam_from_x);
    float dy = (float)(C->cam_to_y - C->cam_from_y);
    float dz = (float)(C->cam_to_z - C->cam_from_z);

    float L = sqrtf(dx*dx + dy*dy + dz*dz);
    float h = sqrtf(dx*dx + dz*dz);
    if (L < 1.0f || h < 1.0f) return false;   // degenerate / straight down

    V.fromX = (float)C->cam_from_x;
    V.fromY = (float)C->cam_from_y;
    V.fromZ = (float)C->cam_from_z;

    V.n[0] = dx / L;   V.n[1] = dy / L;   V.n[2] = dz / L;
    V.r[0] = dz / h;   V.r[1] = 0.0f;     V.r[2] = -dx / h;
    V.u[0] = V.n[1]*V.r[2] - V.n[2]*V.r[1];
    V.u[1] = V.n[2]*V.r[0] - V.n[0]*V.r[2];
    V.u[2] = V.n[0]*V.r[1] - V.n[1]*V.r[0];

    // The camera's own fov field is what set_scene_render_param loads into
    // g_sceneRenderParam, in 320x240 space.
    V.f  = (float)C->fov * scaleX;
    return true;
}

static float CollDbg_Depth(const CollDbgView& V, float x, float y, float z)
{
    return V.n[0]*(x - V.fromX) + V.n[1]*(y - V.fromY) + V.n[2]*(z - V.fromZ);
}

static void CollDbg_ProjectAt(const CollDbgView& V, float x, float y, float z,
                              float vz, float* outX, float* outY)
{
    float dx = x - V.fromX, dy = y - V.fromY, dz = z - V.fromZ;
    float iz = V.f / vz;
    *outX = V.cx + (V.r[0]*dx + V.r[1]*dy + V.r[2]*dz) * iz;
    // u points down in PS1 coords and screen Y grows down, so this adds.
    *outY = V.cy + (V.u[0]*dx + V.u[1]*dy + V.u[2]*dz) * iz;
}

// ---------------------------------------------------------------------------
// Screen-space line as a quad, appended to the triangle batch.
// ---------------------------------------------------------------------------
static void CollDbg_Flush(void)
{
    if (s_triCount > 0 && s_dx != NULL) {
        s_dx->DrawTriangles(s_tris, s_triCount, MARNI_NULL_HANDLE,
                            MARNI_SAMPLER_POINT, MARNI_BLEND_ALPHA);
    }
    s_triCount  = 0;
    s_vtxCursor = 0;
}

static void CollDbg_Vtx(float x, float y, float r, float g, float b)
{
    float* p = &s_tris[s_vtxCursor];
    p[0] = x; p[1] = y;
    p[2] = 0.0f; p[3] = 0.0f;
    p[4] = r; p[5] = g; p[6] = b; p[7] = 1.0f;
    s_vtxCursor += 8;
}

static void CollDbg_Line(float x0, float y0, float x1, float y1,
                         float r, float g, float b, float width)
{
    // Room-spanning records project to enormous screen coordinates. D3D clips
    // them anyway, but rejecting the ones that cannot cross the viewport keeps
    // the batch for the ones that can. Only reject when BOTH endpoints are
    // outside the same edge - that is the only case where no crossing is
    // possible.
    if ((x0 < 0.0f && x1 < 0.0f) || (x0 > s_viewW && x1 > s_viewW) ||
        (y0 < 0.0f && y1 < 0.0f) || (y0 > s_viewH && y1 > s_viewH)) return;

    float dx = x1 - x0, dy = y1 - y0;
    float len = sqrtf(dx*dx + dy*dy);
    if (len < 0.01f) return;

    if (s_triCount + 2 > COLL_DBG_MAX_TRIS) CollDbg_Flush();

    float nx = -dy / len * (width * 0.5f);
    float ny =  dx / len * (width * 0.5f);

    CollDbg_Vtx(x0 + nx, y0 + ny, r, g, b);
    CollDbg_Vtx(x1 + nx, y1 + ny, r, g, b);
    CollDbg_Vtx(x1 - nx, y1 - ny, r, g, b);
    CollDbg_Vtx(x0 + nx, y0 + ny, r, g, b);
    CollDbg_Vtx(x1 - nx, y1 - ny, r, g, b);
    CollDbg_Vtx(x0 - nx, y0 - ny, r, g, b);
    s_triCount += 2;
}

// ---------------------------------------------------------------------------
// A world-space segment on the y = wy plane, clipped to the near plane.
//
// Dropping any segment with an endpoint behind the camera (which is what this
// did before) silently deleted exactly the records the player is most likely to
// be standing against: a room-bounding wall spans the whole room, so one of its
// corners is usually behind the camera. That is why the left wall in one shot
// and the right wall in another were missing even while being collided with.
// Clipping the segment to the near plane keeps the visible part.
// ---------------------------------------------------------------------------
static void CollDbg_WorldLine(const CollDbgView& V, int wy,
                              int x0, int z0, int x1, int z1,
                              float r, float g, float b, float width)
{
    float ax = (float)x0, az = (float)z0;
    float bx = (float)x1, bz = (float)z1;
    float wyf = (float)wy;

    float za = CollDbg_Depth(V, ax, wyf, az);
    float zb = CollDbg_Depth(V, bx, wyf, bz);

    if (za < COLL_DBG_NEAR && zb < COLL_DBG_NEAR) return;   // wholly behind

    if (za < COLL_DBG_NEAR) {
        float t = (COLL_DBG_NEAR - za) / (zb - za);
        ax += (bx - ax) * t;
        az += (bz - az) * t;
        za  = COLL_DBG_NEAR;
    } else if (zb < COLL_DBG_NEAR) {
        float t = (COLL_DBG_NEAR - zb) / (za - zb);
        bx += (ax - bx) * t;
        bz += (az - bz) * t;
        zb  = COLL_DBG_NEAR;
    }

    float sx0, sy0, sx1, sy1;
    CollDbg_ProjectAt(V, ax, wyf, az, za, &sx0, &sy0);
    CollDbg_ProjectAt(V, bx, wyf, bz, zb, &sx1, &sy1);
    CollDbg_Line(sx0, sy0, sx1, sy1, r, g, b, width);
}

// An axis-aligned XZ rectangle on the y = wy plane.
static void CollDbg_WorldRect(const CollDbgView& V, int wy,
                              int xMin, int zMin, int xMax, int zMax,
                              float r, float g, float b, float width)
{
    CollDbg_WorldLine(V, wy, xMin, zMin, xMax, zMin, r, g, b, width);
    CollDbg_WorldLine(V, wy, xMax, zMin, xMax, zMax, r, g, b, width);
    CollDbg_WorldLine(V, wy, xMax, zMax, xMin, zMax, r, g, b, width);
    CollDbg_WorldLine(V, wy, xMin, zMax, xMin, zMin, r, g, b, width);
}

// A circle on the y = wy plane, as a polyline.
static void CollDbg_WorldCircle(const CollDbgView& V, int wy,
                                int cxw, int czw, int radius,
                                float r, float g, float b, float width)
{
    const int SEG = 16;
    int px = 0, pz = 0;
    for (int i = 0; i <= SEG; i++) {
        float t = (float)i * 6.2831853f / (float)SEG;
        int x = cxw + (int)(cosf(t) * (float)radius);
        int z = czw + (int)(sinf(t) * (float)radius);
        if (i > 0) CollDbg_WorldLine(V, wy, px, pz, x, z, r, g, b, width);
        px = x; pz = z;
    }
}

// ---------------------------------------------------------------------------
// A record is stored once per quadrant its box touches, so the same geometry
// appears up to four times in the array. Compare the whole 12-byte record.
// ---------------------------------------------------------------------------
static bool CollDbg_IsDuplicate(RDT_Boundary* rec, RDT_Boundary* first)
{
    for (RDT_Boundary* p = first; p < rec; p++) {
        if (p->xMax == rec->xMax && p->zMax == rec->zMax &&
            p->xMin == rec->xMin && p->zMin == rec->zMin &&
            p->type == rec->type && p->flags == rec->flags) {
            return true;
        }
    }
    return false;
}

// ===========================================================================
// CollisionDebug_Draw - called once per frame from the render flush.
// ===========================================================================
void CollisionDebug_Draw(void)
{
    if (!g_bShowCollisionDebug) return;
    if (g_RdtPointer == NULL || g_RdtPointer->boundaries == NULL) return;

    s_dx = Marni_DX();
    if (s_dx == NULL) return;

    // Only meaningful once room_set has turned the counts into pointers.
    RDT_BoundaryHeader* hdr = (RDT_BoundaryHeader*)g_RdtPointer->boundaries;
    if (hdr->group[0] == NULL) return;

    float scaleX, scaleY;
    MarniGetRenderScale(&scaleX, &scaleY);
    s_viewW = 320.0f * scaleX;
    s_viewH = 240.0f * scaleY;

    CollDbgView V;
    V.cx = (float)g_SubpixelOffsetX * scaleX;
    V.cy = (float)g_SubpixelOffsetY * scaleY;
    if (!CollDbg_BuildView(V, scaleX)) return;

    const int* pt = g_playerEntity.scaMatrixData.localMatrix.t;
    int playerX = pt[0], playerZ = pt[2];

    // Draw on the room's FLOOR plane, not at the entity's Y. localMatrix.t[1] is
    // the character's origin, which sits at his waist (the SCA hit box runs
    // -1530..+1530 around it), so using it floated the whole overlay at chest
    // height. RDT boundaries are 2D in XZ and the floor is y = 0 - projecting a
    // world grid at y = 0 is what lines up with the pre-rendered checkerboard.
    // A room on a raised level can be nudged with [Debug] CollisionY.
    int floorY = g_iCollisionDebugY;

    int radius = 0;
    if (g_playerEntity.Sca_info != 0) {
        radius = *(short*)(g_playerEntity.Sca_info + 10);
    }
    int skin = radius + 0x12;   // what collision_push_rect actually clears

    // Every record in the room: group[0] is the first and group[4] the end of
    // the last quadrant, so this spans the whole array.
    RDT_Boundary* first = hdr->group[0];
    RDT_Boundary* last  = hdr->group[4];

    s_triCount  = 0;
    s_vtxCursor = 0;

    const float LW = 1.5f * scaleX;

    // Pass 1: the grown barriers, so the raw records draw over them, not under.
    for (RDT_Boundary* rec = first; rec < last; rec++) {
        int shape = rec->type & 0xff;
        if (shape == 4) continue;             // soft zone: no push, no barrier
        if (CollDbg_IsDuplicate(rec, first)) continue;
        if (shape == 3) {
            int cr = (rec->xMax - rec->xMin) / 2;
            CollDbg_WorldCircle(V, floorY, rec->xMin + cr, rec->zMin + cr,
                                cr + skin, 1.0f, 0.25f, 0.25f, LW);
        } else {
            CollDbg_WorldRect(V, floorY,
                              rec->xMin - skin, rec->zMin - skin,
                              rec->xMax + skin, rec->zMax + skin,
                              1.0f, 0.25f, 0.25f, LW);
        }
    }

    // Pass 2: the records exactly as stored in the RDT.
    for (RDT_Boundary* rec = first; rec < last; rec++) {
        int shape = rec->type & 0xff;
        if (CollDbg_IsDuplicate(rec, first)) continue;

        float r = 0.2f, g = 1.0f, b = 0.2f;
        if (shape == 3)      { r = 0.2f; g = 1.0f; b = 1.0f; }
        else if (shape == 4) { r = 1.0f; g = 1.0f; b = 0.2f; }

        if (shape == 3) {
            // collision_push_circle takes the circle radius from the X extent
            // alone and the centre from the box centre.
            int cr = (rec->xMax - rec->xMin) / 2;
            CollDbg_WorldCircle(V, floorY, rec->xMin + cr, rec->zMin + cr, cr,
                               r, g, b, LW);
        } else {
            CollDbg_WorldRect(V, floorY, rec->xMin, rec->zMin, rec->xMax, rec->zMax,
                              r, g, b, LW);
        }
    }

    // The player's own collision circle, on the same plane, so the residual gap
    // between him and a barrier is directly readable.
    if (radius > 0) {
        CollDbg_WorldCircle(V, floorY, playerX, playerZ, radius,
                            0.35f, 0.55f, 1.0f, LW);
    }

    CollDbg_Flush();
}

// Port addition: the inspector draws after the scene at the game's frame rate.
// All inputs below are runtime tables already decoded by the port. The legacy
// F8 diagnostic above remains independent. No collision or mask data is changed.
#include "TestMode.h"
#include "Feedback.h"
#include "../platform/platform.h"
#include <algorithm>
#include <vector>
#include <cstring>
#include <cstdio>

namespace {
// Port-only cache, no original addresses; outside the reset/save blocks.
MarniHandle inspectorTint = MARNI_NULL_HANDLE;
MarniHandle inspectorSource = MARNI_NULL_HANDLE;
int inspectorW = 0, inspectorH = 0;
bool inspectorTried = false;
struct InspectorBox {
    int x0, z0, x1, z1;
    bool operator==(const InspectorBox& b) const
    {
        return x0 == b.x0 && z0 == b.z0 && x1 == b.x1 && z1 == b.z1;
    }
};
struct InspectorEdge {
    int x0, z0, x1, z1;
};
std::vector<InspectorBox> inspectorBoxes;
std::vector<InspectorEdge> inspectorEdges;

// Union of rectangles, with holes preserved. Coordinate compression makes the
// cost depend on record count rather than the size of the room. Rebuilt only
// when the filtered runtime boundaries change, never on every render.
void inspector_outline(const std::vector<InspectorBox>& boxes)
{
    if (boxes == inspectorBoxes) return;
    inspectorBoxes = boxes;
    inspectorEdges.clear();
    if (boxes.empty()) return;
    std::vector<int> xs, zs;
    for (const auto& b : boxes) {
        xs.push_back(b.x0);
        xs.push_back(b.x1);
        zs.push_back(b.z0);
        zs.push_back(b.z1);
    }
    const auto unique = [](std::vector<int>& v) {
        std::sort(v.begin(), v.end());
        v.erase(std::unique(v.begin(), v.end()), v.end());
    };
    unique(xs);
    unique(zs);
    const int nx = (int)xs.size(), nz = (int)zs.size();
    std::vector<int> grid(nx * nz, 0);
    for (const auto& b : boxes) {
        int x0 = (int)(std::lower_bound(xs.begin(), xs.end(), b.x0) - xs.begin());
        int x1 = (int)(std::lower_bound(xs.begin(), xs.end(), b.x1) - xs.begin());
        int z0 = (int)(std::lower_bound(zs.begin(), zs.end(), b.z0) - zs.begin());
        int z1 = (int)(std::lower_bound(zs.begin(), zs.end(), b.z1) - zs.begin());
        grid[z0 * nx + x0]++;
        grid[z0 * nx + x1]--;
        grid[z1 * nx + x0]--;
        grid[z1 * nx + x1]++;
    }
    for (int z = 0; z < nz; z++)
        for (int x = 0; x < nx; x++)
            grid[z * nx + x] += (x ? grid[z * nx + x - 1] : 0) + (z ? grid[(z - 1) * nx + x] : 0) -
                                (x && z ? grid[(z - 1) * nx + x - 1] : 0);
    const auto filled = [&](int x, int z) {
        return x >= 0 && z >= 0 && x < nx - 1 && z < nz - 1 && grid[z * nx + x] > 0;
    };
    // Merge along each horizontal/vertical grid line; internal edges vanish.
    for (int z = 0; z < nz; z++)
        for (int x = 0; x < nx - 1;) {
            if (filled(x, z) == filled(x, z - 1)) {
                x++;
                continue;
            }
            int start = x++;
            while (x < nx - 1 && filled(x, z) != filled(x, z - 1))
                x++;
            inspectorEdges.push_back({xs[start], zs[z], xs[x], zs[z]});
        }
    for (int x = 0; x < nx; x++)
        for (int z = 0; z < nz - 1;) {
            if (filled(x, z) == filled(x - 1, z)) {
                z++;
                continue;
            }
            int start = z++;
            while (z < nz - 1 && filled(x, z) != filled(x - 1, z))
                z++;
            inspectorEdges.push_back({xs[x], zs[start], xs[x], zs[z]});
        }
}

void inspector_texture(MarniDX* dx)
{
    const MarniHandle source = g_TexturePageSRV[ROOM_MASK_TEXTURE_SLOT];
    if (inspectorTried && source == inspectorSource) return;
    TestMode_ClearOverlayCache();
    inspectorSource = source;
    inspectorTried = true;
    void* data = NULL;
    if (!source || !dx->ReadTextureRGBA(source, &data, &inspectorW, &inspectorH) || !data) return;
    unsigned char* pixels = (unsigned char*)data;
    for (int i = 0; i < inspectorW * inspectorH; i++) {
        pixels[4 * i] = pixels[4 * i + 1] = pixels[4 * i + 2] = 255;
        pixels[4 * i + 3] = pixels[4 * i + 3] ? 255 : 0;
    }
    inspectorTint = dx->CreateTexture(inspectorW, inspectorH, 32, data, NULL, NULL);
    operator_delete(data);
}

DWORD inspector_color(const InspectorOverlay& o, int slot, int depth, int nearDepth, int farDepth)
{
    if (!o.colors) return 0x003cdceb;
    // HSV with a constant saturation/value; same section/depth hues as the tool.
    float hue = o.colors == 2 ? 5.0f + 70.0f * (depth - nearDepth) /
                                           (float)(farDepth > nearDepth ? farDepth - nearDepth : 1)
                              : (float)((slot * 67 + 10) % 360);
    float h = hue / 60.0f, c = 0.85f, x = c * (1.0f - fabsf(fmodf(h, 2.0f) - 1.0f)), r = 0, g = 0, b = 0;
    if (h < 1) {
        r = c;
        g = x;
    }
    else if (h < 2) {
        r = x;
        g = c;
    }
    else if (h < 3) {
        g = c;
        b = x;
    }
    else if (h < 4) {
        g = x;
        b = c;
    }
    else if (h < 5) {
        r = x;
        b = c;
    }
    else {
        r = c;
        b = x;
    }
    return ((DWORD)((r + 0.15f) * 255) << 16) | ((DWORD)((g + 0.15f) * 255) << 8) |
           (DWORD)((b + 0.15f) * 255);
}

void inspector_masks(MarniDX* dx, const InspectorOverlay& o, float sx, float sy)
{
    if (o.layers & INSPECT_BACKGROUND)
        dx->DrawRect(0, 0, (int)s_viewW, (int)s_viewH, ((DWORD)(o.opacity * 255 / 100) << 24) | 0x003c6eff);
    const int count = (std::min)((int)g_RdtPointer->sprites_count, 128);
    if (o.layers & INSPECT_MASKS) inspector_texture(dx);
    int nearDepth = 65535, farDepth = 0;
    for (int i = 0; i < count; i++) {
        nearDepth = (std::min)(nearDepth, (int)g_RoomSprEntries[i].posData);
        farDepth = (std::max)(farDepth, (int)g_RoomSprEntries[i].posData);
    }
    for (int i = 0; i < count; i++) {
        const RoomSprEntry& entry = g_RoomSprEntries[i];
        const bool selected = i == o.mask;
        if (!entry.active && !selected) continue;
        const TextureDesc& t = entry.texDesc;
        const float x = (float)(t.screenX + g_ScreenOffsetX - t.pivotX) * sx,
                    y = (float)(t.screenY + g_ScreenOffsetY - t.pivotY) * sy;
        const DWORD rgb = inspector_color(o, i, entry.posData, nearDepth, farDepth);
        if ((o.layers & INSPECT_MASKS) && entry.active && inspectorTint && inspectorW > 0 && inspectorH > 0) {
            // Exactly AddSprite's page/UV resolution (SpriteRenderer.cpp).
            const int factor = 1 << ((t.flags >> 24) & 3);
            unsigned short page = (unsigned short)t.texturePage;
            int band = 0;
            if (page > 0x10) {
                page = (unsigned short)(page - 0x10);
                band = 256;
            }
            float u0 =
                (float)(unsigned short)(factor * (page * 64 + t.texU / factor - g_TexturePageOriginX[0])) /
                inspectorW;
            float v0 = (float)(unsigned short)(band + t.texV - g_TexturePageOriginY[0]) / inspectorH;
            float u1 = u0 + (float)t.width / inspectorW, v1 = v0 + (float)t.height / inspectorH;
            const unsigned int flags = SpriteBuildFlags(t.flags);
            if (flags & SPRITE_FLAG_MIRROR_U) std::swap(u0, u1);
            if (flags & SPRITE_FLAG_MIRROR_V) std::swap(v0, v1);
            dx->DrawSprite(x, y, t.width * sx, t.height * sy, u0, v0, u1, v1,
                           ((DWORD)(o.opacity * 255 / 100) << 24) | rgb, inspectorTint, MARNI_SAMPLER_POINT);
        }
        if ((o.layers & INSPECT_BOUNDS) || selected) {
            DWORD color = selected ? 0xffffffff : 0x99000000 | rgb;
            float w = t.width * sx, h = t.height * sy;
            dx->DrawLine(x, y, x + w, y, sx, color);
            dx->DrawLine(x + w, y, x + w, y + h, sx, color);
            dx->DrawLine(x + w, y + h, x, y + h, sx, color);
            dx->DrawLine(x, y + h, x, y, sx, color);
            if (selected) {
                char label[48];
                snprintf(label, sizeof(label), "Mask %d Z %u", i, (unsigned)entry.posData);
                RenderInspectorText((std::max)(0, (std::min)(200, (int)(x / sx))),
                                    (std::max)(10, (std::min)(220, (int)(y / sy))), label);
            }
        }
    }
}

void inspector_label(const CollDbgView& v, int x, int y, int z, const char* label, float sx, float sy)
{
    float depth = CollDbg_Depth(v, (float)x, (float)y, (float)z), px, py;
    if (depth < COLL_DBG_NEAR) return;
    CollDbg_ProjectAt(v, (float)x, (float)y, (float)z, depth, &px, &py);
    if (px < 0 || py < 12 * sy || px > 300 * sx || py > 232 * sy) return;
    CollDbg_Flush();
    RenderInspectorText((int)(px / sx), (int)(py / sy), label);
}

void inspector_area(const CollDbgView& v, int slot, int handler, int flags, int x, int z, int w, int d,
                    bool selected, float sx, float sy)
{
    float r = 0.73f, g = 0.63f, b = 1.0f;
    if (handler == -1) {
        r = 1;
        g = 0.55f;
        b = 0.51f;
    }
    else if (handler == 1 || handler == 5 || handler == 6) {
        r = 0.96f;
        g = 0.74f;
        b = 0.38f;
    }
    else if (handler == 3 || handler == 4 || handler == 13 || handler == 15) {
        r = 0.38f;
        g = 0.9f;
        b = 0.7f;
    }
    if (selected) r = g = b = 1;
    const int y = g_iCollisionDebugY;
    const int x1 = x + w, z1 = z + d;
    const int points[4][2] = {{x, z}, {x1, z}, {x1, z1}, {x, z1}};
    // Dashed button zones, solid automatic triggers; IDs match the panel.
    for (int i = 0; i < 4; i++) {
        const int* a = points[i];
        const int* c = points[(i + 1) % 4];
        const float dx = (float)(c[0] - a[0]), dz = (float)(c[1] - a[1]);
        int n = (flags & 128) ? (std::max)(1, (int)(sqrtf(dx * dx + dz * dz) / 180.0f)) : 1;
        n = (std::min)(n, 128);
        for (int k = 0; k < n; k += ((flags & 128) ? 2 : 1))
            CollDbg_WorldLine(v, y, a[0] + (c[0] - a[0]) * k / n, a[1] + (c[1] - a[1]) * k / n,
                              a[0] + (c[0] - a[0]) * (k + 1) / n, a[1] + (c[1] - a[1]) * (k + 1) / n, r, g, b,
                              selected ? 2 * sx : sx);
    }
    char text[24];
    snprintf(text, sizeof(text), handler == -1 ? "P%d" : "#%d", handler == -1 ? slot - 24 : slot);
    inspector_label(v, x + w / 2, y, z + d / 2, text, sx, sy);
}
} // namespace

void TestMode_ClearOverlayCache(void)
{
    if (inspectorTint && Marni_DX()) Marni_DX()->DestroyTexture(inspectorTint);
    inspectorTint = inspectorSource = MARNI_NULL_HANDLE;
    inspectorTried = false;
    inspectorW = inspectorH = 0;
    inspectorBoxes.clear();
    inspectorEdges.clear();
}

void TestMode_DrawOverlay(void)
{
    const InspectorOverlay& o = TestMode_Overlay();
    if (!TestMode_Active() || !o.layers || !g_playingGameFlag || !g_RdtPointer || g_openMenuFlag ||
        g_debugMenuOpen || plat_video_is_active() || (g_main_state_flags & MSF_ROOM_TRANSITION) ||
        Feedback_IsOpen())
        return;
    s_dx = Marni_DX();
    if (!s_dx) return;
    float sx, sy;
    MarniGetRenderScale(&sx, &sy);
    s_viewW = 320 * sx;
    s_viewH = 240 * sy;
    CollDbgView v;
    v.cx = (float)g_SubpixelOffsetX * sx;
    v.cy = (float)g_SubpixelOffsetY * sy;
    if (!CollDbg_BuildView(v, sx)) return;
    s_triCount = s_vtxCursor = 0;
    inspector_masks(s_dx, o, sx, sy);
    if ((o.layers & INSPECT_COLLISION) && g_RdtPointer->boundaries) {
        const RDT_BoundaryHeader* hdr = (const RDT_BoundaryHeader*)g_RdtPointer->boundaries;
        if (hdr->group[0] && hdr->group[4]) {
            std::vector<InspectorBox> boxes;
            const int flags = *((unsigned char*)&g_playerEntity + 0xdc);
            for (RDT_Boundary* rec = hdr->group[0]; rec < hdr->group[4]; rec++) {
                int shape = rec->type & 255;
                if ((shape != 1 && shape != 3 && shape != 5) || (shape == 5 && (flags & 0x10)) ||
                    ((flags & 4) && !(rec->flags & 0x100)) || CollDbg_IsDuplicate(rec, hdr->group[0]))
                    continue;
                int x0 = (unsigned short)rec->xMin, z0 = (unsigned short)rec->zMin,
                    x1 = (unsigned short)rec->xMax, z1 = (unsigned short)rec->zMax;
                if (shape == 3)
                    CollDbg_WorldCircle(v, g_iCollisionDebugY, (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, 1,
                                        0.47f, 0.47f, sx);
                else if (o.layers & INSPECT_RAW_COLLISION)
                    CollDbg_WorldRect(v, g_iCollisionDebugY, x0, z0, x1, z1, 1, 0.47f, 0.47f, sx);
                else if (x1 > x0 && z1 > z0)
                    boxes.push_back({x0, z0, x1, z1});
            }
            if (!(o.layers & INSPECT_RAW_COLLISION)) {
                inspector_outline(boxes);
                for (const auto& e : inspectorEdges)
                    CollDbg_WorldLine(v, g_iCollisionDebugY, e.x0, e.z0, e.x1, e.z1, 1, 0.47f, 0.47f, sx);
            }
        }
    }
    if (o.layers & INSPECT_ACTIONS) {
        for (int i = 0; i < 24; i++) {
            const unsigned char* e = g_RoomActionTable + i * 12;
            if (!e[0]) continue;
            const unsigned short* zone = *(const unsigned short* const*)(e + 8);
            if (zone)
                inspector_area(v, i, e[0], e[1], zone[0], zone[1], zone[2], zone[3], i == o.action, sx, sy);
        }
        for (int i = 0; i < g_RdtPointer->omodel_slot_count && i < 8; i++) {
            const unsigned char* e = (const unsigned char*)g_omodel_table[i];
            if (!e || !(e[0] & 1)) continue;
            int x = *(const int*)(e + 0x34), z = *(const int*)(e + 0x3c), w = *(const short*)(e + 0x8a),
                d = *(const short*)(e + 0x8e);
            inspector_area(v, 24 + i, -1, 64, x - w, z - d, 2 * w, 2 * d, 24 + i == o.action, sx, sy);
        }
        int x = (unsigned short)g_playerEntity.position.x, z = (unsigned short)g_playerEntity.position.z;
        float a = g_playerEntity.directionAngle * 6.2831853f / 4096;
        int px = x + (int)(600 * cosf(a)), pz = z - (int)(600 * sinf(a));
        CollDbg_WorldLine(v, g_iCollisionDebugY, x, z, px, pz, 1, 1, 1, sx);
        CollDbg_WorldCircle(v, g_iCollisionDebugY, px, pz, 55, 1, 1, 1, sx);
    }
    CollDbg_Flush();
    RenderInspectorText(4, 4, "INSPECTOR");
}
