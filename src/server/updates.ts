// Daily check for a newer packaged release. Never downloads or runs anything.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const DEFAULT_REPO = 'Musabbarel/agent-office-app';
export const DEFAULT_BASE_URL = `https://github.com/${DEFAULT_REPO}/releases/latest/download`;

const INITIAL_DELAY_MS = 60_000;
const CHECK_INTERVAL_MS = 24 * 60 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_LATEST_BYTES = 64;
const VERSION = /^\d+\.\d+\.\d+$/;
const USER_AGENT = 'agent-office';

export interface PackageInfo {
  version: string;
  /** True only for a built package (its package.json points at main.js), not a source checkout. */
  packaged: boolean;
}

export function readPackage(dir: string): PackageInfo {
  const raw = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    version?: unknown;
    bin?: unknown;
  };
  const version = typeof raw.version === 'string' ? raw.version : '';
  const bin = typeof raw.bin === 'string'
    ? raw.bin
    : typeof raw.bin === 'object' && raw.bin !== null && typeof (raw.bin as Record<string, unknown>)['agent-office'] === 'string'
      ? ((raw.bin as Record<string, unknown>)['agent-office'] as string)
      : '';
  return { version, packaged: /(?:^|[/\\])main\.js$/.test(bin) };
}

export function parseVersion(value: string): [number, number, number] | null {
  if (!VERSION.test(value)) return null;
  const parts = value.split('.').map(Number);
  if (parts.some((n) => !Number.isSafeInteger(n))) return null;
  return parts as [number, number, number];
}

/** Positive when `a` is newer than `b`, negative when older, 0 when equal. */
export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) throw new Error(`Invalid version: ${!left ? a : b}`);
  for (let i = 0; i < 3; i++) {
    if (left[i]! !== right[i]!) return left[i]! - right[i]!;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const left = parseVersion(candidate);
  const right = parseVersion(current);
  if (!left || !right) return false;
  for (let i = 0; i < 3; i++) {
    if (left[i]! !== right[i]!) return left[i]! > right[i]!;
  }
  return false;
}

export function resolveBaseUrl(override?: string, env: NodeJS.ProcessEnv = process.env): string {
  return (override || env.AGENT_OFFICE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

export interface FetchLatestOptions {
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/** Plain GET for `latest.txt` with no identifying headers; any error or bad body returns null. */
export async function fetchLatestVersion(options: FetchLatestOptions = {}): Promise<string | null> {
  const url = `${resolveBaseUrl(options.baseUrl)}/latest.txt`;
  const timeout = AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'user-agent': USER_AGENT },
      redirect: 'follow',
      credentials: 'omit',
      signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const length = Number(response.headers.get('content-length'));
    if (Number.isFinite(length) && length > MAX_LATEST_BYTES) {
      await response.body.cancel().catch(() => {});
      return null;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_LATEST_BYTES) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString('utf8').trim();
    return parseVersion(text) ? text : null;
  } catch {
    return null;
  }
}

export interface UpdateCheckerOptions {
  currentVersion: string;
  packaged: boolean;
  enabled: boolean;
  baseUrl?: string;
  initialDelayMs?: number;
  intervalMs?: number;
  timeoutMs?: number;
  onChange?: () => void;
}

export interface UpdateChecker {
  readonly available: string | undefined;
  setEnabled(enabled: boolean): void;
  stop(): void;
}

export function createUpdateChecker(options: UpdateCheckerOptions): UpdateChecker {
  let enabled = false;
  let stopped = false;
  let available: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let inflight: AbortController | undefined;

  const setAvailable = (next: string | undefined): void => {
    if (available === next) return;
    available = next;
    options.onChange?.();
  };

  const cancel = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (inflight) {
      inflight.abort();
      inflight = undefined;
    }
  };

  const schedule = (delayMs: number): void => {
    if (!options.packaged || !enabled || stopped) return;
    timer = setTimeout(() => void run(), delayMs);
    timer.unref();
  };

  const run = async (): Promise<void> => {
    timer = undefined;
    if (!options.packaged || !enabled || stopped) return;
    const controller = new AbortController();
    inflight = controller;
    const latest = await fetchLatestVersion({
      baseUrl: options.baseUrl,
      timeoutMs: options.timeoutMs,
      signal: controller.signal,
    });
    if (inflight === controller) inflight = undefined;
    if (!enabled || stopped) return;
    if (latest !== null) {
      setAvailable(isNewerVersion(latest, options.currentVersion) ? latest : undefined);
    }
    schedule(options.intervalMs ?? CHECK_INTERVAL_MS);
  };

  const setEnabled = (next: boolean): void => {
    if (next === enabled) return;
    enabled = next;
    if (!enabled) {
      cancel();
      setAvailable(undefined);
      return;
    }
    schedule(options.initialDelayMs ?? INITIAL_DELAY_MS);
  };

  setEnabled(options.enabled);

  return {
    get available() {
      return available;
    },
    setEnabled,
    stop() {
      stopped = true;
      cancel();
    },
  };
}
