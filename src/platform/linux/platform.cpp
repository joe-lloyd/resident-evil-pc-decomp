// platform.cpp - Linux implementation of the platform services.
//
// Counterpart of src/platform/win32/platform.cpp. SDL2 provides the window,
// keyboard and timing; everything else is plain POSIX.
//
// The keyboard path reproduces Win32 GetAsyncKeyState's two bits: 0x8000 when
// the key is held, 0x0001 when it went down since the previous query of that
// key. The second bit is why the OptionsMenu rebinding scan works, so it is
// tracked per virtual key here rather than derived from SDL's own edge state.
#include "../platform.h"
#include <time.h>

#include <SDL2/SDL.h>

#include <dirent.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <unistd.h>

#include <string>
#include <unordered_map>

// Port addition: feedback editor input, no original address.
static BOOL s_textActive = FALSE;
static unsigned char s_textQueue[256];
static unsigned int s_textRead = 0, s_textWrite = 0;
static unsigned char s_textSuppressed[256];

BOOL plat_text_input_active(void) { return s_textActive; }
BOOL plat_text_input_key(int vk, BOOL down)
{
    BOOL consumed = s_textActive || s_textSuppressed[vk & 255];
    if (!down) s_textSuppressed[vk & 255] = 0;
    return consumed;
}
void plat_text_input_event(int c)
{
    if (!s_textActive || c <= 0 || c > 126) return;
    if (s_textWrite - s_textRead < sizeof(s_textQueue))
        s_textQueue[s_textWrite++ % sizeof(s_textQueue)] = (unsigned char)c;
}
int plat_text_input_read(void)
{
    if (s_textRead == s_textWrite) return 0;
    return s_textQueue[s_textRead++ % sizeof(s_textQueue)];
}

// ---------------------------------------------------------------------------
// Keyboard
// ---------------------------------------------------------------------------

// Map a Win32 virtual-key code onto an SDL scancode. The game's bindings use
// letters/digits (ASCII == VK) plus a small set of named keys.
static SDL_Scancode VkToScancode(int vk)
{
    if (vk >= 'A' && vk <= 'Z')  return (SDL_Scancode)(SDL_SCANCODE_A + (vk - 'A'));
    if (vk >= '0' && vk <= '9')  return (SDL_Scancode)(SDL_SCANCODE_1 + (vk - '0'));

    switch (vk) {
    case VK_SHIFT:    return SDL_SCANCODE_LSHIFT;
    case VK_CONTROL:  return SDL_SCANCODE_LCTRL;
    case VK_RETURN:   return SDL_SCANCODE_RETURN;
    case VK_ESCAPE:   return SDL_SCANCODE_ESCAPE;
    case VK_SPACE:    return SDL_SCANCODE_SPACE;
    case VK_LEFT:     return SDL_SCANCODE_LEFT;
    case VK_UP:       return SDL_SCANCODE_UP;
    case VK_RIGHT:    return SDL_SCANCODE_RIGHT;
    case VK_DOWN:     return SDL_SCANCODE_DOWN;
    case VK_SNAPSHOT: return SDL_SCANCODE_PRINTSCREEN;
    case VK_F1:       return SDL_SCANCODE_F1;
    case VK_F6:       return SDL_SCANCODE_F6;
    case VK_F8:       return SDL_SCANCODE_F8;
    case VK_F9:       return SDL_SCANCODE_F9;
    default:          return SDL_SCANCODE_UNKNOWN;
    }
}

// Key state is tracked here rather than read from SDL_GetKeyboardState: SDL
// only updates that array from events its *backend* delivers, so a synthetic
// SDL_PushEvent (used by the --press test hook) would never show up. The window
// loop forwards every key event through plat_key_event instead.
static unsigned char s_keyDown[SDL_NUM_SCANCODES];
static unsigned char s_keyPrev[256];

void plat_key_event(int scancode, BOOL down)
{
    if (scancode < 0 || scancode >= SDL_NUM_SCANCODES) return;
    s_keyDown[scancode] = down ? 1 : 0;
    if (!down) {
        // A new press after release must work even when no game polling ran
        // between the events, as with a debug key held through editor close.
        for (int vk = 0; vk < 256; vk++) {
            if (s_textSuppressed[vk] && VkToScancode(vk) == scancode) {
                s_textSuppressed[vk] = 0;
                s_keyPrev[vk] = 0;
            }
        }
    }
}

// Test-mode injection (see platform.h), indexed by virtual-key code. While
// exclusive, the keyboard is ignored and only injected keys count.
static BOOL          s_injectExclusive = FALSE;
static unsigned char s_injected[256];

void plat_key_inject_exclusive(BOOL on)
{
    s_injectExclusive = on;
    memset(s_injected, 0, sizeof(s_injected));
}

void plat_key_inject(int vk, BOOL down)
{
    s_injected[vk & 0xFF] = down ? 1 : 0;
}

