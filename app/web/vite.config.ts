import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// `shopify app dev` injects FRONTEND_PORT, BACKEND_PORT and HOST (the tunnel URL).
// The tunnel points at this Vite server, so /api is proxied to Express. In production
// Express serves the built files itself and no proxy is involved.
const frontendPort = Number(process.env.FRONTEND_PORT ?? 5173);
const backendTarget = `http://127.0.0.1:${process.env.BACKEND_PORT ?? 3000}`;
const tunnelHost = process.env.HOST ? new URL(process.env.HOST).hostname : undefined;

// Local dev preview (`npm run dev:preview`): no admin around the page, so App Bridge is
// left out of index.html (it expects to run inside the admin). Never applies to builds.
const devPreview = process.env.VITE_DEV_PREVIEW === '1';
const withoutAppBridge: Plugin = {
  name: 'drop-planner:dev-preview',
  apply: 'serve',
  transformIndexHtml: (html) =>
    devPreview
      ? html.replace(
          /\s*<!-- App Bridge[^>]*-->\s*<script src="https:\/\/cdn\.shopify\.com\/shopifycloud\/app-bridge\.js"><\/script>/,
          '',
        )
      : html,
};

export default defineConfig({
  plugins: [react(), withoutAppBridge],
  // Lets index.html read %SHOPIFY_API_KEY% for the App Bridge meta tag.
  envPrefix: ['VITE_', 'SHOPIFY_API_KEY'],
  server: {
    host: '127.0.0.1',
    port: frontendPort,
    strictPort: true,
    allowedHosts: tunnelHost ? [tunnelHost] : [],
    // HMR runs over the HTTPS tunnel inside the admin iframe.
    hmr: tunnelHost ? { protocol: 'wss', host: tunnelHost, clientPort: 443 } : true,
    proxy: {
      '/api': { target: backendTarget, changeOrigin: false },
    },
  },
  build: { outDir: 'dist', sourcemap: 'hidden' },
});
