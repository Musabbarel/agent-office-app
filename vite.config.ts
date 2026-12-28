import { cpSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  const demo = mode === 'demo';
  return {
    root: 'web',
    // `assets/` at the repo root holds user-supplied logos and models and is served
    // by the Node server, so bundled files must not live under /assets.
    build: { outDir: demo ? '../dist/demo' : '../dist/web', emptyOutDir: true, assetsDir: 'static' },
    base: demo ? './' : '/',
    define: { 'import.meta.env.DEMO': JSON.stringify(demo) },
    resolve: { alias: demo ? [{ find: './connection.ts', replacement: resolve(import.meta.dirname, 'web/demo/connection.ts') }] : [] },
    plugins: demo ? [{
      name: 'browser-demo',
      transformIndexHtml: (html) => html
        .replace('<body>', '<body class="browser-demo">')
        .replace('<div id="scene"></div>', '<div id="scene"></div><p id="demo-loading" class="surface" role="status">Loading the 3D office…</p>')
        .replace('</body>', '<footer id="demo-note">This is a demo with made-up agents. <a href="https://github.com/Musabbarel/agent-office-app#install">Install</a></footer></body>'),
      writeBundle({ dir }) {
        for (const folder of ['logos', 'models', 'textures']) {
          cpSync(resolve(import.meta.dirname, 'assets', folder), resolve(dir!, 'assets', folder), { recursive: true });
        }
        writeFileSync(resolve(dir!, '.nojekyll'), '');
      },
    }] : [],
    server: {
      proxy: {
        '/ws': {
          target: 'ws://localhost:4747',
          ws: true,
          changeOrigin: true,
          // The server accepts its own origin only. Just the dev page's own is rewritten to it.
          configure: (proxy) =>
            proxy.on('proxyReqWs', (request, incoming) => {
              if (incoming.headers.origin === `http://${incoming.headers.host}`) request.setHeader('origin', 'http://localhost:4747');
            }),
        },
        '/assets': 'http://localhost:4747',
      },
    },
    test: { root: '.', include: ['test/**/*.test.ts'] },
  };
});
