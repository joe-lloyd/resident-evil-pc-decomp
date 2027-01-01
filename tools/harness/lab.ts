// Start and stop test-mode games on the Windows machine that runs them, over
// SSH. The game needs a desktop session for its window, so it is launched
// through a scheduled task with an interactive logon, one task per port. With
// software drawing it can do without: when nobody is signed in there, as after
// a restart, it runs in the background and only test mode sees its picture.
//
// RE1_LAB_HOST      ssh host of the Windows machine (default: jellybingus)
// RE1_LAB_GAME_DIR  folder with residentevil.exe, config.ini and USA\ (default: D:\Games\RE1-decomp)
// RE1_LAB_USER      Windows user that owns the desktop session (default: joell)
// RE1_LAB_REPO_DIR  clone of this fork on that machine, with a `fork` remote (default: C:\Users\joell\Tools\re1-decomp)
// RE1_LAB_SOFTWARE  1 draws on the processor, for when the graphics driver stalls (docs/TEST_MODE.md)
// RE1_LAB_RELAY     connect through the debug dashboard's relay on this port instead (tools/debugger, RELAY_PORT)
// RE1_FILM_CRF      how hard startFilm squeezes the picture, x264's crf (default: 20); lower is cleaner and bigger
// RE1_TRACE         write the run's trace to this file (trace.ts), for tools/debugger/film.ts
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GameLink } from './link.ts';
import { now, trace, traceNote } from './trace.ts';

const host = process.env.RE1_LAB_HOST ?? 'jellybingus';
const gameDir = process.env.RE1_LAB_GAME_DIR ?? 'D:\\Games\\RE1-decomp';
const user = process.env.RE1_LAB_USER ?? 'joell';
const software = process.env.RE1_LAB_SOFTWARE === '1' ? '--software ' : '';
const filmCrf = Number(process.env.RE1_FILM_CRF ?? 20);
const repoDir = process.env.RE1_LAB_REPO_DIR ?? 'C:\\Users\\joell\\Tools\\re1-decomp';

