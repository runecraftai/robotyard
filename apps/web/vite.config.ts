import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/**
 * Development serves the same origin as the packaged entry: the gateway listens
 * on 3000 (the daemon's private hop on 4310), and `/api` is proxied to that
 * gateway — never straight to the daemon, so the Host/Origin checks, the route
 * list and the cookie relay are exercised in development too.
 */
const gateway = process.env.ROBOTYARD_GATEWAY_URL ?? 'http://127.0.0.1:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: gateway, changeOrigin: false },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
