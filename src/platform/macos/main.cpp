// main.cpp - macOS entry point.
//
// The macOS build shares the Linux SDL2/OpenGL/ffmpeg backends
// (src/platform/linux/) and differs from src/platform/linux/main.cpp in three
// ways:
//   * the GL 3.3 core context must be requested forward-compatible, or macOS
//     hands out a legacy 2.1 context;
//   * the working directory is moved to the game folder (plat_exe_dir), so
//     crash.log and re1.lock land beside config.ini even when the app is
//     started from Finder with "/" as its working directory;
//   * every call into game code runs on a stack inside the guest window
//     (src/platform/addr32.h), so the game can store the address of a local
//     in a 4-byte slot exactly as the 32-bit original did. The SDL event pump
//     and frame limiter stay on the native stack.
#include <SDL2/SDL.h>

#include <limits.h>
#include <sys/stat.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <mach-o/dyld.h>

#include "Globals.h"
#include "game/Feedback.h"
#include "game/TestMode.h"
#include "platform/guest_context.h"
#include "platform/platform.h"
#include "system/AssetPath.h"
#include "system/ConfigFile.h"
#include "marni/MarniDX.h"
#include "marni/MarniGLFuncs.h"
#include "marni/MarniSystem.h"

// 0x00441f26: the original's frame interval, 0x21 == 33 ms == 30 ticks/s.
static const int kFrameIntervalMs = 33;

// ---------------------------------------------------------------------------
// Guest stack
// ---------------------------------------------------------------------------
static const size_t kGuestStackSize = 16u << 20;   // like the 8 MB main stack, doubled
static const size_t kGuestGuardSize = 16384;

static GuestContext s_nativeCtx;
static GuestContext s_guestCtx;
static void (*s_guestFn)(void) = NULL;

static void GuestTrampoline(void)
{
    for (;;) {
        s_guestFn();
        guest_context_switch(&s_guestCtx, &s_nativeCtx);
    }
}

static BOOL GuestStackInit(void)
{
    void* stack = plat_alloc_guarded_stacks(1, kGuestStackSize, kGuestGuardSize);
    if (stack == NULL) return FALSE;
    guest_context_init(&s_guestCtx, stack, kGuestStackSize, GuestTrampoline);
    return TRUE;
}

// Run `fn` to completion on the guest stack.
static void GuestCall(void (*fn)(void))
{
    s_guestFn = fn;
    guest_context_switch(&s_nativeCtx, &s_guestCtx);
}

// ---------------------------------------------------------------------------
// Game entry points, each run through GuestCall.
// ---------------------------------------------------------------------------
static SDL_Window* s_window = NULL;

// ---------------------------------------------------------------------------
// The title options menu's platform hooks (platform.h), as the Linux build
// has them: display changes are applied by the loop between two frames, and a
// restart ends the loop and re-executes the binary after the teardown.
// ---------------------------------------------------------------------------
static BOOL s_displayApplyPending = FALSE;
static BOOL s_restartRequested = FALSE;
extern void plat_single_instance_release(void);   // linux/config.cpp

void plat_display_request_apply(void)
{
    s_displayApplyPending = TRUE;
}

void plat_request_restart(void)
{
    s_restartRequested = TRUE;
    g_bQuitFlag = TRUE;
}

void plat_request_quit(void)
{
    g_bQuitFlag = TRUE;
}

BOOL plat_display_desktop_size(int* width, int* height)
{
    SDL_DisplayMode mode;
    if (SDL_GetDesktopDisplayMode(0, &mode) != 0) {
        if (width)  *width = 0;
        if (height) *height = 0;
        return FALSE;
    }
    if (width)  *width = mode.w;
    if (height) *height = mode.h;
    return TRUE;
}
static int s_loopResult = 1;
static BOOL s_graphicsReady = FALSE;

static int  s_testPort = 0;
static BOOL s_testModeOk = FALSE;

static void GameStartTestMode(void)
{
    s_testModeOk = TestMode_Start(s_testPort) ? TRUE : FALSE;
}

// The asset tree's Data folder exists. Without it every loader returns
// nothing and the game only falls over much later, on New Game.
static BOOL AssetTreePresent(char* where, size_t size)
{
    char probe[PATH_MAX];
    char norm[PATH_MAX];
    snprintf(where, size, "%s", GetAssetRoot());
    snprintf(probe, sizeof(probe), "%sData", GetAssetRoot());
    struct stat st;
    return stat(plat_normalize_path(probe, norm, sizeof(norm)), &st) == 0 &&
           S_ISDIR(st.st_mode) ? TRUE : FALSE;
}

static void GameLoadConfig(void)
{
    ConfigFile_EnsureExists();
    ConfigFile_Load();
}

