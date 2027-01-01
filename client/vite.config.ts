import { defineConfig } from 'vite';
export default defineConfig({
  server: {
    host: '0.0.0.0', port: 5173, allowedHosts: true,
    proxy: { '/multiplayer': { target: 'ws://127.0.0.1:2567', ws: true, changeOrigin: true } }
  },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: true, proxy: { '/multiplayer': { target: 'ws://127.0.0.1:2567', ws: true, changeOrigin: true } } }
});
