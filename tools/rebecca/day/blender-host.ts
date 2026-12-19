// The Blender machine the day rooms are built on, and how to reach it.
//
// RE1_BLENDER_HOST  ssh host with Blender and an NVIDIA GPU (default: jellybingus)
// RE1_BLENDER_EXE   Blender on that host (default: Blender 5.1's install path)
// RE1_BLENDER_DIR   working folder there (default: Documents\Blender\re1-rebecca\day)
import { execFileSync } from 'node:child_process';

export const host = process.env.RE1_BLENDER_HOST ?? 'jellybingus';
export const exe = process.env.RE1_BLENDER_EXE ?? 'C:\\Program Files\\Blender Foundation\\Blender 5.1\\blender.exe';
export const root = process.env.RE1_BLENDER_DIR ?? 'C:\\Users\\joell\\Documents\\Blender\\re1-rebecca\\day';

export const ssh = (cmd: string) =>
  execFileSync('ssh', ['-o', 'BatchMode=yes', host, cmd], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });

/** A Windows path on the Blender machine as scp takes it. */
export const remote = (p: string) => p.replace(/\\/g, '/');

/** Stop the Blender running `script` on the Blender machine. */
export function stopRemote(script: string) {
  const ps = `Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'blender.exe' -and $_.CommandLine -like '*${script}*' } | ForEach-Object { Stop-Process -Force -Id $_.ProcessId }`;
  ssh(`powershell -NoProfile -EncodedCommand ${Buffer.from(ps, 'utf16le').toString('base64')}`);
}

/** The last lines of a log on the Blender machine. */
export const remoteTail = (file: string) => ssh(`powershell -NoProfile -Command "Get-Content -Tail 40 '${file}'"`);
