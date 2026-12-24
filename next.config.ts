import type { NextConfig } from 'next';

/* Cross-origin isolation (SharedArrayBuffer) lets threaded Godot exports and
   threaded emulator cores run in the preview. "credentialless" keeps CDN
   assets (esm.sh, EmulatorJS) loading without CORP headers. Set
   PF_ISOLATION=0 to turn it off if an embedded site misbehaves. */
const isolate = process.env.PF_ISOLATION !== '0';

const security = [
  // The microphone is for "Speak your idea"; the preview frame has another origin and does not get it.
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
  // The studio is not meant to be embedded by other sites (clickjacking). Not a CSP frame-ancestors rule:
  // CSP is inherited by the srcdoc preview frame and would constrain user projects.
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' }
];
const isolation = isolate ? [
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' }
] : [];

// Names this deployment for the offline cache (public/sw.js). Kept in the environment so every build worker agrees.
process.env.PF_BUILD ||= (process.env.VERCEL_GIT_COMMIT_SHA || Date.now().toString(36)).slice(0, 12);

const config: NextConfig = {
  env: { NEXT_PUBLIC_BUILD: process.env.PF_BUILD },
  reactStrictMode: true,
  poweredByHeader: false,
  serverExternalPackages: ['@vercel/sandbox'],
  async headers() {
    return [
      { source: '/:path*', headers: [...security, ...isolation] },
      {
        // The preview frame has an opaque origin, so vendor files need CORS.
        source: '/vendor/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }
        ]
      }
    ];
  }
};

export default config;
