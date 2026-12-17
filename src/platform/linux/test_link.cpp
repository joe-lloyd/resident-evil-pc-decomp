// test_link.cpp - POSIX side of the test link (port addition, test tooling).
//
// Counterpart of src/platform/win32/test_link.cpp, shared by the Linux and
// macOS builds: one localhost TCP client, polled once per frame, everything
// non-blocking. Output the socket cannot take now waits in s_out for later
// frames; the client is dropped only when s_out fills or nothing has moved for
// kStuckMs.
#include "../platform.h"

#include <arpa/inet.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <signal.h>
#include <string.h>
#include <sys/socket.h>
#include <unistd.h>

static const DWORD kStuckMs = 30000;

static int   s_listen = -1;
static int   s_client = -1;
static int   s_clientId = 0;     // bumped for every accepted client
static char  s_inbuf[4096];
static int   s_inlen = 0;
static char  s_out[256 * 1024];
static int   s_outLen = 0;
static DWORD s_outSince = 0;     // when s_out last emptied or moved

static void flush_out(void);

static void drop_client(void)
{
    if (s_client >= 0) close(s_client);
    s_client = -1;
    s_inlen = 0;
    s_outLen = 0;
}

static BOOL set_nonblocking(int fd)
{
    int flags = fcntl(fd, F_GETFL, 0);
    return flags >= 0 && fcntl(fd, F_SETFL, flags | O_NONBLOCK) == 0;
}

BOOL plat_test_link_open(int port)
{
    if (port <= 0 || port > 65535) return FALSE;
    // A client that disconnects mid-send must not kill the game.
    signal(SIGPIPE, SIG_IGN);

    s_listen = socket(AF_INET, SOCK_STREAM, 0);
    if (s_listen < 0) return FALSE;
    int yes = 1;
    setsockopt(s_listen, SOL_SOCKET, SO_REUSEADDR, &yes, sizeof(yes));

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = htons((unsigned short)port);
    if (bind(s_listen, (struct sockaddr*)&addr, sizeof(addr)) != 0 ||
        listen(s_listen, 1) != 0 || !set_nonblocking(s_listen)) {
        close(s_listen);
        s_listen = -1;
        return FALSE;
    }
    return TRUE;
}

int plat_test_link_client_id(void)
{
    return s_clientId;
}

// Hand every complete line in s_inbuf to on_line. Lines are copied out first:
// on_line may reply, and a failed reply drops the client and empties s_inbuf.
static void deliver_lines(void (*on_line)(const char* line))
{
    for (;;) {
        char* nl = (char*)memchr(s_inbuf, '\n', (size_t)s_inlen);
        if (nl == NULL) return;
        int len = (int)(nl - s_inbuf);
        char line[sizeof(s_inbuf)];
        memcpy(line, s_inbuf, (size_t)len);
        if (len > 0 && line[len - 1] == '\r') len--;
        line[len] = '\0';
        int consumed = (int)(nl - s_inbuf) + 1;
        memmove(s_inbuf, s_inbuf + consumed, (size_t)(s_inlen - consumed));
        s_inlen -= consumed;
        on_line(line);
        if (s_client < 0) return;
    }
}

void plat_test_link_poll(void (*on_line)(const char* line))
{
    if (s_listen < 0) return;
    flush_out();

    // The newest connection wins, so a harness that reconnects is never stuck
    // behind a stale client the game still thinks is alive.
    int incoming = accept(s_listen, NULL, NULL);
    if (incoming >= 0) {
        drop_client();
        s_client = incoming;
        s_clientId++;
        set_nonblocking(s_client);
#ifdef SO_NOSIGPIPE
        int yes = 1;
        setsockopt(s_client, SOL_SOCKET, SO_NOSIGPIPE, &yes, sizeof(yes));
#endif
    }

    while (s_client >= 0) {
        int room = (int)sizeof(s_inbuf) - s_inlen;
        if (room == 0) {
            // A full buffer with no newline is not a valid command; drop it.
            s_inlen = 0;
            room = (int)sizeof(s_inbuf);
        }
        ssize_t got = recv(s_client, s_inbuf + s_inlen, (size_t)room, 0);
        if (got > 0) {
            s_inlen += (int)got;
            deliver_lines(on_line);
            continue;
        }
        if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return;
        // Closed (0) or failed: lines already delivered stand, the rest goes.
        drop_client();
        return;
    }
}

// Send what the socket takes of s_out now; drop the client on an error, or
// when nothing has gone for kStuckMs.
static void flush_out(void)
{
    while (s_client >= 0 && s_outLen > 0) {
        ssize_t sent = send(s_client, s_out, (size_t)s_outLen, 0);
        if (sent > 0) {
            memmove(s_out, s_out + sent, (size_t)(s_outLen - (int)sent));
            s_outLen -= (int)sent;
            s_outSince = plat_time_ms();
            continue;
        }
        BOOL wouldBlock = sent < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR);
        if (!wouldBlock || plat_time_ms() - s_outSince > kStuckMs) drop_client();
        return;
    }
}

void plat_test_link_send(const char* text)
{
    if (s_client < 0) return;
    int len = (int)strlen(text);
    if (s_outLen == 0) s_outSince = plat_time_ms();
    if (s_outLen + len > (int)sizeof(s_out)) {
        drop_client();
        return;
    }
    memcpy(s_out + s_outLen, text, (size_t)len);
    s_outLen += len;
    flush_out();
}

int plat_test_link_pending(void)
{
    return s_client < 0 ? 0 : s_outLen;
}
