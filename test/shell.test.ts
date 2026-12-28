import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launchesT3App, shell, wrapperHere } from '../src/cli/shell.ts';
import { put, tempDir } from './helpers.ts';

let home: string;
const fishFile = () => join(home, '.config', 'fish', 'functions', 't3.fish');
const read = (name: string) => readFileSync(join(home, name), 'latin1');
const hasCommand = (cmd: string, args = ['--version']): boolean =>
  spawnSync(cmd, args, { stdio: 'ignore', windowsHide: true }).status === 0;

beforeEach(() => {
  // Spaces, a quote and non-ASCII characters on purpose.
  home = join(tempDir(), "hö me's");
  mkdirSync(join(home, '.config', 'fish'), { recursive: true });
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('OneDrive', '');
  vi.stubEnv('XDG_CONFIG_HOME', '');
  vi.stubEnv('ZDOTDIR', '');
  vi.stubEnv('AGENT_OFFICE_HOME', join(home, '.agent-office'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(join(home, '..'), { recursive: true, force: true });
});

describe('launchesT3App', () => {
  it('is true for no args, flags and directories only', () => {
    mkdirSync(join(home, 'proj'));
    mkdirSync(join(home, 'status'));
    for (const args of [[], ['--no-browser'], ['--port', '3000'], ['proj'], ['--mode', 'web', '.'], ['./status']]) {
      expect(launchesT3App(args, home), args.join(' ')).toBe(true);
    }
    for (const args of [['status'], ['update'], ['--help'], ['--version'], ['-h'], ['project', 'list'], ['nope']]) {
      expect(launchesT3App(args, home), args.join(' ')).toBe(false);
    }
  });
});

describe('shell install', () => {
  it('is idempotent and uninstall restores every file and encoding byte for byte', () => {
    const bash = 'export A=1\n# caf\xe9\n';
    const zsh = 'export B=2'; // no trailing newline
    const ps16Path = join(home, 'Documents', 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1');
    const ps8Path = join(home, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1');
    // UTF-16LE with BOM and no trailing newline, as Windows PowerShell 5.1 writes profiles.
    const ps16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('$a = "café"\r\n$b = 1', 'utf16le')]);
    // UTF-8 with BOM.
    const ps8 = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('$c = "ü"\r\n', 'utf8')]);

    writeFileSync(join(home, '.bashrc'), bash, 'latin1');
    put(home, '.zshrc', zsh);
    mkdirSync(join(ps16Path, '..'), { recursive: true });
    mkdirSync(join(ps8Path, '..'), { recursive: true });
    writeFileSync(ps16Path, ps16);
    writeFileSync(ps8Path, ps8);

    expect(shell('install').ok).toBe(true);
    expect(wrapperHere()).toBe(true);
    const first = [
      read('.bashrc'),
      read('.zshrc'),
      readFileSync(fishFile(), 'utf8'),
      readFileSync(ps16Path),
      readFileSync(ps8Path),
    ];
    // Encodings and BOMs stay intact.
    expect([first[3]![0], first[3]![1]]).toEqual([0xff, 0xfe]);
    expect([first[4]![0], first[4]![1], first[4]![2]]).toEqual([0xef, 0xbb, 0xbf]);

    expect(shell('install').ok).toBe(true);
    expect([
      read('.bashrc'),
      read('.zshrc'),
      readFileSync(fishFile(), 'utf8'),
      readFileSync(ps16Path),
      readFileSync(ps8Path),
    ]).toEqual(first);

    expect(shell('uninstall').ok).toBe(true);
    expect(shell('uninstall').ok).toBe(true);
    expect(wrapperHere()).toBe(false);
    expect(read('.bashrc')).toBe(bash);
    expect(read('.zshrc')).toBe(zsh);
    expect(existsSync(fishFile())).toBe(false);
    expect(Buffer.compare(readFileSync(ps16Path), ps16)).toBe(0);
    expect(Buffer.compare(readFileSync(ps8Path), ps8)).toBe(0);
  });

  it('does not create missing rc files and refuses a foreign t3.fish', () => {
    put(join(home, '.config', 'fish', 'functions'), 't3.fish', 'function t3; end\n');
    expect(shell('install').ok).toBe(false);
    expect(shell('uninstall').ok).toBe(false);
    expect(readFileSync(fishFile(), 'utf8')).toBe('function t3; end\n');
    expect(existsSync(join(home, '.bashrc'))).toBe(false);
  });

  describe.skipIf(process.platform === 'win32')('POSIX shells', () => {
    for (const name of ['bash', 'zsh', 'fish'] as const) {
      // GitHub runners do not preinstall every optional POSIX shell (e.g. fish/zsh on ubuntu-latest, fish on macos-latest).
      it.skipIf(!hasCommand(name))(`${name} runs the real t3 with identical args and exit code`, () => {
        const bin = join(home, 'bin');
        put(bin, 't3', '#!/bin/sh\nfor a in "$@"; do printf "[%s]" "$a"; done\nexit 7\n');
        chmodSync(join(bin, 't3'), 0o755);
        put(home, '.bashrc', '');
        put(home, '.zshrc', '');
        shell('install');
        // A real subcommand, so the background hook exits without starting a server.
        // A fish `-c` script cannot take the file as $1, so fish autoloads the function instead.
        const script =
          name === 'fish' ? 't3 status "a b" ü; echo " $status"' : `. "$HOME/.${name}rc"; t3 status "a b" ü; echo " $?"`;
        const output = execFileSync(name, ['-c', script], {
          env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` },
          encoding: 'utf8',
        });
        expect(output).toBe('[status][a b][ü] 7\n');
      });
    }
  });

  describe.runIf(process.platform === 'win32')('PowerShell', () => {
    for (const name of ['powershell', 'pwsh'] as const) {
      it.skipIf(!hasCommand(name, ['-NoProfile', '-Command', 'exit 0']))(
        `${name} runs the real t3 with identical args and exit code, and cleans up created profiles`,
        () => {
          const bin = join(home, 'bin');
          put(bin, 't3.js', 'for (const a of process.argv.slice(2)) process.stdout.write(`[${a}]`); process.exit(7);\n');
          put(bin, 't3.cmd', `@"${process.execPath}" "%~dp0t3.js" %*\r\n`);
          expect(shell('install').ok).toBe(true);
          const folder = name === 'powershell' ? 'WindowsPowerShell' : 'PowerShell';
          const profile = join(home, 'Documents', folder, 'Microsoft.PowerShell_profile.ps1');
          expect(existsSync(profile)).toBe(true);
          const output = execFileSync(
            name,
            [
              '-NoProfile',
              '-ExecutionPolicy',
              'Bypass',
              '-Command',
              `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; . $env:TEST_PROFILE; t3 status "a b" "ü"; Write-Output " $LASTEXITCODE"`,
            ],
            {
              env: { ...process.env, TEST_PROFILE: profile, PATH: `${bin}${delimiter}${process.env.PATH}` },
              encoding: 'utf8',
              windowsHide: true,
            },
          );
          expect(output.replace(/\r\n/g, '\n')).toBe('[status][a b][ü] 7\n');
          expect(shell('uninstall').ok).toBe(true);
          expect(existsSync(profile)).toBe(false);
        },
      );
    }
  });
});
