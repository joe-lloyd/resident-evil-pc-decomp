#!/usr/bin/env python3
"""Drive a running game over the test link and record that it plays.

Start the game with a test port first, e.g.
    open -n ResidentEvil.app --args --test-port 7811
then
    python3 tools/macos/playtest.py --port 7811 --log playtest.jsonl [--character rebecca]

Standard library only. It follows tools/harness/flows.ts newGame(): press
through the intro text to the title, PRESS START, NEW GAME, pick the
character, then press through the movie and opening scene until the player
has control. Then it walks forward and turns, and checks the game reports the
player moving. Every state line is written to --log as evidence; the summary
goes to stdout. With --boot the game was started with --boot <character> and
the menu flow is skipped. Exits non-zero if any step fails.
"""
import argparse
import json
import socket
import sys
import time

KEY = {'up': 0x26, 'down': 0x28, 'left': 0x25, 'right': 0x27,
       'action': 0x43, 'run': 0x56, 'menu': 0x5A, 'enter': 0x0D}
MSF = {'doorTransition': 0x80, 'menuPending': 0x7F00, 'menuActive': 0x8000,
       'cameraLock': 0x100000, 'playerDead': 0x1000000,
       'roomTransition': 0x4000000, 'fadeActive': 0x20000000}


class Link:
    def __init__(self, port, log):
        deadline = time.time() + 60
        while True:
            try:
                self.sock = socket.create_connection(('127.0.0.1', port), timeout=5)
                break
            except OSError:
                if time.time() > deadline:
                    raise SystemExit('no game listening on port %d' % port)
                time.sleep(0.5)
        self.sock.settimeout(0.2)
        self.buf = b''
        self.state = None
        self.frame = 0
        self.log = log
        self.send('state')

    def send(self, line):
        self.sock.sendall((line + '\n').encode())

    def pump(self, seconds):
        until = time.time() + seconds
        while time.time() < until:
            try:
                chunk = self.sock.recv(65536)
            except socket.timeout:
                continue
            if not chunk:
                raise SystemExit('the game closed the link')
            self.buf += chunk
            while b'\n' in self.buf:
                line, self.buf = self.buf.split(b'\n', 1)
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue
                if msg.get('t') == 'state':
                    self.state = msg
                    self.frame = msg.get('frame', self.frame)
                    self.log.write(json.dumps(msg) + '\n')
                elif msg.get('t') == 'pong':
                    self.frame = msg.get('frame', self.frame)

    def frames(self, n):
        """Wait n game frames (30 a second), or that much wall time in a movie."""
        self.send('state')
        self.pump(n / 30.0)
        return self.state or {}

    def tap(self, key, frames=3):
        self.send('tap %d %d' % (KEY[key], frames))

    def down(self, key):
        self.send('down %d' % KEY[key])

    def up(self, key):
        self.send('up %d' % KEY[key])


def message_on_screen(s):
    return (s.get('msg', {}).get('choice', 0) & 0x80) != 0


def screen(s):
    msf = int(s.get('msf', '0'), 16)
    if s.get('fmv'):
        return 'movie'
    if msf & MSF['playerDead']:
        return 'dead'
    if msf & (MSF['doorTransition'] | MSF['roomTransition']):
        return 'transition'
    if message_on_screen(s):
        return 'message'
    if msf & (MSF['menuActive'] | MSF['menuPending']):
        return 'menu'
    if s.get('dbg'):
        return 'debug-menu'
    if s.get('play'):
        return 'gameplay'
    return 'other'


def in_control(s):
    msf = int(s.get('msf', '0'), 16)
    return screen(s) == 'gameplay' and not (msf & (MSF['cameraLock'] | MSF['fadeActive']))


def where(s):
    p = s.get('player', {})
    return 'stage %s room %02X cam %s at (%s, %s) hp %s' % (
        s.get('stage'), s.get('room', 0), s.get('cam'), p.get('x'), p.get('z'), p.get('hp'))


