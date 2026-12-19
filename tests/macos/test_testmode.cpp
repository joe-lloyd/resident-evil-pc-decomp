// test_testmode.cpp - the test-mode pipeline the playtest driver relies on:
// a harness command goes in over the link, TestMode_Tick (which the platform
// main loop must call once per movie or game frame) answers it, sends the
// game state, and turns held keys into keyboard state the game reads.
#include "test.h"

#include "Globals.h"
#include "game/TestMode.h"
#include "platform/platform.h"

#include <arpa/inet.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

#include <string>

static int ConnectTo(int port)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in a;
    memset(&a, 0, sizeof(a));
    a.sin_family = AF_INET;
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    a.sin_port = htons((unsigned short)port);
    if (connect(fd, (struct sockaddr*)&a, sizeof(a)) != 0) { close(fd); return -1; }
    fcntl(fd, F_SETFL, fcntl(fd, F_GETFL, 0) | O_NONBLOCK);
    return fd;
}

// Tick like the main loop does until `want` shows up in what the game sent.
static bool TickUntil(int fd, std::string& got, const char* want)
{
    for (int i = 0; i < 400; i++) {
        TestMode_Tick(0);
        char buf[65536];
        ssize_t n = recv(fd, buf, sizeof(buf), 0);
        if (n > 0) got.append(buf, (size_t)n);
        if (got.find(want) != std::string::npos) return true;
        usleep(5000);
    }
    return false;
}

TEST(test_mode_answers_the_harness_and_drives_the_keyboard)
{
    const int port = 48000 + (int)(getpid() % 1000);
    CHECK(TestMode_Start(port));
    CHECK(TestMode_Active());

    int fd = ConnectTo(port);
    CHECK(fd >= 0);
    const char cmds[] = "ping harness-1\ndown 38\n";
    CHECK(send(fd, cmds, sizeof(cmds) - 1, 0) == (ssize_t)(sizeof(cmds) - 1));

    std::string got;
    CHECK(TickUntil(fd, got, "\"token\":\"harness-1\""));
    CHECK(TickUntil(fd, got, "\"t\":\"state\""));
    CHECK(got.find("\"player\":{") != std::string::npos);
    CHECK(got.find("\"bgm\":{") != std::string::npos);
    // The held key reaches the keyboard the game polls, and only it does.
    CHECK((plat_key_state(VK_UP) & 0x8000) != 0);
    CHECK((plat_key_state(VK_DOWN) & 0x8000) == 0);

    CHECK(send(fd, "up 38\n", 6, 0) == 6);
    for (int i = 0; i < 50 && (plat_key_state(VK_UP) & 0x8000) != 0; i++) {
        TestMode_Tick(0);
        usleep(5000);
    }
    CHECK((plat_key_state(VK_UP) & 0x8000) == 0);
    close(fd);
}
