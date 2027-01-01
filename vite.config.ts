import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'stockfish/*'],
      manifest: {
        name: 'MyChessCoach — Açılış Antrenörü',
        short_name: 'MyChessCoach',
        description: 'Liquid Glass yerel satranç açılış antrenörü, FSRS tekrar motoru ve Lichess/Chess.com repertuvar analizcisi.',
        theme_color: '#07090f',
        background_color: '#06080e',
        display: 'standalone',
        lang: 'tr',
        start_url: '/',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/explorer\.lichess\.ovh\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'lichess-explorer-cache',
              expiration: {
                maxEntries: 250,
                maxAgeSeconds: 60 * 60 * 24 * 7,
              },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: 'es2022',
  },
});
