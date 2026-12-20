// The game's own back buffer includes the background and masks, even when its
// window is covered. An SSH reader stays open between frames: reconnecting
// scp for every screenshot made a remote feed take over a second per frame.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { decodeBmp, encodePng } from '../harness/image.ts';
import type { GameLink } from '../harness/link.ts';
export interface CaptureOptions {
  kind: 'local' | 'lab';
  host?: string;
  remoteDir?: string;
}

export class Capturer {
  private worker?: ChildProcessWithoutNullStreams;
  private buffer = '';
  private pending?: { resolve: (data: Buffer) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> };
  private stderr = '';
  private remoteName = `debugger-live-${randomUUID()}.bmp`;
  private options: CaptureOptions;
  constructor(options: CaptureOptions) {
    this.options = options;
  }
  close(reason = new Error('Capture reader closed')) {
    const worker = this.worker;
    this.worker = undefined;
    worker?.kill();
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(reason);
      this.pending = undefined;
    }
    this.buffer = '';
  }
  private remoteRead(file: string): Promise<Buffer> {
    if (!this.worker) {
      // -Command - accepts one complete request per line. Reading Console.In
      // in an EncodedCommand only delivered its first request on Windows SSH.
      const worker = spawn(
        'ssh',
        [
          '-T',
          '-o',
          'BatchMode=yes',
          '-o',
          'ConnectTimeout=5',
          this.options.host ?? 'jellybingus',
          'powershell -NoLogo -NoProfile -NonInteractive -Command -',
        ],
        { stdio: 'pipe' },
      );
      this.worker = worker;
      this.buffer = '';
      this.stderr = '';
      worker.stdout.setEncoding('utf8');
      worker.stderr.setEncoding('utf8');
      worker.stderr.on('data', (text: string) => {
        this.stderr = (this.stderr + text).slice(-2000);
      });
      worker.stdout.on('data', (text: string) => {
        if (this.worker !== worker) return;
        this.buffer += text;
        let nl;
        while ((nl = this.buffer.indexOf('\n')) >= 0) {
          const line = this.buffer.slice(0, nl).trim();
          this.buffer = this.buffer.slice(nl + 1);
          const pending = this.pending;
          if (!pending) continue;
          this.pending = undefined;
          clearTimeout(pending.timer);
          if (line.startsWith('OK ')) pending.resolve(Buffer.from(line.slice(3), 'base64'));
          else pending.reject(new Error(`Capture reader: ${line}`));
        }
      });
      const failed = (err: Error) => {
        if (this.worker === worker) {
          this.close(err);
          this.stderr = '';
        }
      };
      worker.on('error', failed);
      worker.stdin.on('error', failed);
      worker.on('exit', () => failed(new Error(`SSH capture reader exited: ${this.stderr}`)));
    }
    if (this.pending) throw new Error('Capture reader busy');
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close(new Error(`SSH capture reader timed out: ${this.stderr || 'no response'}`));
      }, 8000);
      this.pending = { resolve, reject, timer };
      const encoded = Buffer.from(file).toString('base64');
      this.worker!.stdin.write(
        `$ProgressPreference='SilentlyContinue'; try { $file=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}')); $data=[IO.File]::ReadAllBytes($file); [IO.File]::Delete($file); [Console]::Out.WriteLine('OK '+[Convert]::ToBase64String($data)) } catch { [Console]::Out.WriteLine('ERR '+$_.Exception.Message) }\r\n`,
      );
    });
  }
  async capture(link: GameLink) {
    const dir = await mkdtemp(path.join(tmpdir(), 're1-live-'));
    const name = `debugger-${path.basename(dir)}.bmp`;
    const local = path.join(dir, name);
    const remote =
      this.options.kind === 'lab' ? `${this.options.remoteDir ?? 'C:\\Users\\joell\\Tools\\wintool'}\\${this.remoteName}` : local;
    try {
      const started = performance.now();
      const result = await link.capture(remote);
      const at = Date.now();
      const gameDone = performance.now();
      const bmp = this.options.kind === 'lab' ? await this.remoteRead(remote) : await readFile(local);
      const readDone = performance.now();
      const png = encodePng(decodeBmp(bmp));
      const timings = {
        game: Math.round(gameDone - started),
        read: Math.round(readDone - gameDone),
        encode: Math.round(performance.now() - readDone),
      };
      return { frame: result.frame, state: result.state, png: Buffer.from(png).toString('base64'), at, timings };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
