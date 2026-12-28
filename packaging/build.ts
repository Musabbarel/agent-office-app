// `npm run package`: the self-contained build, the Linux/macOS tarball, the Windows zip and the Arch package, all in release/.
// `node packaging/build.ts --out <dir>` builds elsewhere and leaves the repository untouched.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { crc32, deflateRawSync } from 'node:zlib';
import { build, type Rolldown } from 'vite';
import { NPM_NAME } from '../src/cli/npx.ts';
import { sha256 } from '../src/cli/release.ts';
import { unitFile } from '../src/cli/service.ts';
import { RELEASE_KEYS } from '../src/shared/release-keys.ts';

const root = fileURLToPath(new URL('../', import.meta.url));
/** What the built code needs: chokidar's own minimum is 20.19, `enableCompileCache` came with 22.1. */
const NODE = '>=22.1';

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const out = resolve(values.out ?? join(root, 'release'));
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const name = `agent-office-${manifest.version}`;
const stage = join(out, name);
process.chdir(root);
rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

const bundled = new Set<string>();
function collect(result: unknown): void {
  for (const { output } of [result].flat() as Rolldown.RolldownOutput[]) {
    for (const chunk of output) {
      for (const id of chunk.type === 'chunk' ? chunk.moduleIds : []) {
        const found = /.*node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)/.exec(id);
        if (found) bundled.add(found[1]!);
      }
    }
  }
}

const node = async (folder: string, input: Record<string, string>): Promise<void> =>
  collect(
    await build({
      configFile: false,
      root,
      publicDir: false,
      logLevel: 'warn',
      // ws works without its two optional native helpers, and must not look for them in folders above an installation.
      ssr: { noExternal: true, external: ['bufferutil', 'utf-8-validate'] },
      define: { 'process.env.WS_NO_BUFFER_UTIL': '"1"', 'process.env.WS_NO_UTF_8_VALIDATE': '"1"' },
      build: {
        ssr: true,
        target: 'node22',
        minify: false,
        outDir: join(stage, 'dist', folder),
        // All files sit two folders below the root, like the sources, so relative paths stay the same.
        rolldownOptions: { input, output: { entryFileNames: '[name].js', chunkFileNames: '[name].js' } },
      },
    }),
  );

collect(await build({ configFile: join(root, 'vite.config.ts'), logLevel: 'warn', build: { outDir: join(stage, 'dist', 'web') } }));
await node('cli', { main: 'src/cli/main.ts' });
// Built on its own, so that a hook loads nothing of the server.
await node('hooks', { hook: 'src/hooks/hook.ts' });
chmodSync(join(stage, 'dist', 'cli', 'main.js'), 0o755);

cpSync(join(root, 'assets'), join(stage, 'assets'), { recursive: true, filter: (file) => !/[/\\]\./.test(file.slice(root.length - 1)) });
for (const file of ['README.md', 'LICENSE']) cpSync(join(root, file), join(stage, file));
mkdirSync(join(stage, 'docs'));
cpSync(join(root, 'docs', 'agent-instructions.md'), join(stage, 'docs', 'agent-instructions.md'));
const { version, description, license, repository, type } = manifest;
const own = { name: manifest.name, version, description, license, repository, type, bin: { 'agent-office': 'dist/cli/main.js' }, engines: { node: NODE } };
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(own, null, 2)}\n`);

const notices = [...bundled].sort().map((dependency) => {
  const folder = join(root, 'node_modules', dependency);
  const { version } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const licence = readdirSync(folder).find((file) => /^(licen[cs]e|copying)/i.test(file));
  if (!licence) throw new Error(`No licence file for the bundled package ${dependency}`);
  return `## ${dependency} ${version}\n\n\`\`\`\n${readFileSync(join(folder, licence), 'utf8').trim()}\n\`\`\`\n`;
});
// Ships inside three's folder under its own licence.
if (bundled.has('three')) {
  const header = readFileSync(join(root, 'node_modules/three/examples/jsm/libs/meshopt_decoder.module.js'), 'utf8').split('\n').filter((line) => line.startsWith('//'));
  notices.push(`## meshoptimizer decoder (part of three)\n\n\`\`\`\n${header.join('\n')}\n\`\`\`\n`);
}
writeFileSync(
  join(stage, 'THIRD-PARTY-NOTICES.md'),
  `# Third-party notices\n\nAgent Office bundles the following software.\n\n${notices.join('\n')}\n## Logos\n\nClaude, Anthropic, OpenAI, ChatGPT, Gemini and Google are trademarks of their owners. Sources: assets/logos/README.md. Their use here implies no endorsement.\n`,
);

