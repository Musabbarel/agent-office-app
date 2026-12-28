// `shell install`: a `t3` wrapper function that also opens the office. The real t3 is never modified.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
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
// " +nl" records that install had to terminate the last line, so uninstall can undo that too.
const BLOCK = new RegExp(`(\\n)?${BEGIN}( \\+nl)?\\r?\\n[\\s\\S]*?${END}\\r?\\n?`, 'g');

const quotePosix = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;
const quoteFish = (text: string): string => `'${text.replace(/[\\']/g, '\\$&')}'`;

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

const read = (file: string): string | undefined => {
  try {
    // latin1 round-trips every byte, so the rest of a user's file is never re-encoded.
    return readFileSync(file, 'latin1');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

const fishFunction = (home: string): string => join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'fish', 'functions', 't3.fish');
const rcFiles = (home: string): string[] => [join(home, '.bashrc'), join(process.env.ZDOTDIR || home, '.zshrc')];

/** Whether a `t3` wrapper that runs this installation exists. */
export const wrapperHere = (): boolean =>
  [fishFunction(homedir()), ...rcFiles(homedir())].some((file) => read(file)?.includes(Buffer.from(main()).toString('latin1')));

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
  const existing = read(fishPath);
  if (existing !== undefined && !existing.startsWith(OWNED)) {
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

  for (const file of rcFiles(home)) {
    const content = read(file);
    if (content === undefined) continue;
    const blocks = [...content.matchAll(BLOCK)];
    if (blocks.length !== content.split(BEGIN).length - 1) {
      refuse(`${file} has a damaged agent-office block; fix it by hand. Left unchanged.`);
      continue;
    }
    // Keep a preceding newline unless install added it.
    let next = content.replace(BLOCK, (_all, newline: string | undefined, added) => (added ? '' : (newline ?? '')));
    if (action === 'install') {
      const terminated = next === '' || next.endsWith('\n');
      const block = Buffer.from(posixBlock(terminated ? '' : ' +nl')).toString('latin1');
      next += (terminated ? '' : '\n') + block;
    }
    if (next !== content) writeFileSync(file, next, 'latin1');
    if (action === 'install') messages.push(`Installed the t3 function in ${file}`);
    else if (blocks.length) messages.push(`Removed the t3 function from ${file}`);
  }

  if (!messages.length) messages.push('Nothing to do: no fish, bash or zsh setup found.');
  else if (ok) messages.push('Open a new terminal for the change to take effect.');
  return { messages, ok };
}
