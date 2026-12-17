import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: 'prompt',
      includeAssets: [
        'icons/apple-touch-icon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'assets/sprites/mallangi.png',
        'assets/CREDITS.md',
      ],
      manifest: {
        name: '말랑이 섬',
        short_name: '말랑이 섬',
        description: '말랑이와 주민 친구들이 함께 살아가는 작은 섬 생활 게임',
        start_url: '/',
        display: 'standalone',
        orientation: 'landscape',
        background_color: '#8fd3e8',
        theme_color: '#8fd3e8',
        lang: 'ko',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,json,wav,mp3}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  build: {
    target: 'es2022',
  },
});
