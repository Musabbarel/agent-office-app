import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'web',
  // `assets/` at the repo root holds user-supplied logos and models and is served
  // by the Node server, so bundled files must not live under /assets.
  build: { outDir: '../dist/web', emptyOutDir: true, assetsDir: 'static' },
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
});
