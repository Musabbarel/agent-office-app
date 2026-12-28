// Signed releases and the `npx` installation. No real `init` runs: installers get a stand-in package.
import { execFile, execFileSync } from 'node:child_process';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newKey, signRelease } from '../packaging/sign.ts';
import { npxInstall } from '../src/cli/npx.ts';
import { sha256 } from '../src/cli/release.ts';
import { update } from '../src/cli/update.ts';
import { put, tempDir } from './helpers.ts';

const run = promisify(execFile);
const packaging = fileURLToPath(new URL('../packaging/', import.meta.url));

let base: string;
let server: Server | undefined;
beforeEach(() => void (base = tempDir()));
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
  rmSync(base, { recursive: true, force: true });
});

/** Serves the files of this object, which tests may change while it runs. */
async function serve(files: Record<string, string | Buffer>): Promise<string> {
  server = createServer((req, res) => {
    const file = files[req.url!.slice(1)];
    res.writeHead(file === undefined ? 404 : 200).end(file);
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const keyPair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { privateKey, text: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') };
};
const sumsOf = (version: string, files: Record<string, string | Buffer>): string =>
  [`# agent-office ${version}`, ...Object.entries(files).map(([name, data]) => `${sha256(Buffer.from(data))}  ${name}`), ''].join('\n');

describe('release key', () => {
  it('creates an encrypted key once and signs only what a trusted key accepts', () => {
    const file = join(base, 'keys', 'key.pem');
    const key = newKey(file, 'correct horse');
    expect(readFileSync(file, 'utf8')).toContain('BEGIN ENCRYPTED PRIVATE KEY');
    if (process.platform !== 'win32') {
      expect(statSync(file).mode & 0o777).toBe(0o600);
      expect(statSync(join(base, 'keys')).mode & 0o777).toBe(0o700);
    }
    expect(() => newKey(file, 'other')).toThrow(/not overwritten/);

    put(base, 'SHA256SUMS', sumsOf('1.0.0', { 'latest.txt': '1.0.0\n' }));
    expect(() => signRelease(base, file, 'wrong', [key])).toThrow(/passphrase/);
    expect(() => signRelease(base, file, 'correct horse', [keyPair().text])).toThrow(/release-keys/);
    expect(existsSync(join(base, 'SHA256SUMS.sig'))).toBe(false);
    expect(signRelease(base, file, 'correct horse', [keyPair().text, key])).toBe('1.0.0');
    expect(readFileSync(join(base, 'SHA256SUMS.sig'), 'utf8')).toMatch(/^[A-Za-z0-9+/]+=*\n$/);
  });

  it('takes the passphrase from a file and never prints it', async () => {
    put(base, 'phrase', 'correct horse\n');
    const env = { ...process.env, AGENT_OFFICE_KEY: join(base, 'k', 'key.pem'), AGENT_OFFICE_KEY_PASSPHRASE_FILE: join(base, 'phrase') };
    const { stdout, stderr } = await run(process.execPath, [join(packaging, 'sign.ts'), '--new-key'], { env });
    expect(stdout + stderr).not.toContain('correct horse');
    expect(stdout).toMatch(/'MCowBQYDK2VwAyEA[A-Za-z0-9+/=]+'/);
  });
});

describe('signed update', () => {
  const trusted = keyPair();
  const script = '#!/bin/sh\ntrue\n';

  async function attempt(change: (files: Record<string, string>, signed: (sums: string, key?: ReturnType<typeof keyPair>) => void) => void) {
    const sums = sumsOf('0.10.0', { 'install.sh': script });
    const files: Record<string, string> = { 'latest.txt': '0.10.0\n', 'install.sh': script };
    const signed = (text: string, key = trusted): void => {
      files.SHA256SUMS = text;
      files['SHA256SUMS.sig'] = `${sign(null, Buffer.from(text), key.privateKey).toString('base64')}\n`;
    };
    signed(sums);
    change(files, signed);
    const installDir = join(base, 'pkg');
    put(installDir, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));
    const ran: string[] = [];
    const error = await update({
      installDir,
      baseUrl: await serve(files),
      platform: 'linux',
      env: {},
      keys: [trusted.text],
      log: () => {},
      runInstaller: (_command, _args, env) => {
        ran.push(readFileSync(env.AGENT_OFFICE_SUMS!, 'utf8'));
        return { status: 0 };
      },
    }).then(() => undefined, (e: Error) => e.message);
    return { error, ran, sums };
  }

  it('runs the signed installer and hands it the signed list', async () => {
    const { error, ran, sums } = await attempt(() => {});
    expect(error).toBeUndefined();
    expect(ran).toEqual([sums]);
  });

  it.each<[string, Parameters<typeof attempt>[0], RegExp]>([
    ['a changed installer', (files) => void (files['install.sh'] += 'curl evil\n'), /not the signed one/],
    ['a changed list', (files) => void (files.SHA256SUMS += 'x\n'), /signature/],
    ['a foreign key', (files, signed) => signed(files.SHA256SUMS!, keyPair()), /signature/],
    ['a missing signature', (files) => void delete files['SHA256SUMS.sig'], /SHA256SUMS\.sig/],
    ['a missing list', (files) => void delete files.SHA256SUMS, /SHA256SUMS/],
    ['an older signed release', (_files, signed) => signed(sumsOf('0.9.0', { 'install.sh': script })), /is for version 0\.9\.0/],
    ['a wrong version line', (_files, signed) => signed(sumsOf('0.11.0', { 'install.sh': script })), /is for version 0\.11\.0/],
    ['no version line', (_files, signed) => signed('nothing\n'), /version line/],
  ])('runs nothing for %s', async (_name, change, message) => {
    const { error, ran } = await attempt(change);
    expect(error).toMatch(/nothing was run or installed/);
    expect(error).toMatch(message);
    expect(ran).toEqual([]);
  });
});

describe('installer with a signed list', () => {
  const version = '9.9.9';

  it.skipIf(process.platform === 'win32')('install.sh installs only the listed package', async () => {
    // A stand-in whose `init` does nothing.
    put(join(base, 'src', 'app'), 'package.json', '{"name": "agent-office"}');
    put(join(base, 'src', 'app', 'dist', 'cli'), 'main.js', `#!/bin/sh\necho "$@" > "${join(base, 'ran')}"\n`);
    execFileSync('chmod', ['+x', join(base, 'src', 'app', 'dist', 'cli', 'main.js')]);
    const archive = `agent-office-${version}-linux.tar.gz`;
    execFileSync('tar', ['-czf', join(base, archive), '-C', join(base, 'src'), 'app']);
    const data = readFileSync(join(base, archive));
    put(base, 'latest.txt', `${version}\n`);
    const home = join(base, 'home');
    const install = async (sums: string) => {
      put(base, 'sums', sums);
      const env = { PATH: process.env.PATH, HOME: home, AGENT_OFFICE_BASE_URL: `file://${base}`, AGENT_OFFICE_SUMS: join(base, 'sums') };
      return run('sh', [join(packaging, 'install.sh'), '--user', '--no-browser'], { env }).then(() => '', (e: { stderr: string }) => e.stderr);
    };
    // The .sha256 next to the download agrees with the download, and must not count.
    put(base, `${archive}.sha256`, `${sha256(data)}  ${archive}\n`);
    expect(await install(sumsOf(version, { [archive]: 'another package' }))).toContain('does not match');
    expect(await install(sumsOf(version, {}))).toContain('not in the signed list');
    expect(existsSync(join(home, '.local'))).toBe(false);
    expect(await install(sumsOf(version, { [archive]: data }))).toBe('');
    expect(readFileSync(join(base, 'ran'), 'utf8')).toBe('init --no-browser\n');
  });

  it.runIf(process.platform === 'win32')('install.ps1 refuses a package that is not the listed one', async () => {
    const archive = `agent-office-${version}-windows.zip`;
    put(base, archive, 'not the signed package');
    put(base, `${archive}.sha256`, `${sha256(Buffer.from('not the signed package'))}  ${archive}\n`);
    put(base, 'latest.txt', `${version}\n`);
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'));
    Object.assign(env, { LOCALAPPDATA: join(base, 'local'), AGENT_OFFICE_BASE_URL: base, AGENT_OFFICE_SUMS: join(base, 'sums'), AGENT_OFFICE_SKIP_USER_PATH: '1' });
    for (const [sums, message] of [
      [sumsOf(version, { [archive]: 'another package' }), 'does not match'],
      [sumsOf(version, {}), 'not in the signed list'],
    ] as const) {
      put(base, 'sums', sums);
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(packaging, 'install.ps1'), '-NoBrowser'];
      const output = await run('powershell', args, { env }).then(() => 'installed', (e: { stderr: string; stdout: string }) => e.stderr + e.stdout);
      // PowerShell wraps long error messages.
      expect(output.replace(/\s+/g, ' ')).toContain(message);
      // Not the whole folder: PowerShell keeps its own caches there.
      expect(existsSync(join(base, 'local', 'agent-office'))).toBe(false);
    }
  }, 60_000);
});

describe('npx installation', () => {
  function setup(version = '1.2.0') {
    const from = join(base, 'cache', 'node_modules', 'agent-office-app');
    put(from, 'package.json', JSON.stringify({ name: 'agent-office-app', version, type: 'module' }));
    put(join(from, 'dist', 'cli'), 'main.js', `// ${version}\n`);
    const home = join(base, 'home');
    const env: NodeJS.ProcessEnv = { PATH: '/usr/bin', AGENT_OFFICE_SKIP_USER_PATH: '1' };
    const calls: string[][] = [];
    const lines: string[] = [];
    const install = (extra: Partial<Parameters<typeof npxInstall>[0]> = {}) =>
      npxInstall({ from, home, env, log: (line) => lines.push(line), run: (_c, args) => (calls.push(args), 0), pacmanHas: () => false, ...extra });
    const dest = process.platform === 'win32' ? join(home, 'AppData', 'Local', 'agent-office') : join(home, '.local', 'share', 'agent-office');
    return { home, dest, calls, lines, install, from };
  }
  const installedVersion = (dest: string) => JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8')).version;

  it('copies itself to the per-user folder, links or shims it and runs init from there', () => {
    const { home, dest, calls, lines, install } = setup();
    install({ noBrowser: true });
    expect(JSON.parse(readFileSync(join(dest, 'package.json'), 'utf8'))).toMatchObject({ name: 'agent-office', version: '1.2.0', bin: { 'agent-office': 'dist/cli/main.js' } });
    expect(calls).toEqual([[join(dest, 'dist', 'cli', 'main.js'), 'init', '--no-browser']]);
    if (process.platform === 'win32') expect(existsSync(join(dest, 'bin', 'agent-office.cmd'))).toBe(true);
    else {
      expect(lstatSync(join(home, '.local', 'bin', 'agent-office')).isSymbolicLink()).toBe(true);
      expect(lines.join('\n')).toContain('to your PATH');
    }
  });

  it('replaces an older installation whole', () => {
    const { dest, install } = setup();
    put(dest, 'package.json', '{"name":"agent-office","version":"1.1.0"}');
    put(dest, 'stale.txt', 'x');
    install();
    expect(installedVersion(dest)).toBe('1.2.0');
    expect(existsSync(join(dest, 'stale.txt'))).toBe(false);
    expect(existsSync(`${dest}.old`)).toBe(false);
    expect(existsSync(`${dest}.new`)).toBe(false);
  });

  it('changes nothing for a newer version, a pacman package, a foreign folder or --dry-run', () => {
    const { dest, calls, lines, install } = setup();
    install({ dryRun: true });
    expect(existsSync(dest)).toBe(false);
    install({ platform: 'linux', pacmanHas: () => true });
    expect(existsSync(dest)).toBe(false);
    mkdirSync(dest, { recursive: true });
    writeFileSync(join(dest, 'mine.txt'), 'x');
    expect(() => install()).toThrow(/not an Agent Office installation/);
    put(dest, 'package.json', '{"name":"agent-office","version":"2.0.0"}');
    install();
    expect(installedVersion(dest)).toBe('2.0.0');
    expect(lines.join('\n')).toContain('pacman');
    expect(lines.join('\n')).toContain('newer');
    expect(calls).toEqual([]);
  });
});