int plat_key_state(int vk)
{
    if (vk < 0 || vk > 255) return 0;

    SDL_Scancode sc = VkToScancode(vk);
    int down = (sc != SDL_SCANCODE_UNKNOWN) ? s_keyDown[sc] : 0;
    if (s_injectExclusive) down = s_injected[vk];
    if (s_textActive) return 0;
    if (s_textSuppressed[vk]) {
        if (!down) s_textSuppressed[vk] = 0;
        s_keyPrev[vk] = (unsigned char)down;
        return 0;
    }
    int edge = (down && !s_keyPrev[vk]) ? 1 : 0;
    s_keyPrev[vk] = (unsigned char)down;

    return (down ? 0x8000 : 0) | edge;
}

void plat_key_flush(void)
{
    // Drop every pending "went down" edge, like querying 0..255 on Win32.
    for (int vk = 0; vk < 256; vk++) {
        plat_key_state(vk);   // updates s_keyPrev and discards the edge
    }
}

// ---------------------------------------------------------------------------
// Time
// ---------------------------------------------------------------------------

DWORD plat_time_ms(void)
{
    return (DWORD)SDL_GetTicks();
}

// ---------------------------------------------------------------------------
// Filesystem
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Path normalization
//
// The game's path literals were written for NTFS: backslash separators and
// whatever case the retail installer used ("data\fontus.tim"), while the asset
// tree on disk is "./assets/USA/Data/fontus.tim". Convert separators and match
// each existing component case-insensitively; leave the tail alone so a
// directory can still be created by its requested name.
// ---------------------------------------------------------------------------

static std::string ResolveCaseInsensitive(const std::string& input)
{
    std::string path = input;
    for (char& c : path) {
        if (c == '\\') c = '/';
    }

    std::string out;
    size_t i = 0;
    if (path.rfind("./", 0) == 0) { out = "./"; i = 2; }
    else if (!path.empty() && path[0] == '/') { out = "/"; i = 1; }

    while (i <= path.size()) {
        size_t slash = path.find('/', i);
        size_t end = (slash == std::string::npos) ? path.size() : slash;
        std::string comp = path.substr(i, end - i);

        if (!comp.empty() && comp != "..") {
            std::string candidate = out + comp;
            if (access(candidate.c_str(), F_OK) != 0) {
                const char* dir = out.empty() ? "." : out.c_str();
                DIR* d = opendir(dir);
                if (d != NULL) {
                    struct dirent* e;
                    while ((e = readdir(d)) != NULL) {
                        if (strcasecmp(e->d_name, comp.c_str()) == 0) {
                            candidate = out + e->d_name;
                            break;
                        }
                    }
                    closedir(d);
                }
            }
            out = candidate;
        } else if (!comp.empty()) {
            out += comp;   // ".."
        }

        if (slash == std::string::npos) break;
        out += '/';
        i = slash + 1;
    }
    return out;
}

const char* plat_normalize_path(const char* path, char* buffer, size_t size)
{
    if (path == NULL || buffer == NULL || size == 0) return path;

    static std::unordered_map<std::string, std::string> s_cache;
    auto it = s_cache.find(path);
    if (it == s_cache.end()) {
        it = s_cache.emplace(path, ResolveCaseInsensitive(path)).first;
    }

    strncpy(buffer, it->second.c_str(), size - 1);
    buffer[size - 1] = '\0';
    return buffer;
}

BOOL plat_path_is_absolute(const char* path)
{
    if (path == NULL || path[0] == '\0') return FALSE;
    if (path[0] == '/') return TRUE;                       // POSIX
    if (path[0] == '\\' && path[1] == '\\') return TRUE;   // UNC
    // Windows drive form, accepted on either platform so a config.ini written
    // on Windows still resolves sensibly.
    if (((path[0] >= 'A' && path[0] <= 'Z') || (path[0] >= 'a' && path[0] <= 'z'))
        && path[1] == ':' && (path[2] == '/' || path[2] == '\\')) {
        return TRUE;
    }
    return FALSE;
}

BOOL plat_mkdir(const char* path)
{
    char norm[1024];
    if (mkdir(plat_normalize_path(path, norm, sizeof(norm)), 0755) == 0) return TRUE;
    return (errno == EEXIST) ? TRUE : FALSE;
}

