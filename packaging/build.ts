// `npm run package`: the self-contained build, the Linux archive and the Arch package, all in release/.
// `node packaging/build.ts --out <dir>` builds elsewhere and leaves the repository untouched.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build, type Rolldown } from 'vite';
import { unitFile } from '../src/cli/service.ts';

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

function run(command: string, args: string[], cwd = out, env: Record<string, string> = {}): string {
  const result = spawnSync(command, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.error?.message ?? result.stdout}`);
  return result.stdout;
}
function checksum(file: string): string {
  const sum = createHash('sha256').update(readFileSync(join(out, file))).digest('hex');
  writeFileSync(join(out, `${file}.sha256`), `${sum}  ${file}\n`);
  return sum;
}

// Same input, same bytes: fixed order, owner, modes and the date of the last commit.
const epoch = process.env.SOURCE_DATE_EPOCH || spawnSync('git', ['log', '-1', '--format=%ct'], { encoding: 'utf8' }).stdout?.trim() || '0';
const tar = `${name}-linux.tar`;
run('tar', ['--sort=name', `--mtime=@${epoch}`, '--owner=0', '--group=0', '--numeric-owner', '--mode=u+rwX,go+rX,go-w', '--format=gnu', '-cf', tar, name]);
run('gzip', ['-n', '-9', '-f', tar]);
const sum = checksum(`${tar}.gz`);
writeFileSync(join(out, 'latest.txt'), `${version}\n`);
cpSync(join(root, 'packaging', 'install.sh'), join(out, 'install.sh'));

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
console.log(`Built ${out}`);