static void GameStart(void)
{
    g_hWnd = s_window;

    // Windows brings the sound system up from WM_CREATE; there is no window
    // procedure here, so do it explicitly (see the Linux main.cpp).
    StartSoundSystemAsync(g_hWnd);

    // 0x004414f6: allocate the guard-paged task stacks before any task runs.
    TaskScheduler_Init();

    InitializeMarniSystem();
    s_graphicsReady = IsGraphicsSystemReadyForOperation() ? TRUE : FALSE;
}

// Test mode is serviced after every movie frame and every game frame, exactly
// where src/platform/win32/main.cpp calls it: TestMode_Tick is the only place
// the test link is polled and injected keys are applied.
static void GameFrame(void)
{
    s_loopResult = main_loop();
    TestMode_Tick(1);
}

static void GameVideoFrame(void)
{
    UpdateVideoPlayback();
    TestMode_Tick(0);
}

static void GameShutdown(void)
{
    CleanupVideoConfigAndSaveAllSettings();
    MarniDX_DestroyGlobal();
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
int main(int argc, char** argv)
{
    char gameDir[PATH_MAX];
    if (plat_exe_dir(gameDir, sizeof(gameDir))) {
        if (chdir(gameDir) != 0) {
            fprintf(stderr, "[RE1] cannot enter the game folder %s\n", gameDir);
        }
    }

    crashlog_install();
    if (!GuestStackInit()) {
        fprintf(stderr, "[RE1] cannot allocate the game stack\n");
        return 1;
    }

    // --capture <file> [frames]: dump the back buffer after `frames` presented
    // frames, then exit. --press <scancode> <frame> [hold]: inject a key press.
    // Same test hooks as the Linux build (docs/LINUX_PORT.md).
    const char* capturePath = NULL;
    int captureFrame = 120;
    struct PressEvent { int scancode; int frame; int hold; };
    PressEvent presses[16];
    int pressCount = 0;
    // --test-port <n>: test mode (src/game/TestMode.cpp), as on Windows.
    int testPort = 0;

    for (int i = 1; i < argc; ++i) {
        if (strcmp(argv[i], "--test-port") == 0 && i + 1 < argc) {
            testPort = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--god") == 0) {
            DevCheat_SetGod(1);   // playtesting, as on Windows (TestMode.h)
        } else if (strcmp(argv[i], "--boot") == 0 && i + 1 < argc) {
            // chris | jill | rebecca [:stage:room]: skip straight to gameplay.
            if (!DevBoot_Configure(argv[++i])) {
                fprintf(stderr, "[RE1] --boot expects chris, jill or rebecca, optionally :stage:room\n");
                return 64;
            }
        } else if (strcmp(argv[i], "--feedback") == 0) {
            Feedback_Enable();
        } else if (strcmp(argv[i], "--mode") == 0 && i + 1 < argc) {
            Config_OverrideGameMode(argv[++i]);
        } else if (strcmp(argv[i], "--capture") == 0 && i + 1 < argc) {
            capturePath = argv[++i];
            if (i + 1 < argc && argv[i + 1][0] != '-') captureFrame = atoi(argv[++i]);
        } else if (strcmp(argv[i], "--press") == 0 && i + 2 < argc && pressCount < 16) {
            presses[pressCount].scancode = atoi(argv[++i]);
            presses[pressCount].frame = atoi(argv[++i]);
            presses[pressCount].hold = 3;
            if (i + 1 < argc && argv[i + 1][0] != '-') {
                presses[pressCount].hold = atoi(argv[++i]);
            }
            ++pressCount;
        }
    }

    // Test runs may run side by side, so they skip the single-instance check.
    if (testPort == 0 && !plat_single_instance_check()) {
        fprintf(stderr, "[RE1] RESIDENT EVIL is already running.\n");
        return 3;
    }
    if (testPort != 0) {
        s_testPort = testPort;
        GuestCall(GameStartTestMode);
        if (!s_testModeOk) {
            fprintf(stderr, "[RE1] test mode could not open port %d\n", testPort);
            return 1;
        }
    }

    GuestCall(GameLoadConfig);

    char assetRoot[PATH_MAX];
    if (!AssetTreePresent(assetRoot, sizeof(assetRoot))) {
        char msg[PATH_MAX + 512];
        snprintf(msg, sizeof(msg),
                 "The game data was not found.\n\nLooked for the asset tree in:\n%s\n\n"
                 "Put the USA folder (migrated with the asset migrator) beside "
                 "ResidentEvil.app, or set [Assets] Path in config.ini.", assetRoot);
        fprintf(stderr, "[RE1] %s\n", msg);
        SDL_ShowSimpleMessageBox(SDL_MESSAGEBOX_ERROR, "RESIDENT EVIL", msg, NULL);
        return 2;
    }

    const int width  = (int)g_dwScreenWidth;
    const int height = (int)g_dwScreenHeight;

    if (SDL_Init(SDL_INIT_VIDEO) != 0) {
        fprintf(stderr, "SDL_Init failed: %s\n", SDL_GetError());
        return 1;
    }

    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_FLAGS, SDL_GL_CONTEXT_FORWARD_COMPATIBLE_FLAG);
    SDL_GL_SetAttribute(SDL_GL_DOUBLEBUFFER, 1);
    SDL_GL_SetAttribute(SDL_GL_DEPTH_SIZE, 24);

    Uint32 flags = SDL_WINDOW_OPENGL | SDL_WINDOW_SHOWN;
    s_window = SDL_CreateWindow("RESIDENT EVIL", SDL_WINDOWPOS_CENTERED,
                                SDL_WINDOWPOS_CENTERED, width, height, flags);
    if (s_window == NULL) {
        fprintf(stderr, "SDL_CreateWindow failed: %s\n", SDL_GetError());
        SDL_Quit();
        return 1;
    }
    if (g_bFullScreen) {
        SDL_SetWindowFullscreen(s_window, SDL_WINDOW_FULLSCREEN_DESKTOP);
    }

    SDL_GLContext ctx = SDL_GL_CreateContext(s_window);
    if (ctx == NULL) {
        fprintf(stderr, "SDL_GL_CreateContext failed: %s\n", SDL_GetError());
        SDL_DestroyWindow(s_window);
        SDL_Quit();
        return 1;
    }
    SDL_GL_MakeCurrent(s_window, ctx);
    SDL_GL_SetSwapInterval(g_bVSync ? 1 : 0);

    if (!MarniGL_LoadFunctions((void* (*)(const char*))SDL_GL_GetProcAddress)) {
        fprintf(stderr, "failed to resolve GL entry points\n");
        SDL_GL_DeleteContext(ctx);
        SDL_DestroyWindow(s_window);
        SDL_Quit();
        return 1;
    }

    printf("[RE1] GL %s | %s\n",
           (const char*)glGetString(GL_VERSION),
           (const char*)glGetString(GL_RENDERER));

    GuestCall(GameStart);
    if (!s_graphicsReady) {
        fprintf(stderr, "graphics system failed to initialize\n");
        SDL_GL_DeleteContext(ctx);
        SDL_DestroyWindow(s_window);
        SDL_Quit();
        return 1;
    }

    g_bWindowFocused = TRUE;
    g_bWindowActive  = TRUE;
    g_bQuitFlag      = FALSE;

    g_dwGameTimer1 = plat_time_ms();
    int running = 1;
    int presented = 0;

    while (running) {
        for (int p = 0; p < pressCount; ++p) {
            if (presented == presses[p].frame || presented == presses[p].frame + presses[p].hold) {
                const BOOL down = presented == presses[p].frame;
                SDL_Event ev = {};
                ev.type = down ? SDL_KEYDOWN : SDL_KEYUP;
                ev.key.type = ev.type;
                ev.key.state = down ? SDL_PRESSED : SDL_RELEASED;
                ev.key.keysym.scancode = (SDL_Scancode)presses[p].scancode;
                ev.key.keysym.sym = SDL_GetKeyFromScancode((SDL_Scancode)presses[p].scancode);
                SDL_PushEvent(&ev);
            }
        }

        SDL_Event e;
        while (SDL_PollEvent(&e)) {
            switch (e.type) {
            case SDL_QUIT:
                running = 0;
                break;
            case SDL_WINDOWEVENT:
                // 0x004411e2 (WM_ACTIVATE): the focus flag, and the sounds
                // paused with the game.
                if (e.window.event == SDL_WINDOWEVENT_FOCUS_GAINED) {
                    g_bWindowFocused = TRUE;
                    GuestCall(ResumePausedSounds);
                }
                else if (e.window.event == SDL_WINDOWEVENT_FOCUS_LOST) {
                    g_bWindowFocused = FALSE;
                    GuestCall(PauseSounds);
                }
                else if (e.window.event == SDL_WINDOWEVENT_CLOSE) running = 0;
                else if (e.window.event == SDL_WINDOWEVENT_SIZE_CHANGED) {
                    // A fullscreen switch lands asynchronously; let the
                    // backend re-read the drawable size.
                    MarniDX* dx = Marni_DX();
                    if (dx != NULL) dx->HandleWindowMessage(NULL, WM_SIZE, 0, 0);
                }
                break;
            case SDL_KEYDOWN:
                plat_key_event(e.key.keysym.scancode, TRUE);
                if (Feedback_Key(e.key.keysym.scancode == SDL_SCANCODE_F9 ? VK_F9 : (e.key.keysym.sym == SDLK_ESCAPE ? VK_ESCAPE : 0), e.key.repeat != 0)) {
                    if (e.key.keysym.sym == SDLK_RETURN) plat_text_input_event(13);
                    if (e.key.keysym.sym == SDLK_ESCAPE) plat_text_input_event(27);
                    if (e.key.keysym.sym == SDLK_BACKSPACE) plat_text_input_event(8);
                    if (e.key.keysym.sym == SDLK_TAB) plat_text_input_event(9);
                }
                break;
            case SDL_TEXTINPUT:
                for (const unsigned char* c = (const unsigned char*)e.text.text; *c; c++)
                    plat_text_input_event(*c);
                break;
            case SDL_KEYUP:
                plat_key_event(e.key.keysym.scancode, FALSE);
                break;
            default:
                break;
            }
        }

        if (!running || g_bQuitFlag) break;

        // Display settings changed in the title screen's options menu
        // (platform.h): applied here, between two frames.
        if (s_displayApplyPending) {
            s_displayApplyPending = FALSE;
            MarniDX* dx = Marni_DX();
            if (dx != NULL) {
                dx->ChangeDisplayMode(g_dwScreenWidth, g_dwScreenHeight, g_bFullScreen);
            }
            if (!g_bFullScreen) {
                SDL_SetWindowPosition(s_window, SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED);
            }
            SDL_ShowCursor(g_bFullScreen ? SDL_DISABLE : SDL_ENABLE);
            SDL_GL_SetSwapInterval(g_bVSync ? 1 : 0);
        }
        // Losing focus pauses the game, as in the original. Test mode and
        // capture runs keep advancing so they work in the background.
        if (!g_bWindowFocused && capturePath == NULL && !TestMode_Active()) {
            SDL_Delay(1);
            continue;
        }

        DWORD now = plat_time_ms();

        // 0x00441f0c: the frame limiter. Skip a tick that arrives early.
        BOOL bSkipFrame = FALSE;
        if (g_bUseFrameSkip == 1) {
            if (!g_bFrameSkipDetected) {
                if ((int)(kFrameIntervalMs + g_dwGameTimer1) > (int)now &&
                    (int)(g_dwGameTimer1 - 0x10000) < (int)now) {
                    bSkipFrame = TRUE;
                }
            }
        } else {
            if ((int)(g_dwGameTimer1 + 16) > (int)now &&
                (int)(g_dwGameTimer1 - 0x10000) < (int)now) {
                bSkipFrame = TRUE;
            }
        }
        if (bSkipFrame) {
            SDL_Delay(1);
            continue;
        }

        g_dwGameTimer1 = now;

        if (capturePath != NULL && ++presented >= captureFrame) {
            MarniDX* dx = Marni_DX();
            void* pixels = NULL;
            DWORD cw = 0, ch = 0;
            if (dx != NULL && dx->CaptureBackbufferToRGBA(&pixels, &cw, &ch) && pixels != NULL) {
                FILE* f = fopen(capturePath, "wb");
                if (f != NULL) {
                    fprintf(f, "RE1CAP %u %u\n", (unsigned)cw, (unsigned)ch);
                    fwrite(pixels, 1, (size_t)cw * ch * 4, f);
                    fclose(f);
                    printf("[RE1] captured frame %d -> %s (%ux%u)\n",
                           presented, capturePath, (unsigned)cw, (unsigned)ch);
                }
                free(pixels);
            } else {
                fprintf(stderr, "[RE1] capture failed\n");
            }
            break;
        }

        // 0x00441dfe: FMV playback runs the video state machine instead of
        // the game while a movie is up.
        if (g_bMCINotifyEnabled) {
            if (g_bMCINotifyFlag) {
                GuestCall(GameVideoFrame);
                continue;
            }
            g_bMCINotifyFlag = TRUE;
        }

        GuestCall(GameFrame);
        if (s_loopResult == 0) break;

        if ((int)(g_dwSystemTimer1 + 1000) < (int)now) {
            g_dwSystemTimer1 = now;
        }
    }

    GuestCall(GameShutdown);
    SDL_GL_DeleteContext(ctx);
    SDL_DestroyWindow(s_window);
    SDL_Quit();

    if (s_restartRequested) {
        // The single-instance lock is an flock on an open descriptor, which
        // exec would carry into the new image, so release it first.
        plat_single_instance_release();
        char self[PATH_MAX];
        uint32_t size = sizeof(self);
        if (_NSGetExecutablePath(self, &size) == 0) execv(self, argv);
        perror("[RE1] restart failed");
        return 1;
    }
    return 0;
}