mkdirSync(join(stage, 'share'));
writeFileSync(join(stage, 'share', 'agent-office.service'), unitFile(['/usr/bin/agent-office', 'start']));
cpSync(join(root, 'packaging', 'agent-office.desktop'), join(stage, 'share', 'agent-office.desktop'));

// The npm package: the same app under the name that is free there. `npx` installs it (src/cli/npx.ts).
const npm = join(out, 'npm');
cpSync(stage, npm, { recursive: true });
const HOMEPAGE = 'https://musabbarel.github.io/agent-office-app/';
const published = {
  name: NPM_NAME,
  version,
  description,
  license,
  repository: { type: 'git', url: 'git+https://github.com/Musabbarel/agent-office-app.git' },
  homepage: HOMEPAGE,
  keywords: ['ai', 'agents', 'claude-code', 'codex', 'dashboard', 'localhost', 'three'],
  type,
  bin: { [NPM_NAME]: 'dist/cli/main.js', 'agent-office': 'dist/cli/main.js' },
  engines: { node: NODE },
};
writeFileSync(join(npm, 'package.json'), `${JSON.stringify(published, null, 2)}\n`);
writeFileSync(
  join(npm, 'README.md'),
  `# Agent Office

Your AI coding agents, working in a tiny 3D office on your own computer. It runs on localhost only, on Linux, macOS and Windows (Node.js 22.1 or newer).

![The office](https://raw.githubusercontent.com/Musabbarel/agent-office-app/main/docs/images/office-live.webp)

\`\`\`sh
npx ${NPM_NAME} demo      # look first, installs nothing
npx ${NPM_NAME}           # install for your user and set up
agent-office open           # open again
agent-office update         # update
agent-office deinit         # undo the setup
\`\`\`

[Try it in your browser](${HOMEPAGE}) · [Source and guide](https://github.com/Musabbarel/agent-office-app)
`,
);

