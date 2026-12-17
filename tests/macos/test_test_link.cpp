// test_test_link.cpp - the POSIX test link (src/platform/linux/test_link.cpp)
// over a real loopback socket: lines in, replies out, newest client wins.
#include "test.h"

#include "platform/platform.h"

#include <arpa/inet.h>
#include <netinet/in.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static char s_lines[8][64];
static int s_lineCount;

static void OnLine(const char* line)
{
    if (s_lineCount < 8) snprintf(s_lines[s_lineCount++], 64, "%s", line);
    if (strcmp(line, "ping") == 0) plat_test_link_send("pong\n");
}

static int Connect(int port)
{
    int fd = socket(AF_INET, SOCK_STREAM, 0);
    struct sockaddr_in a;
    memset(&a, 0, sizeof(a));
    a.sin_family = AF_INET;
    a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    a.sin_port = htons((unsigned short)port);
    if (connect(fd, (struct sockaddr*)&a, sizeof(a)) != 0) { close(fd); return -1; }
    return fd;
}

static void PollUntil(int count)
{
    for (int i = 0; i < 200 && s_lineCount < count; i++) {
        plat_test_link_poll(OnLine);
        usleep(5000);
    }
}

TEST(test_link_delivers_lines_and_replies_to_the_newest_client)
{
    const int port = 47000 + (int)(getpid() % 1000);
    CHECK(plat_test_link_open(port));

    int first = Connect(port);
    CHECK(first >= 0);
    const char msg[] = "tap 13\r\nping\npartial";
    CHECK(send(first, msg, sizeof(msg) - 1, 0) == (ssize_t)(sizeof(msg) - 1));
    s_lineCount = 0;
    PollUntil(2);
    CHECK_EQ(s_lineCount, 2);
    CHECK(strcmp(s_lines[0], "tap 13") == 0);
    CHECK(strcmp(s_lines[1], "ping") == 0);
    char reply[16] = {};
    CHECK(recv(first, reply, sizeof(reply) - 1, 0) == 5);
    CHECK(strcmp(reply, "pong\n") == 0);
    const int firstId = plat_test_link_client_id();

    // A reconnecting harness replaces the old client.
    int second = Connect(port);
    CHECK(second >= 0);
    CHECK(send(second, "state\n", 6, 0) == 6);
    PollUntil(3);
    CHECK_EQ(s_lineCount, 3);
    CHECK(strcmp(s_lines[2], "state") == 0);
    CHECK(plat_test_link_client_id() == firstId + 1);
    char eof[4];
    CHECK(recv(first, eof, sizeof(eof), 0) == 0);

    close(first);
    close(second);
}
