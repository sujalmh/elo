import type { MetadataRoute } from 'next';

/**
 * PWA manifest. Installed-app launches open the signed-in tracker directly;
 * signed-out launches hit /app/today's guard and land on the marketing page.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Elo — Your daily proof, rated',
    short_name: 'Elo',
    description:
      'Track the skills you are learning, log what you practised, give one short daily proof, and climb a fair Season League with your Crew.',
    start_url: '/app/today',
    scope: '/',
    display: 'standalone',
    background_color: '#1E2A78',
    theme_color: '#1E2A78',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
