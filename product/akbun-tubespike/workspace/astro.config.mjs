import { defineConfig } from 'astro/config';

// Static output. The only dynamic part, /api/board, is served by worker/index.js.
// Nothing is inlined, so the Content-Security-Policy in public/_headers can forbid inline code.
export default defineConfig({
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
});
