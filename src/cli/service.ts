// The login service that `init` sets up (systemd on Linux, launchd on macOS, Task Scheduler on Windows),
// and whether this installation uses it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { configDir, privateDir } from '../server/config.ts';
import { REPO_DIR } from '../server/server.ts';

export const SERVICE = 'agent-office.service';
export const UNIT_MARKER = '# Managed by Agent Office';
export const LAUNCHD_LABEL = 'agent-office';
export const PLIST_MARKER = '<!-- Managed by Agent Office -->';
export const TASK_NAME = 'AgentOffice';
export const TASK_MARKER = 'Managed by Agent Office';

/** Arguments are paths, so they are quoted and `%` and `$` are escaped for systemd. */
const quote = (value: string): string =>
  /^[\w/.@+-]+$/.test(value) ? value : `"${value.replace(/[\\"]/g, '\\$&').replaceAll('%', '%%').replaceAll('$', '$$$$')}"`;

export function unitFile(command: string[], environment: Record<string, string> = {}): string {
  return [
    UNIT_MARKER,
    '[Unit]',
    'Description=Agent Office, a live office for your AI coding agents',
    '',
    '[Service]',
    ...Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}`),
    `ExecStart=${command.map(quote).join(' ')}`,
    'Restart=on-failure',
    'RestartSec=2',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

const xmlEscape = (value: string): string =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

export function plistFile(command: string[], environment: Record<string, string> = {}, logFile?: string): string {
  const envEntries = Object.entries(environment);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    PLIST_MARKER,
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${xmlEscape(LAUNCHD_LABEL)}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    ...command.map((arg) => `    <string>${xmlEscape(arg)}</string>`),
    '  </array>',
    ...(envEntries.length
      ? [
          '  <key>EnvironmentVariables</key>',
          '  <dict>',
          ...envEntries.flatMap(([name, value]) => [`    <key>${xmlEscape(name)}</key>`, `    <string>${xmlEscape(value)}</string>`]),
          '  </dict>',
        ]
      : []),
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <dict>',
    '    <key>SuccessfulExit</key>',
    '    <false/>',
    '  </dict>',
    '  <key>ThrottleInterval</key>',
    '  <integer>2</integer>',
    ...(logFile
      ? [
          '  <key>StandardOutPath</key>',
          `  <string>${xmlEscape(logFile)}</string>`,
          '  <key>StandardErrorPath</key>',
          `  <string>${xmlEscape(logFile)}</string>`,
        ]
      : []),
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/** Quotes one argument for Windows `CommandLineToArgvW` / UCRT. */
export const quoteWindowsArg = (value: string): string =>
  `"${value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;

/** WSH JScript wrapper run by GUI `wscript.exe`, so `node.exe` starts with no console window or flash. */
export function taskLauncher(command: string[], environment: Record<string, string> = {}): string {
  const cmdLine = command.map(quoteWindowsArg).join(' ');
  return [
    `// ${TASK_MARKER}`,
    'var shell = WScript.CreateObject("WScript.Shell");',
    ...(Object.keys(environment).length
      ? [
          'var env = shell.Environment("PROCESS");',
          ...Object.entries(environment).map(([name, value]) => `env(${JSON.stringify(name)}) = ${JSON.stringify(value)};`),
        ]
      : []),
    `var cmd = ${JSON.stringify(cmdLine)};`,
    'var fails = 0;',
    'for (;;) {',
    '  var started = new Date().getTime();',
    '  var code = shell.Run(cmd, 0, true);',
    '  if (code === 0) WScript.Quit(0);',
    '  fails = new Date().getTime() - started < 5000 ? fails + 1 : 1;',
    '  if (fails >= 5) WScript.Quit(code);',
    '  WScript.Sleep(2000);',
    '}',
    '',
  ].join('\r\n');
}

export function taskXml(userId: string, launcherFile: string): string {
  const args = `//B //NoLogo //E:jscript ${quoteWindowsArg(launcherFile)}`;
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    '  <RegistrationInfo>',
    `    <Description>Agent Office, a live office for your AI coding agents (${TASK_MARKER})</Description>`,
    '  </RegistrationInfo>',
    '  <Triggers>',
    '    <LogonTrigger>',
    '      <Enabled>true</Enabled>',
    `      <UserId>${xmlEscape(userId)}</UserId>`,
    '    </LogonTrigger>',
    '  </Triggers>',
    '  <Principals>',
    '    <Principal id="Author">',
    `      <UserId>${xmlEscape(userId)}</UserId>`,
    '      <LogonType>InteractiveToken</LogonType>',
    '      <RunLevel>LeastPrivilege</RunLevel>',
    '    </Principal>',
    '  </Principals>',
    '  <Settings>',
    '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>',
    '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>',
    '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>',
    '    <AllowHardTerminate>true</AllowHardTerminate>',
    '    <StartWhenAvailable>true</StartWhenAvailable>',
    '    <AllowStartOnDemand>true</AllowStartOnDemand>',
    '    <Enabled>true</Enabled>',
    '    <Hidden>false</Hidden>',
    '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>',
    '    <RestartOnFailure>',
    '      <Interval>PT1M</Interval>',
    '      <Count>3</Count>',
    '    </RestartOnFailure>',
    '  </Settings>',
    '  <Actions Context="Author">',
    '    <Exec>',
    '      <Command>wscript.exe</Command>',
    `      <Arguments>${xmlEscape(args)}</Arguments>`,
    '    </Exec>',
    '  </Actions>',
    '</Task>',
    '',
  ].join('\r\n');
}

