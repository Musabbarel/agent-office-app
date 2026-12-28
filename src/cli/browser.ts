import { spawn } from 'node:child_process';

export function openBrowser(url: string): void {
  const [command, ...args] =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['rundll32', 'url.dll,FileProtocolHandler', url]
        : ['xdg-open', url];
  spawn(command!, args, { detached: true, stdio: 'ignore' })
    .on('error', () => console.log(`Could not open a browser. Visit ${url}`))
    .unref();
}
