import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'PocketStudio', short_name: 'PocketStudio',
    description: 'Build, run and AI-upgrade apps and games from your phone.',
    start_url: '/', display: 'standalone', orientation: 'any',
    background_color: '#0b0d12', theme_color: '#12151d',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }
    ]
  };
}