/** What `init` did for this user, so that `deinit` can undo exactly that. */
export interface InitRecord {
  installDir: string;
  service: boolean;
  /** A unit, plist or helper file that `init` wrote. A packaged unit is not listed. */
  unit?: string;
  tools: string[];
  root?: string;
  /** Folders that did not exist before. */
  dirs: string[];
  /** The config file as it was, or `null` when there was none. */
  config: string | null;
  createdHome: boolean;
  createdLog: boolean;
}

export const recordFile = (): string => join(configDir(), 'init.json');

export function readRecord(): InitRecord | undefined {
  try {
    return JSON.parse(readFileSync(recordFile(), 'utf8')) as InitRecord;
  } catch {
    return undefined;
  }
}

/** Only for the installation that ran `init`: a checkout next to it keeps starting its own server. */
export function serviceInUse(): boolean {
  const record = readRecord();
  return !!record?.service && record.installDir === REPO_DIR;
}

export const systemctl = (...args: string[]): boolean =>
  spawnSync('systemctl', ['--user', ...args, ...(['daemon-reload', 'show-environment'].includes(args[0]!) ? [] : [SERVICE])], {
    stdio: 'ignore',
    timeout: 20_000,
  }).status === 0;

const launchctl = (...args: string[]): boolean =>
  spawnSync('launchctl', args, { stdio: 'ignore', timeout: 20_000 }).status === 0;

const launchdDomain = (): string => `gui/${process.getuid!()}`;
const launchdTarget = (): string => `${launchdDomain()}/${LAUNCHD_LABEL}`;
export const launchdPlist = (): string => join(homedir(), 'Library', 'LaunchAgents', `${LAUNCHD_LABEL}.plist`);

const schtasks = (...args: string[]) =>
  spawnSync('schtasks', args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 20_000, windowsHide: true });

function windowsUser(): string | undefined {
  const out = spawnSync('whoami', [], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  const name = out.status === 0 ? out.stdout.trim() : '';
  return name || undefined;
}

/** `'ours'`, `'foreign'` or `'none'`; `'unavailable'` when Task Scheduler cannot be queried. */
function windowsTaskState(): 'ours' | 'foreign' | 'none' | 'unavailable' {
  if (process.env.AGENT_OFFICE_NO_SERVICE === '1') return 'unavailable';
  if (schtasks('/?').status !== 0) return 'unavailable';
  const query = schtasks('/Query', '/TN', TASK_NAME, '/XML');
  if (query.status !== 0) return 'none';
  const xml = query.stdout;
  const text = xml.includes(0) ? xml.toString('utf16le') : xml.toString('utf8');
  return text.includes(TASK_MARKER) ? 'ours' : 'foreign';
}

export const isOurServiceFile = (content: string | undefined): boolean =>
  content !== undefined &&
  (content.startsWith(UNIT_MARKER) || content.includes(PLIST_MARKER) || content.startsWith(`// ${TASK_MARKER}`));

export interface ServicePlan {
  label: string;
  file: string;
  content?: string;
}

const PACKAGED_UNIT = `/usr/lib/systemd/user/${SERVICE}`;
const userUnit = (): string => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'systemd', 'user', SERVICE);
const readText = (file: string): string | undefined => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);