function powershell(script: string): string {
  const encoded = Buffer.from(`$ProgressPreference = 'SilentlyContinue'\n${script}`, 'utf16le').toString('base64');
  return execFileSync('ssh', ['-o', 'BatchMode=yes', host, `powershell -NoProfile -NonInteractive -EncodedCommand ${encoded}`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
}

function taskName(port: number): string {
  return `RE1 Test ${port}`;
}

/**
 * Launch a game in test mode on `port`, extra arguments appended (e.g. a mode
 * flag). Windows ignores a start while the port's last game is still closing,
 * which takes it up to a minute when the graphics driver stalls: wait for it.
 */
export function launch(port: number, extraArgs = ''): void {
  const out = powershell(`
    for ($i = 0; (Get-ScheduledTask -TaskName '${taskName(port)}' -ErrorAction SilentlyContinue).State -eq 'Running'; $i++) {
      if ($i -ge 90) { 'STILL CLOSING'; exit }
      Start-Sleep -Seconds 1
    }
    $logon = 'Interactive'
    if (-not (Get-Process explorer -ErrorAction SilentlyContinue)) {
      if (-not '${software}') { 'NOBODY SIGNED IN'; exit }
      $logon = 'S4U'
    }
    $p = New-ScheduledTaskPrincipal -UserId '${user}' -LogonType $logon -RunLevel Limited
    $a = New-ScheduledTaskAction -Execute '${gameDir}\\residentevil.exe' -Argument '--test-port ${port} ${software}${extraArgs}' -WorkingDirectory '${gameDir}'
    Register-ScheduledTask -TaskName '${taskName(port)}' -Action $a -Principal $p -Force | Out-Null
    Start-ScheduledTask -TaskName '${taskName(port)}'
  `);
  if (out.includes('STILL CLOSING')) throw new Error(`the last game on port ${port} is still closing after 90 seconds: use another port`);
  if (out.includes('NOBODY SIGNED IN')) throw new Error(`nobody is signed in to ${host}, so the game has no desktop for its window: sign in, or set RE1_LAB_SOFTWARE=1`);
}

/** Stop the game started on `port`, if it is still running. */
export function stop(port: number): void {
  powershell(`
    Get-CimInstance Win32_Process -Filter "Name='residentevil.exe'" |
      Where-Object { $_.CommandLine -match '--test-port ${port}\\b' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  `);
}

const recorder = 'C:\\Users\\joell\\Tools\\re1-record.cmd';

/**
 * Start recording the window of the test game on `port` to `remoteFile` (an
 * .mp4 on the game machine) with ffmpeg's gdigrab, through a scheduled task
 * so it runs in the desktop session the window is in. The window is found by
 * its title, which names the port, so games side by side record apart.
 * lab/re1-record.cmd is the script; it is copied over each time. Needs ffmpeg
 * there (winget Gyan.FFmpeg) and the game window open. No sound: the machine
 * has no loopback device.
 */
export function startRecording(remoteFile: string, port: number): void {
  traceNote({ recording: remoteFile, port });
  execFileSync('scp', ['-q', '-o', 'BatchMode=yes', new URL('./lab/re1-record.cmd', import.meta.url).pathname, `${host}:${recorder.replace(/\\/g, '/')}`]);
  powershell(`
    $p = New-ScheduledTaskPrincipal -UserId '${user}' -LogonType Interactive -RunLevel Limited
    $a = New-ScheduledTaskAction -Execute '${recorder}' -Argument '"${remoteFile}" "RESIDENT EVIL ${port}"'
    Register-ScheduledTask -TaskName 'RE1 Record ${port}' -Action $a -Principal $p -Force | Out-Null
    Start-ScheduledTask -TaskName 'RE1 Record ${port}'
  `);
}

/** Wait for the scheduled recorder to open the output before moving the game. */
export function waitForRecording(remoteFile: string): void {
  const out = powershell(`
    for ($i = 0; $i -lt 60; $i++) {
      if ((Test-Path '${remoteFile}') -and (Get-Item '${remoteFile}').Length -gt 0) { 'RECORDING'; break }
      Start-Sleep -Seconds 1
    }
  `);
  if (!out.includes('RECORDING')) throw new Error('Recorder did not open its output within 60 seconds');
}

/**
 * Stop the recording and rewrite it as a plain MP4 with its index at the
 * front, so a browser can play it while it downloads. Returns that file.
 */
export function stopRecording(remoteFile: string): string {
  const final = remoteFile.replace(/\.mp4$/i, '-final.mp4');
  powershell(`
    # Only this recording's ffmpeg: games side by side each have their own.
    Get-CimInstance Win32_Process -Filter "Name='ffmpeg.exe'" |
      Where-Object { $_.CommandLine -like '*${remoteFile}*' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Start-Sleep -Seconds 2
    $ff = (Get-ChildItem "$env:LOCALAPPDATA\\Microsoft\\WinGet\\Packages" -Recurse -Filter ffmpeg.exe | Select-Object -First 1).FullName
    & $ff -y -hide_banner -loglevel error -i '${remoteFile}' -c copy -movflags +faststart '${final}'
  `);
  return final;
}

const filmPipe = (port: number) => `\\\\.\\pipe\\re1-film-${port}`;

/**
 * Get ready to film the test game on `port` into `remoteFile` (an .mp4 on the
 * game machine), from the pictures the game itself writes (test mode's
 * `film`): no window or desktop is needed. lab/re1-film.mjs listens on the
 * pipe this returns, for `link.film()`, and hands what comes to ffmpeg.
 */
export function startFilm(remoteFile: string, port: number): string {
  traceNote({ recording: remoteFile, port });
  const script = 'C:\\Users\\joell\\Tools\\re1-film.mjs';
  execFileSync('scp', ['-q', '-o', 'BatchMode=yes', new URL('./lab/re1-film.mjs', import.meta.url).pathname, `${host}:${script.replace(/\\/g, '/')}`]);
  const out = powershell(`
    # A receiver whose game never came would keep the pipe.
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 're1-film-${port}\\b' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    $p = New-ScheduledTaskPrincipal -UserId '${user}' -LogonType S4U -RunLevel Limited
    $a = New-ScheduledTaskAction -Execute 'C:\\nvm4w\\nodejs\\node.exe' -Argument '"${script}" ${filmPipe(port)} "${remoteFile}" ${filmCrf}'
    $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 6)
    Register-ScheduledTask -TaskName 'RE1 Film ${port}' -Action $a -Principal $p -Settings $s -Force | Out-Null
    Start-ScheduledTask -TaskName 'RE1 Film ${port}'
    for ($i = 0; $i -lt 60; $i++) {
      if ([System.IO.Directory]::GetFiles('\\\\.\\pipe\\') -like '*re1-film-${port}') { 'LISTENING'; break }
      Start-Sleep -Milliseconds 500
    }
  `);
  if (!out.includes('LISTENING')) throw new Error('the film receiver did not start within 30 seconds');
  return filmPipe(port);
}

/** Once the game has stopped filming, or has gone: wait for ffmpeg to finish the file. */
export function finishFilm(port: number): void {
  const out = powershell(`
    for ($i = 0; $i -lt 600 -and (Get-ScheduledTask -TaskName 'RE1 Film ${port}').State -eq 'Running'; $i++) { Start-Sleep -Seconds 1 }
    (Get-ScheduledTask -TaskName 'RE1 Film ${port}').State
    Unregister-ScheduledTask -TaskName 'RE1 Film ${port}' -Confirm:$false
  `);
  if (out.includes('Running')) throw new Error('the film was not finished after 10 minutes');
}

/**
 * The game machine's clock against this one's: its time in ms since the
 * epoch, read between `before` and `after` here. The recorder's log stamps
 * the video's start in that clock.
 */
export function remoteClock(): { remote: number; before: number; after: number } {
  const before = now();
  const remote = Number(powershell('[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()').trim());
  return { remote, before, after: now() };
}

/** Forward the game's localhost port to this machine. */
export function tunnel(port: number): ChildProcess {
  return spawn('ssh', ['-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-N', '-L', `${port}:127.0.0.1:${port}`, host], {
    stdio: 'ignore',
  });
}

/**
 * Build `branch` of the fork on the game machine and copy the exe into the
 * game folder. Stops any test games first, since a running exe cannot be
 * replaced. Returns the compiler errors, empty when the build succeeded.
 */
export function buildAndDeploy(branch: string): string[] {
  // Only stop games running from this game folder: other folders may be in use.
  const stopHere = `Get-Process residentevil -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${gameDir}\\*' } | Stop-Process -Force`;
  const out = powershell(`
    ${stopHere}
    Set-Location '${repoDir}'
    git fetch -q fork
    git checkout -q -B ${branch} fork/${branch}
    $env:RE1_TOOLSET = 'v142'
    $env:RE1_SDK = '10.0.19041.0'
    cmd /c build.bat 2>&1 | Out-File -Encoding utf8 build.log
    $errors = Select-String -Path build.log -Pattern ': error|fatal error|error LNK' | ForEach-Object { $_.Line }
    if (-not $errors -and -not (Test-Path 'bin\\Release\\residentevil.exe')) { $errors = 'no exe was built' }
    if ($errors) { $errors } else {
      # A game that is still exiting holds the exe: retry, then prove the copy.
      $built = (Get-FileHash 'bin\\Release\\residentevil.exe').Hash
      for ($i = 0; $i -lt 20; $i++) {
        ${stopHere}
        Copy-Item 'bin\\Release\\residentevil.exe' '${gameDir}' -Force -ErrorAction SilentlyContinue
        if ((Get-FileHash '${gameDir}\\residentevil.exe').Hash -eq $built) { 'DEPLOYED'; break }
        Start-Sleep 1
      }
    }
  `);
  const lines = out.split(/\r?\n/).filter(Boolean);
  return lines.includes('DEPLOYED') ? [] : lines;
}

/**
 * Replace the game folder's `name` overlay (e.g. REB) with a local build of
 * it. It goes over as one archive, about a third of its size and one file
 * where scp -r sends hundreds, and the old overlay is only removed once the
 * archive is there.
 */
export function deployOverlay(localOverlayDir: string, name = 'REB'): void {
  const archive = path.join(tmpdir(), `${name}-${process.pid}.tgz`);
  const remote = `${gameDir}\\${name}.upload.tgz`;
  const unpacked = `${gameDir}\\${name}.upload`;
  execFileSync('tar', ['czf', archive, '-C', path.dirname(localOverlayDir), path.basename(localOverlayDir)]);
  try {
    execFileSync('scp', ['-q', '-o', 'BatchMode=yes', archive, `${host}:${remote.replace(/\\/g, '/')}`]);
  } finally {
    rmSync(archive, { force: true });
  }
  powershell(`
    $ErrorActionPreference = 'Stop'
    if (Test-Path '${unpacked}') { Remove-Item -Recurse -Force '${unpacked}' }
    New-Item -ItemType Directory '${unpacked}' | Out-Null
    tar -xzf '${remote}' -C '${unpacked}'
    if (Test-Path '${gameDir}\\${name}') { Remove-Item -Recurse -Force '${gameDir}\\${name}' }
    Move-Item '${unpacked}\\${path.basename(localOverlayDir)}' '${gameDir}\\${name}'
    Remove-Item -Recurse -Force '${unpacked}', '${remote}'
  `);
}

/** Delete a file on the game machine, if it is there. */
export function remove(remotePath: string): void {
  powershell(`if (Test-Path '${remotePath}') { Remove-Item -Force '${remotePath}' }`);
}

/** Copy a file from the game machine, e.g. a screenshot taken with shot(). */
export function fetch(remotePath: string, localPath: string): void {
  execFileSync('scp', ['-q', '-o', 'BatchMode=yes', `${host}:${remotePath.replace(/\\/g, '/')}`, localPath]);
}

export interface Session {
  link: GameLink;
  port: number;
  end: (stopGame?: boolean) => void;
}

/** Launch, tunnel and connect. Task Scheduler takes up to about 40 s to start the game. */
export async function open(port: number, extraArgs = ''): Promise<Session> {
  stop(port);
  launch(port, extraArgs);
  const linkPort = Number(process.env.RE1_LAB_RELAY ?? port);
  const ssh = tunnel(linkPort);
  try {
    const link = await GameLink.connect(linkPort, '127.0.0.1', 180_000);
    const traceFile = process.env.RE1_TRACE;
    const stopTrace = traceFile ? trace(link, traceFile) : () => undefined;
    if (traceFile) traceNote({ clock: remoteClock(), port });
    return {
      link,
      port,
      end: (stopGame = true) => {
        if (traceFile) traceNote({ clock: remoteClock() });
        stopTrace();
        link.close();
        ssh.kill();
        if (stopGame) stop(port);
      },
    };
  } catch (err) {
    ssh.kill();
    stop(port);
    throw err;
  }
}

/** Fetch every feedback entry from the configured save folder as one archive. */
export function pullFeedback(localDir: string): void {
  const feedbackGameDir = (process.env.RE1_LAB_GAME_DIR ?? 'D:\\Games\\RE1-files').replace(/'/g, "''");
  const remote = powershell(String.raw`
    $ErrorActionPreference = 'Stop'
    $game = '${feedbackGameDir}'
    $save = ''
    $base = $game
    $section = ''
    foreach ($line in Get-Content (Join-Path $game 'config.ini')) {
      if ($line -match '^\s*\[([^]]+)\]') { $section = $Matches[1] }
      elseif ($line -match '^\s*Path\s*=\s*(.*?)\s*$') {
        if ($section -eq 'Save') { $save = $Matches[1] }
        if ($section -eq 'Assets' -and $Matches[1]) { $base = $Matches[1] }
      }
    }
    if (-not [IO.Path]::IsPathRooted($base)) { $base = Join-Path $game $base }
    if (-not $save) { $save = Join-Path $base 'SAVE' }
    elseif (-not [IO.Path]::IsPathRooted($save)) { $save = Join-Path $game $save }
    $archive = Join-Path $env:TEMP 're1-feedback-${process.pid}.tar'
    tar -cf $archive -C $save feedback
    if ($LASTEXITCODE -ne 0) { throw 'feedback archive failed' }
    $archive
  `).trim();
  const archive = path.join(tmpdir(), `re1-feedback-${process.pid}.tar`);
  mkdirSync(localDir, { recursive: true });
  try {
    fetch(remote, archive);
    execFileSync('tar', ['xf', archive, '--strip-components=1', '-C', localDir]);
  } finally {
    rmSync(archive, { force: true });
    remove(remote);
  }
}