BOOL plat_dir_list(const char* path, PlatDirVisit visit, void* user)
{
    char norm[1024];
    const char* dirPath = plat_normalize_path(path, norm, sizeof(norm));
    DIR* d = opendir(dirPath);
    if (d == NULL) return FALSE;
    // readdir64 / stat64 for the reason given in plat_file_mtime: the plain
    // calls fail on 64-bit inode numbers in this 32-bit binary. macOS has no
    // readdir64; its plain readdir already carries 64-bit inodes.
#if defined(__APPLE__)
    struct dirent* e;
    while ((e = readdir(d)) != NULL) {
#else
    struct dirent64* e;
    while ((e = readdir64(d)) != NULL) {
#endif
        if (strcmp(e->d_name, ".") == 0 || strcmp(e->d_name, "..") == 0) continue;
        BOOL isDir = (e->d_type == DT_DIR) ? TRUE : FALSE;
        if (e->d_type == DT_UNKNOWN || e->d_type == DT_LNK) {
            char full[1280];
            struct stat64 st;
            snprintf(full, sizeof(full), "%s/%s", dirPath, e->d_name);
            isDir = (stat64(full, &st) == 0 && S_ISDIR(st.st_mode)) ? TRUE : FALSE;
        }
        visit(e->d_name, isDir, user);
    }
    closedir(d);
    return TRUE;
}

BOOL plat_file_write(const char* path, const void* data, size_t size)
{
    char norm[1024];
    FILE* f = fopen(plat_normalize_path(path, norm, sizeof(norm)), "wb");
    if (f == NULL) return FALSE;
    size_t written = fwrite(data, 1, size, f);
    fclose(f);
    return (written == size) ? TRUE : FALSE;
}

unsigned int plat_file_mtime(const char* path)
{
    char norm[1024];
    // stat64, not stat: this is a 32-bit binary, and plain stat fails with
    // EOVERFLOW on any file whose inode number does not fit 32 bits - which is
    // every file on a Windows drive mounted into WSL (/mnt/c). That read as
    // "no such file" here: saves showed no date, and the HD texture folder
    // (system/HdTextures.cpp) was reported missing.
    struct stat64 st;
    if (stat64(plat_normalize_path(path, norm, sizeof(norm)), &st) != 0) return 0;
    return (unsigned int)st.st_mtime;
}

void* plat_file_read_all(const char* path, size_t* outSize)
{
    char norm[1024];
    FILE* f = fopen(plat_normalize_path(path, norm, sizeof(norm)), "rb");
    if (f == NULL) return NULL;

    if (fseek(f, 0, SEEK_END) != 0) { fclose(f); return NULL; }
    long fileSize = ftell(f);
    if (fileSize < 0) { fclose(f); return NULL; }
    rewind(f);

    // Same rounding as the original loader.
    size_t alignedSize = (size_t)((fileSize & ~3L) + 0x10);
    void* buffer = malloc(alignedSize);
    if (buffer == NULL) { fclose(f); return NULL; }

    size_t got = fread(buffer, 1, (size_t)fileSize, f);
    fclose(f);
    if (got != (size_t)fileSize) { free(buffer); return NULL; }

    if (outSize != NULL) *outSize = (size_t)fileSize;
    return buffer;
}

// ---------------------------------------------------------------------------
// Diagnostics
// ---------------------------------------------------------------------------

void plat_debug_output(const char* s)
{
    if (s == NULL) return;
    fputs(s, stderr);
}

DWORD plat_env_get(const char* name, char* buffer, DWORD size)
{
    const char* v = getenv(name);
    if (v == NULL || buffer == NULL || size == 0) return 0;
    size_t n = strlen(v);
    if (n >= (size_t)size) n = (size_t)size - 1;
    memcpy(buffer, v, n);
    buffer[n] = '\0';
    return (DWORD)n;
}

// ---------------------------------------------------------------------------
// Audio device volume
//
// Windows caches and restores the system wave-out volume. There is no
// equivalent system-wide volume to save on Linux; the audio backend (Phase 6)
// owns mixing. No-ops until then.
// ---------------------------------------------------------------------------

void plat_audio_probe_and_cache_volume(void) {}
void plat_audio_restore_volume(void) {}

void plat_fatal(const char* message)
{
    fprintf(stderr, "RESIDENT EVIL: %s\n", message ? message : "(fatal)");
    SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "RESIDENT EVIL", message, NULL);
    exit(1);
}

// ---------------------------------------------------------------------------
// Window / cursor lifecycle
// ---------------------------------------------------------------------------

void plat_window_destroy(HWND window)
{
    if (window != NULL) SDL_DestroyWindow((SDL_Window*)window);
}

void plat_cursor_show(BOOL show)
{
    SDL_ShowCursor(show ? SDL_ENABLE : SDL_DISABLE);
}

void plat_text_input(BOOL on)
{
    s_textActive = on;
    s_textRead = s_textWrite = 0;
    for (int vk = 0; vk < 256; vk++) {
        SDL_Scancode sc = VkToScancode(vk);
        s_textSuppressed[vk] = sc != SDL_SCANCODE_UNKNOWN ? s_keyDown[sc] : 0;
    }
    if (on) SDL_StartTextInput(); else SDL_StopTextInput();
    plat_key_flush();
}
BOOL plat_mkdir_new(const char* path)
{
    char norm[4096];
    return mkdir(plat_normalize_path(path, norm, sizeof(norm)), 0755) == 0;
}

void plat_wall_time(char* iso, size_t isoSize, char* stamp, size_t stampSize)
{
    time_t now = time(NULL);
    struct tm utc;
    gmtime_r(&now, &utc);
    strftime(iso, isoSize, "%Y-%m-%dT%H:%M:%SZ", &utc);
    strftime(stamp, stampSize, "%Y%m%d-%H%M%S", &utc);
}
