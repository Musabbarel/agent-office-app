// `shell install`: a `t3` wrapper function that also opens the office. The real t3 is never modified.
import { existsSync, mkdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDirectory } from '../server/config.ts';

const T3_SUBCOMMANDS = new Set(
  'help serve app pair auth environment browser project thread up status service update install uninstall theme trace doctor policy triage connect'.split(' '),
);
const T3_VALUE_FLAGS = new Set(
  '--mode --port --host --base-dir --dev-url --bootstrap-fd --tailscale-serve-port --log-level'.split(' '),
);
const T3_INFO_FLAGS = /^(--help|-h|--version|-v|--completions|--wizard)(=|$)/;

/** Whether `t3 <args>` launches the app: no args, only flags, or a directory. */
export function launchesT3App(args: string[], cwd: string = process.cwd()): boolean {
  if (args.some((arg) => T3_INFO_FLAGS.test(arg))) return false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (T3_VALUE_FLAGS.has(arg)) i++;
    else if (!arg.startsWith('-')) return !T3_SUBCOMMANDS.has(arg) && isDirectory(resolve(cwd, arg));
  }
  return true;
}

const OWNED = '# agent-office shell wrapper (managed by `agent-office shell install`)';
const BEGIN = '# >>> agent-office >>>';
const END = '# <<< agent-office <<<';
// " +nl" records that install had to terminate the last line; " +new" that install created the profile file.
const BLOCK = new RegExp(`(\\r?\\n)?${BEGIN}( \\+(?:nl|new))?\\r?\\n[\\s\\S]*?${END}\\r?\\n?`, 'g');

const quotePosix = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;
const quoteFish = (text: string): string => `'${text.replace(/[\\']/g, '\\$&')}'`;
const quotePowerShell = (text: string): string => `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`;

// From source this is main.ts; a packaged build has the bundled main.js in the same place.
const main = (): string => fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './main.ts' : './main.js', import.meta.url));

// The arguments are classified by `t3-hook` in the background, so t3 is never delayed.
function fishFile(): string {
  const node = quoteFish(process.execPath);
  const script = quoteFish(main());
  return `${OWNED}
function t3 --description 'T3 Code, plus Agent Office'
    if test -x ${node}; and test -f ${script}
        # sh detaches the process, so fish has no job to report.
        command sh -c '"$0" "$@" </dev/null >/dev/null 2>&1 &' ${node} ${script} t3-hook $argv >/dev/null 2>&1
    end
    command t3 $argv
end
`;
}

function posixBlock(suffix: string): string {
  const node = quotePosix(process.execPath);
  const script = quotePosix(main());
  return `${BEGIN}${suffix}
function t3 {
  if [ -x ${node} ] && [ -f ${script} ]; then
    ( ${node} ${script} t3-hook "$@" </dev/null >/dev/null 2>&1 & )
  fi
  command t3 "$@"
}
${END}
`;
}

function powerShellBlock(suffix: string, eol: string): string {
  const node = quotePowerShell(process.execPath);
  const script = quotePowerShell(main());
  return [
    `${BEGIN}${suffix}`,
    'function t3 {',
    `  $aoNode = ${node}`,
    `  $aoMain = ${script}`,
    '  if ((Test-Path -LiteralPath $aoNode -PathType Leaf) -and (Test-Path -LiteralPath $aoMain -PathType Leaf)) {',
    '    try {',
    '      $aoList = @($aoMain, \'t3-hook\') + @($args | ForEach-Object { [string]$_ })',
    '      $aoArgs = ($aoList | ForEach-Object { \'"\' + ($_ -replace \'(\\*)"\', \'$1$1\\"\' -replace \'(\\\\+)$\', \'$1$1\') + \'"\' }) -join \' \'',
    '      $aoPsi = New-Object System.Diagnostics.ProcessStartInfo',
    '      $aoPsi.FileName = $aoNode',
    '      $aoPsi.Arguments = $aoArgs',
    '      $aoPsi.CreateNoWindow = $true',
    '      $aoPsi.UseShellExecute = $false',
    '      [void][System.Diagnostics.Process]::Start($aoPsi)',
    '    } catch {}',
    '  }',
    "  $aoCmd = Get-Command -Name 't3' -CommandType Application, ExternalScript -ErrorAction Stop | Select-Object -First 1",
    '  & $aoCmd @args',
    '}',
    END,
    '',
  ].join(eol);
}

type Encoding = 'raw' | 'utf8-bom' | 'utf16le' | 'utf16be';

interface EncodedFile {
  encoding: Encoding;
  /** For `raw` and `utf8-bom`, byte-preserving latin1; for UTF-16, decoded code units. */
  text: string;
}

function swap16(buf: Buffer): Buffer {
  const copy = Buffer.from(buf);
  copy.swap16();
  return copy;
}

function readEncoded(file: string): EncodedFile | undefined {
  let buf: Buffer;
  try {
    buf = readFileSync(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return { encoding: 'utf16le', text: buf.subarray(2).toString('utf16le') };
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    return { encoding: 'utf16be', text: swap16(buf.subarray(2)).toString('utf16le') };
  }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return { encoding: 'utf8-bom', text: buf.subarray(3).toString('latin1') };
  }
  // latin1 round-trips every byte, so the rest of a user's file is never re-encoded.
  return { encoding: 'raw', text: buf.toString('latin1') };
}

function encodeBlock(utf8Block: string, encoding: Encoding): string {
  return encoding === 'utf16le' || encoding === 'utf16be' ? utf8Block : Buffer.from(utf8Block, 'utf8').toString('latin1');
}