export function noServiceName(): string {
  if (process.platform === 'darwin') return 'launchd user agent';
  if (process.platform === 'win32') return 'scheduled task';
  return 'systemd user service';
}

export function serviceLogHint(logFile: string): string {
  return process.platform === 'linux' ? 'journalctl --user -u agent-office' : logFile;
}

/** Plans the login service for this user, or `undefined` when unavailable or occupied by a foreign file/task. */
export function planService(command: string[], environment: Record<string, string>): ServicePlan | undefined {
  if (process.env.AGENT_OFFICE_NO_SERVICE === '1') return undefined;
  if (process.platform === 'linux') {
    if (!systemctl('show-environment')) return undefined;
    if (REPO_DIR === '/usr/lib/agent-office/' && !Object.keys(environment).length && existsSync(PACKAGED_UNIT)) {
      return { label: PACKAGED_UNIT, file: PACKAGED_UNIT };
    }
    const file = userUnit();
    const existing = readText(file);
    if (existing !== undefined && !existing.startsWith(UNIT_MARKER)) return undefined;
    return { label: file, file, content: unitFile(command, environment) };
  }
  if (process.platform === 'darwin') {
    if (!launchctl('print', launchdDomain())) return undefined;
    const file = launchdPlist();
    const existing = readText(file);
    if (existing !== undefined && !existing.includes(PLIST_MARKER)) return undefined;
    return { label: file, file, content: plistFile(command, environment, join(configDir(), 'server.log')) };
  }
  if (process.platform === 'win32') {
    const state = windowsTaskState();
    if (state === 'unavailable' || state === 'foreign' || !windowsUser()) return undefined;
    const file = join(configDir(), 'task.js');
    const existing = readText(file);
    if (existing !== undefined && !existing.startsWith(`// ${TASK_MARKER}`)) return undefined;
    return { label: `Task Scheduler: ${TASK_NAME}`, file, content: taskLauncher(command, environment) };
  }
  return undefined;
}

export function enableService(plan: ServicePlan): boolean {
  if (process.platform === 'linux') return systemctl('daemon-reload') && systemctl('enable') && systemctl('restart');
  if (process.platform === 'darwin') {
    launchctl('bootout', launchdTarget());
    return launchctl('bootstrap', launchdDomain(), plan.file) || launchctl('kickstart', '-k', launchdTarget());
  }
  if (process.platform === 'win32') {
    const user = windowsUser();
    if (!user || windowsTaskState() === 'foreign') return false;
    privateDir(configDir());
    const xmlFile = join(configDir(), `task-${process.pid}.xml`);
    try {
      mkdirSync(dirname(xmlFile), { recursive: true });
      writeFileSync(xmlFile, `\uFEFF${taskXml(user, plan.file)}`, { encoding: 'utf16le', mode: 0o600 });
      if (schtasks('/Create', '/TN', TASK_NAME, '/XML', xmlFile, '/F').status !== 0) return false;
      return schtasks('/Run', '/TN', TASK_NAME).status === 0;
    } finally {
      rmSync(xmlFile, { force: true });
    }
  }
  return false;
}

export function startService(): boolean {
  if (process.platform === 'linux') return systemctl('start');
  if (process.platform === 'darwin') {
    const file = readRecord()?.unit ?? launchdPlist();
    if (!readText(file)?.includes(PLIST_MARKER)) return false;
    return launchctl('kickstart', launchdTarget()) || launchctl('bootstrap', launchdDomain(), file);
  }
  if (process.platform === 'win32') {
    return windowsTaskState() === 'ours' && schtasks('/Run', '/TN', TASK_NAME).status === 0;
  }
  return false;
}

export function stopService(): boolean {
  if (process.platform === 'linux') return systemctl('stop');
  if (process.platform === 'darwin') return launchctl('bootout', launchdTarget());
  if (process.platform === 'win32') {
    return windowsTaskState() === 'ours' && schtasks('/End', '/TN', TASK_NAME).status === 0;
  }
  return false;
}

export function disableService(): void {
  if (process.platform === 'linux') {
    systemctl('disable', '--now');
  } else if (process.platform === 'darwin') {
    launchctl('bootout', launchdTarget());
  } else if (process.platform === 'win32' && windowsTaskState() === 'ours') {
    schtasks('/End', '/TN', TASK_NAME);
    schtasks('/Delete', '/TN', TASK_NAME, '/F');
  }
}

export function reloadService(): void {
  if (process.platform === 'linux') systemctl('daemon-reload');
}
