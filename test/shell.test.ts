import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { launchesT3App, shell } from '../src/cli/shell.ts';
import { put, tempDir } from './helpers.ts';

let home: string;
const fishFile = () => join(home, '.config', 'fish', 'functions', 't3.fish');
const read = (name: string) => readFileSync(join(home, name), 'latin1');

beforeEach(() => {
  // Spaces, a quote and non-ASCII characters on purpose.
  home = join(tempDir(), "hö me's");
  mkdirSync(join(home, '.config', 'fish'), { recursive: true });
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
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

describe.skipIf(process.platform === 'win32')('shell install', () => {
  it('is idempotent and uninstall restores every file byte for byte', () => {
    const bash = 'export A=1\n# caf\xe9\n';
    const zsh = 'export B=2'; // no trailing newline
    writeFileSync(join(home, '.bashrc'), bash, 'latin1');
    put(home, '.zshrc', zsh);
    shell('install');
    const first = [read('.bashrc'), read('.zshrc'), readFileSync(fishFile(), 'utf8')];
    shell('install');
    expect([read('.bashrc'), read('.zshrc'), readFileSync(fishFile(), 'utf8')]).toEqual(first);
    shell('uninstall');
    shell('uninstall');
    expect([read('.bashrc'), read('.zshrc'), existsSync(fishFile())]).toEqual([bash, zsh, false]);
  });

  it('does not create missing rc files and refuses a foreign t3.fish', () => {
    put(join(home, '.config', 'fish', 'functions'), 't3.fish', 'function t3; end\n');
    expect(shell('install').ok).toBe(false);
    expect(shell('uninstall').ok).toBe(false);
    expect(readFileSync(fishFile(), 'utf8')).toBe('function t3; end\n');
    expect(existsSync(join(home, '.bashrc'))).toBe(false);
  });

  it.each(['bash', 'zsh', 'fish'])('%s runs the real t3 with identical args and exit code', (name) => {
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
});