function writeEncoded(file: string, { encoding, text }: EncodedFile): void {
  let out: Buffer;
  if (encoding === 'utf16le') out = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  else if (encoding === 'utf16be') out = Buffer.concat([Buffer.from([0xfe, 0xff]), swap16(Buffer.from(text, 'utf16le'))]);
  else if (encoding === 'utf8-bom') out = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'latin1')]);
  else out = Buffer.from(text, 'latin1');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, out);
}

const fishFunction = (home: string): string => join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'fish', 'functions', 't3.fish');
const rcFiles = (home: string): string[] => [join(home, '.bashrc'), join(process.env.ZDOTDIR || home, '.zshrc')];

function psProfileFiles(home: string): { existing: string[]; create: string[] } {
  const roots = [join(home, 'Documents')];
  const oneDrive = process.env.OneDrive;
  if (oneDrive && resolve(oneDrive).startsWith(resolve(home) + sep) && isDirectory(join(oneDrive, 'Documents'))) {
    roots.unshift(join(oneDrive, 'Documents'));
  }
  const candidates = [...new Set(roots)].flatMap((docs) => [
    join(docs, 'PowerShell', 'Microsoft.PowerShell_profile.ps1'),
    join(docs, 'PowerShell', 'profile.ps1'),
    join(docs, 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1'),
    join(docs, 'WindowsPowerShell', 'profile.ps1'),
  ]);
  const existing = candidates.filter(existsSync);
  const docs = roots[0]!;
  const create =
    process.platform === 'win32' && !existing.length
      ? [
          join(docs, 'PowerShell', 'Microsoft.PowerShell_profile.ps1'),
          join(docs, 'WindowsPowerShell', 'Microsoft.PowerShell_profile.ps1'),
        ]
      : [];
  return { existing, create };
}

/** Whether a `t3` wrapper that runs this installation exists. */
export function wrapperHere(): boolean {
  const home = homedir();
  const script = main();
  const needles = [quoteFish(script), quotePosix(script), quotePowerShell(script)];
  const files = [fishFunction(home), ...rcFiles(home), ...psProfileFiles(home).existing];
  return files.some((file) => {
    const read = readEncoded(file);
    if (!read) return false;
    return needles.some((needle) => read.text.includes(encodeBlock(needle, read.encoding)));
  });
}

export interface ShellResult {
  messages: string[];
  ok: boolean;
}

export function shell(action: 'install' | 'uninstall'): ShellResult {
  const home = homedir();
  const messages: string[] = [];
  let ok = true;
  const refuse = (message: string): void => {
    messages.push(message);
    ok = false;
  };

  const fishDir = join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'fish');
  const fishPath = fishFunction(home);
  const existing = readEncoded(fishPath);
  if (existing !== undefined && !existing.text.startsWith(OWNED)) {
    refuse(`${fishPath} exists and was not created by agent-office; left unchanged.`);
  } else if (action === 'uninstall') {
    if (existing !== undefined) {
      rmSync(fishPath);
      messages.push(`Removed ${fishPath}`);
    }
  } else if (existsSync(fishDir)) {
    mkdirSync(join(fishDir, 'functions'), { recursive: true });
    writeFileSync(fishPath, fishFile());
    messages.push(`Installed ${fishPath}`);
  }

  const updateBlockFile = (file: string, powerShell: boolean, createIfMissing = false): void => {
    const loaded = readEncoded(file);
    if (!loaded && !createIfMissing) return;
    // UTF-8 with BOM is read as UTF-8 by both Windows PowerShell 5.1 and PowerShell 7.
    const encoding: Encoding = loaded?.encoding ?? 'utf8-bom';
    const content = loaded?.text ?? '';
    const blocks = [...content.matchAll(BLOCK)];
    if (blocks.length !== content.split(BEGIN).length - 1) {
      refuse(`${file} has a damaged agent-office block; fix it by hand. Left unchanged.`);
      return;
    }
    const hadNew = !loaded || blocks.some((b) => b[2] === ' +new');
    // Keep a preceding newline unless install added it.
    let next = content.replace(BLOCK, (_all, newline: string | undefined, tag: string | undefined) =>
      tag === ' +nl' ? '' : (newline ?? ''),
    );
    if (action === 'install') {
      const eol = powerShell && (content.includes('\r\n') || content === '') ? '\r\n' : '\n';
      const terminated = next === '' || next.endsWith('\n');
      const suffix = hadNew && next === '' ? ' +new' : terminated ? '' : ' +nl';
      const rawBlock = powerShell ? powerShellBlock(suffix, eol) : posixBlock(suffix);
      next += (terminated ? '' : eol) + encodeBlock(rawBlock, encoding);
    } else if (hadNew && next === '' && loaded) {
      rmSync(file);
      try {
        rmdirSync(dirname(file));
      } catch {
        // Not empty.
      }
      messages.push(`Removed ${file}`);
      return;
    }
    if (!loaded || next !== content) writeEncoded(file, { encoding, text: next });
    if (action === 'install') messages.push(`Installed the t3 function in ${file}`);
    else if (blocks.length) messages.push(`Removed the t3 function from ${file}`);
  };

  for (const file of rcFiles(home)) updateBlockFile(file, false);
  const ps = psProfileFiles(home);
  for (const file of ps.existing) updateBlockFile(file, true);
  if (action === 'install') for (const file of ps.create) updateBlockFile(file, true, true);

  if (!messages.length) messages.push('Nothing to do: no fish, bash, zsh or PowerShell setup found.');
  else if (ok) messages.push('Open a new terminal for the change to take effect.');
  return { messages, ok };
}
