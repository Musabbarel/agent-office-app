// `node packaging/sign.ts --new-key` creates the release key; `node packaging/sign.ts` signs release/SHA256SUMS with it.
// The passphrase comes from the file named in AGENT_OFFICE_KEY_PASSPHRASE_FILE, else from a hidden prompt.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { verifySums } from '../src/cli/release.ts';
import { RELEASE_KEYS } from '../src/shared/release-keys.ts';

const publicText = (key: KeyObject): string => createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');

/** Writes a new encrypted private key, never over an existing one, and returns the public key. */
export function newKey(file: string, passphrase: string): string {
  if (!passphrase) throw new Error('The passphrase must not be empty.');
  if (existsSync(file)) throw new Error(`${file} exists; it is not overwritten.`);
  const { privateKey } = generateKeyPairSync('ed25519');
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), { flag: 'wx', mode: 0o600 });
  chmodSync(file, 0o600);
  return publicText(privateKey);
}

/** Signs `<folder>/SHA256SUMS` into SHA256SUMS.sig, only if a key in the source accepts the result. */
export function signRelease(folder: string, file: string, passphrase: string, keys: readonly string[] = RELEASE_KEYS): string {
  const sums = readFileSync(join(folder, 'SHA256SUMS'));
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: readFileSync(file), passphrase });
  } catch (error) {
    throw new Error(`Could not open ${file} (wrong passphrase?): ${(error as Error).message}`);
  }
  const signature = `${sign(null, sums, key).toString('base64')}\n`;
  if (!keys.includes(publicText(key))) throw new Error(`The public key of ${file} is not in src/shared/release-keys.ts:\n${publicText(key)}`);
  const { version } = verifySums(sums, signature, keys);
  writeFileSync(join(folder, 'SHA256SUMS.sig'), signature);
  return version;
}

/** Reads a line from the terminal without showing it. */
function ask(question: string): Promise<string> {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) throw new Error('No terminal to ask on: name a file with the passphrase in AGENT_OFFICE_KEY_PASSPHRASE_FILE.');
  stderr.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  return new Promise((done, fail) => {
    let text = '';
    const read = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n' || char === '\u0003') {
          stdin.off('data', read).setRawMode(false).pause();
          stderr.write('\n');
          return char === '\u0003' ? fail(new Error('Cancelled.')) : done(text);
        }
        text = char === '\u007f' || char === '\b' ? text.slice(0, -1) : text + char;
      }
    };
    stdin.on('data', read).resume();
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { 'new-key': { type: 'boolean' } } });
  const standard = join(homedir(), '.config', 'agent-office-release', 'key.pem');
  const file = resolve(process.env.AGENT_OFFICE_KEY || standard);
  const from = process.env.AGENT_OFFICE_KEY_PASSPHRASE_FILE;
  const given = from ? readFileSync(from, 'utf8').replace(/\r?\n$/, '') : undefined;
  if (values['new-key']) {
    if (existsSync(file)) throw new Error(`${file} exists; it is not overwritten.`);
    const passphrase = given ?? (await ask('New passphrase: '));
    if (given === undefined && (await ask('Again: ')) !== passphrase) throw new Error('The passphrases differ.');
    const key = newKey(file, passphrase);
    // mkdir leaves the mode of a folder that was already there.
    if (file === standard) chmodSync(dirname(file), 0o700);
    console.log(`Wrote ${file}\nPublic key, for RELEASE_KEYS in src/shared/release-keys.ts:\n  '${key}',`);
    return;
  }
  const folder = fileURLToPath(new URL('../release/', import.meta.url));
  const version = signRelease(folder, file, given ?? (await ask('Passphrase: ')));
  console.log(`Signed release ${version}: ${join(folder, 'SHA256SUMS.sig')}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