def music(s):
    return [c[0] for c in s.get('bgm', {}).get('ch', []) if c and c[0] and c[1]]


def new_game(link, character, report):
    deadline = time.time() + 180
    while not link.frames(20).get('title'):
        if time.time() > deadline:
            raise RuntimeError('the title screen never appeared')
        link.tap('enter')
    report('title screen reached at frame %d' % link.frame)
    link.frames(30)
    link.tap('action')                    # PRESS START BUTTON
    link.frames(45)
    link.tap('action')                    # NEW GAME
    link.frames(90)
    steps = {'chris': 0, 'jill': 1, 'rebecca': 2}[character]
    for _ in range(steps):
        link.tap('right')
        link.frames(45)
    link.tap('action')                    # choose the character
    report('chose %s' % character)
    settle(link, report, 300)


def settle(link, report, timeout):
    deadline = time.time() + timeout
    calm = 0
    seen_movie = False
    while True:
        if time.time() > deadline:
            raise RuntimeError('never got control (last: %s)' % screen(link.state or {}))
        s = link.frames(15)
        if s.get('fmv') and not seen_movie:
            seen_movie = True
            report('a movie is playing (FMV)')
        if in_control(s) and not message_on_screen(s):
            calm += 1
            if calm >= 3:
                report('player in control: ' + where(s))
                return s
            continue
        calm = 0
        link.tap('run' if s.get('fmv') else 'action')


def walk(link, report):
    s0 = link.frames(10)
    link.down('up')
    s1 = link.frames(45)
    link.up('up')
    link.tap('right', 20)
    link.frames(25)
    link.down('up')
    s2 = link.frames(45)
    link.up('up')
    s3 = link.frames(15)
    p = [x.get('player', {}) for x in (s0, s1, s2, s3)]
    moved = abs(p[1].get('x', 0) - p[0].get('x', 0)) + abs(p[1].get('z', 0) - p[0].get('z', 0))
    turned = p[2].get('angle') != p[1].get('angle')
    report('walked: (%s,%s) -> (%s,%s) -> (%s,%s), moved %d units, turned %s'
           % (p[0].get('x'), p[0].get('z'), p[1].get('x'), p[1].get('z'),
              p[3].get('x'), p[3].get('z'), moved, turned))
    return s3 if moved >= 200 else None


def walk_when_free(link, report, attempts=4):
    """A room can open a scripted scene a few seconds after the player first
    has control (the mansion's opening does). Settle and walk again until the
    player really moves."""
    for _ in range(attempts):
        s = walk(link, report)
        if s is not None:
            return s
        report('no movement yet: a scripted scene took over, pressing on')
        settle(link, report, 300)
    raise RuntimeError('the player did not move when walking')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=7811)
    ap.add_argument('--character', default='chris', choices=['chris', 'jill', 'rebecca'])
    ap.add_argument('--boot', action='store_true', help='the game was started with --boot')
    ap.add_argument('--log', default='playtest.jsonl')
    ap.add_argument('--shot', help='ask the game to save a BMP of the final frame here')
    args = ap.parse_args()

    with open(args.log, 'w') as log:
        link = Link(args.port, log)
        results = []

        def report(text):
            results.append(text)
            print(text, flush=True)

        try:
            if args.boot:
                settle(link, report, 180)
            else:
                new_game(link, args.character, report)
            s = walk_when_free(link, report)
            tracks = music(s)
            report('music playing: %s' % (', '.join(tracks) if tracks else 'none'))
            if args.shot:
                link.send('shot ' + args.shot)
                link.frames(10)
                report('frame saved to ' + args.shot)
            report('PLAYTEST PASS')
            return 0
        except RuntimeError as e:
            report('PLAYTEST FAIL: %s' % e)
            return 1


if __name__ == '__main__':
    sys.exit(main())
