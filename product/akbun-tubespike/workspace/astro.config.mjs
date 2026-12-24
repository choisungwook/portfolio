import { defineConfig } from 'astro/config';

// Static output. The only dynamic part, /api/board, is served by worker/index.js.
// Nothing is inlined, so the Content-Security-Policy in public/_headers can forbid inline code.
export default defineConfig({
  site: 'https://tubespike.akbun.com', // chat apps need whole addresses in a preview
  build: { inlineStylesheets: 'never' },
  vite: { build: { assetsInlineLimit: 0 } },
});
