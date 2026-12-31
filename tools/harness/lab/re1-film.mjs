// Turn the raw pictures a test game writes to a pipe into an MP4, on the game
// machine: node re1-film.mjs <pipe> <out.mp4> [crf]. lab.ts startFilm() starts it.
// One game connects, sends its pictures' width and height, then RGBA pictures
// at 30 a second of game time, and goes; then ffmpeg finishes the file and
// this ends.
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { createServer } from 'node:net';

const [pipe, out, crf = '20'] = process.argv.slice(2);
const ffmpeg = 'C:\\Users\\joell\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0.2-full_build\\bin\\ffmpeg.exe';

function encode(game, width, height) {
  const enc = spawn(ffmpeg, ['-y', '-hide_banner', '-nostats', '-loglevel', 'warning', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-video_size', `${width}x${height}`, '-framerate', '30', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-g', '30', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'ignore', 'pipe'] });
  enc.stderr.pipe(createWriteStream(`${out}.log`));
  game.on('error', () => enc.stdin.end());
  enc.stdin.on('error', () => game.destroy());
  game.pipe(enc.stdin);
  enc.on('exit', (code) => process.exit(code ?? 1));
}

const server = createServer((game) => {
  server.close();
  const start = () => {
    const size = game.read(8);
    if (!size) return;
    game.off('readable', start);
    encode(game, size.readUInt32LE(0), size.readUInt32LE(4));
  };
  game.on('readable', start);
});
// The game may run in another session than this (startFilm's S4U logon), which
// a pipe is shut to unless it says otherwise.
server.listen({ path: pipe, readableAll: true, writableAll: true });
