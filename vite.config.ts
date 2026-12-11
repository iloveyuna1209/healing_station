import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  base: '/healing_station/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['assets/*.png'],
      manifest: {
        name: '療癒補給站',
        short_name: '療癒補給站',
        description: '隨時點開、放下緊繃的療癒小遊戲補給站',
        theme_color: '#F4F1F8',
        background_color: '#F4F1F8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/healing_station/',
        scope: '/healing_station/',
        icons: [
          {
            src: 'assets/coming-soon-ui.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
    }),
  ],
});
