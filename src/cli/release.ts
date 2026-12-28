// The signed list of a release's files (SHA256SUMS), shared by `agent-office update` and packaging/sign.ts.
import { createHash, createPublicKey, verify } from 'node:crypto';

export interface ReleaseSums {
  version: string;
  /** File name to SHA-256 in hex. */
  files: Map<string, string>;
}

export const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex');

/** Throws unless one of `keys` signed exactly these bytes. */
export function verifySums(sums: Buffer, signature: string, keys: readonly string[]): ReleaseSums {
  const bytes = Buffer.from(signature.trim(), 'base64');
  const signed = keys.some((key) => verify(null, sums, createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }), bytes));
  if (!signed) throw new Error('The signature of SHA256SUMS does not match any trusted release key.');
  const [first = '', ...lines] = sums.toString('utf8').split('\n');
  const version = /^# agent-office (\d+\.\d+\.\d+)$/.exec(first)?.[1];
  if (!version) throw new Error('SHA256SUMS does not start with a version line.');
  const files = new Map<string, string>();
  for (const line of lines) {
    const found = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (found) files.set(found[2]!, found[1]!);
  }
  return { version, files };
}