function run(command: string, args: string[], cwd = out, env: Record<string, string> = {}): string {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.error?.message ?? result.stdout}`);
  return result.stdout;
}
function checksum(file: string): string {
  const sum = sha256(readFileSync(join(out, file)));
  writeFileSync(join(out, `${file}.sha256`), `${sum}  ${file}\n`);
  return sum;
}

function listRelativeFiles(dir: string, prefix: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((entry) => {
      const full = join(dir, entry);
      const rel = `${prefix}/${entry}`;
      return statSync(full).isDirectory() ? listRelativeFiles(full, rel) : [rel];
    });
}

/** Deterministic PKZIP writer so Windows releases need no external `zip` binary. */
function writeZip(zipFile: string, folderName: string, epochSeconds: number): void {
  const date = new Date(Math.max(epochSeconds * 1000, Date.UTC(1980, 0, 1)));
  const dosTime = ((date.getUTCHours() << 11) | (date.getUTCMinutes() << 5) | (date.getUTCSeconds() >> 1)) & 0xffff;
  const dosDate = (((date.getUTCFullYear() - 1980) << 9) | ((date.getUTCMonth() + 1) << 5) | date.getUTCDate()) & 0xffff;
  const files = listRelativeFiles(join(out, folderName), folderName);
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const rel of files) {
    const full = join(out, ...rel.split('/'));
    const raw = readFileSync(full);
    const deflated = deflateRawSync(raw, { level: 9 });
    const store = deflated.length >= raw.length;
    const data = store ? raw : deflated;
    const method = store ? 0 : 8;
    const sum = crc32(raw) >>> 0;
    const nameBytes = Buffer.from(rel, 'utf8');
    const mode = rel.endsWith('/main.js') ? 0o100755 : 0o100644;

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    nameBytes.copy(local, 30);

    const central = Buffer.alloc(46 + nameBytes.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE((mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    nameBytes.copy(central, 46);

    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  writeFileSync(join(out, zipFile), Buffer.concat([...localParts, ...centralParts, end]));
}

// Same input, same bytes: fixed order, owner, modes and the date of the last commit.
const epoch = process.env.SOURCE_DATE_EPOCH || spawnSync('git', ['log', '-1', '--format=%ct'], { encoding: 'utf8' }).stdout?.trim() || '0';
const tar = `${name}-linux.tar`;
const tarBin = ['gtar', 'tar'].find((cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).stdout?.includes('GNU tar'));
if (tarBin) {
  run(tarBin, ['--sort=name', `--mtime=@${epoch}`, '--owner=0', '--group=0', '--numeric-owner', '--mode=u+rwX,go+rX,go-w', '--format=gnu', '-cf', tar, name]);
  run('gzip', ['-n', '-9', '-f', tar]);
} else if (values.out) {
  // BSD tar on macOS and Windows builds a local test archive; official releases require GNU tar for reproducibility.
  run('tar', ['-czf', `${tar}.gz`, name], out, { COPYFILE_DISABLE: '1' });
} else {
  throw new Error('GNU tar is required to build a reproducible release archive.');
}
const sum = checksum(`${tar}.gz`);

const zip = `${name}-windows.zip`;
writeZip(zip, name, Number(epoch));
checksum(zip);

writeFileSync(join(out, 'latest.txt'), `${version}\n`);
cpSync(join(root, 'packaging', 'install.sh'), join(out, 'install.sh'));
cpSync(join(root, 'packaging', 'install.ps1'), join(out, 'install.ps1'));

if (!values.out) {
  const pkgbuild = join(root, 'packaging', 'arch', 'PKGBUILD');
  const text = readFileSync(pkgbuild, 'utf8')
    .replace(/^pkgver=.*$/m, `pkgver=${version}`)
    .replace(/^sha256sums=.*$/m, `sha256sums=('${sum}')`);
  writeFileSync(pkgbuild, text);
  if (existsSync('/usr/bin/makepkg')) {
    // makepkg records its folders and every installed package of this machine in .BUILDINFO, which
    // everybody who gets the file can read: hence a neutral folder, and a `pacman` that lists nothing.
    const arch = mkdtempSync(join(tmpdir(), 'agent-office-build-'));
    cpSync(join(root, 'packaging', 'arch'), arch, { recursive: true });
    cpSync(join(out, `${tar}.gz`), join(arch, `${tar}.gz`));
    const env = { PKGDEST: out, SRCDEST: arch, BUILDDIR: join(arch, 'build'), PKGEXT: '.pkg.tar.zst', SOURCE_DATE_EPOCH: epoch, PACMAN: 'true' };
    run('makepkg', ['-f', '--nodeps'], arch, env);
    writeFileSync(join(root, 'packaging', 'arch', '.SRCINFO'), run('makepkg', ['--printsrcinfo'], arch));
    for (const file of readdirSync(out).filter((file) => file.endsWith('.pkg.tar.zst'))) {
      const info = run('bsdtar', ['-xOf', file, '.BUILDINFO', '.PKGINFO']);
      if (info.includes(homedir()) || /^installed/m.test(info)) throw new Error(`${file} tells about this machine; do not give it away.`);
      checksum(file);
      if (existsSync('/usr/bin/namcap')) console.log(run('namcap', [file]));
    }
    rmSync(arch, { recursive: true, force: true });
  } else console.log('makepkg not found: the Arch package was not built.');
}
// Every file that gets uploaded; packaging/sign.ts signs this list.
const uploaded = readdirSync(out).filter((file) => statSync(join(out, file)).isFile()).sort();
writeFileSync(join(out, 'SHA256SUMS'), [`# agent-office ${version}`, ...uploaded.map((file) => `${sha256(readFileSync(join(out, file)))}  ${file}`), ''].join('\n'));
console.log(`Built ${out}`);
console.log(`Not signed yet: ${RELEASE_KEYS.length ? 'run `node packaging/sign.ts` before uploading.' : 'no release key exists (packaging/README.md).'}`);
