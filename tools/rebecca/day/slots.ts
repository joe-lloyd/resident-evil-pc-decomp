// One GPU serves every caller on this machine: Blender renders for the
// rooms, the characters, anything. Each Blender run takes one of a few slots
// (a folder under /tmp/reb-render-slots holding its pid) and waits while
// they are all taken. Seventeen renders at once filled the GPU's 24 GB and
// froze them all.
//
//   import { withSlot } from '.../day/slots.ts';
//   withSlot('my-job', () => runBlender());
//
//   node tools/rebecca/day/slots.ts <label> -- <command> [args...]   (from a shell)
//
// RE1_BLENDER_SLOTS sets how many run at once (default: 3).
//
// On a machine with foreman (the queue for the whole fleet) a slot also holds
// a place on the Blender machine, so other jobs leave the GPU and its CPU
// threads alone. Without foreman, or when it refuses, the slot alone counts.
import { execFileSync, spawn } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const slotsDir = '/tmp/reb-render-slots';
const slots = Number(process.env.RE1_BLENDER_SLOTS ?? 3);
const foreman = path.join(homedir(), '.local/bin/foreman');
const machine = process.env.RE1_BLENDER_HOST ?? 'jellybingus';
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Hold a place on the Blender machine until the slot is freed or this process
 * ends. Returns when foreman gives the place, or refuses.
 */
function holdPlace(slot: string, slug: string) {
  if (!existsSync(foreman)) return;
  const log = path.join(slot, 'foreman.log');
  const out = openSync(log, 'a');
  const mark = path.join(slot, `place-${process.pid}-${Date.now()}`);
  writeFileSync(mark, '');
  const wait = `while kill -0 ${process.pid} 2>/dev/null && [ -e '${mark}' ]; do sleep 2; done`;
  const size = ['--on', machine, '--threads', '2', '--memory', '12', '--card', '4'];
  // Watched from outside too: a render stopped while it still waits must leave the line.
  const ask = `"$0" run blender ${size.join(' ')} -- bash -c "$1" ${machine}`;
  const holder = `${ask} & job=$!; (eval "$1"; sleep 4; kill $job 2>/dev/null) & wait $job; echo "foreman ended"`;
  spawn('bash', ['-c', holder, foreman, wait], { detached: true, stdio: ['ignore', out, out] }).unref();
  closeSync(out);
  for (let waited = false; ; waited = true) {
    const said = readFileSync(log, 'utf8');
    if (said.includes('foreman: running on')) return;
    if (said.includes('foreman ended')) {
      console.log(`${slug}: rendering without a place in foreman (${said.split('\n')[0]})`);
      return;
    }
    if (waited) console.log(`${slug}: ${said.trim().split('\n').at(-1) || 'asking foreman for a place'}`);
    sleep(waited ? 10_000 : 1000);
  }
}

/** Wait for a free render slot and take it; returns the slot's folder. */
export function takeSlot(slug: string): string {
  mkdirSync(slotsDir, { recursive: true });
  for (let waited = false; ; waited = true) {
    for (let i = 0; i < slots; i++) {
      const slot = path.join(slotsDir, String(i));
      try {
        mkdirSync(slot);
      } catch {
        // Taken: free it if whoever holds it has gone. A slot just taken may
        // not have its pid written yet; give it a minute.
        let pid = 0;
        try {
          pid = Number(readFileSync(path.join(slot, 'pid'), 'utf8').split('\n')[0]);
        } catch {
          if (Date.now() - statSync(slot).mtimeMs < 60_000) continue;
        }
        if (pid && alive(pid)) continue;
        rmSync(slot, { recursive: true, force: true });
        continue;
      }
      writeFileSync(path.join(slot, 'pid'), `${process.pid}\n${slug}\n`);
      holdPlace(slot, slug);
      return slot;
    }
    if (!waited) console.log(`${slug}: waiting for a render slot`);
    sleep(5000);
  }
}

/** Run `job` holding a slot, and free it however `job` ends. */
export function withSlot<T>(label: string, job: () => T): T {
  const slot = takeSlot(label);
  try {
    return job();
  } finally {
    rmSync(slot, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [label, dash, cmd, ...rest] = process.argv.slice(2);
  if (!label || dash !== '--' || !cmd) throw new Error('usage: slots.ts <label> -- <command> [args...]');
  withSlot(label, () => execFileSync(cmd, rest, { stdio: 'inherit' }));
}
