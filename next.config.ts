import type { NextConfig } from 'next';

// Firebase Auth's redirect helper (`/__/auth/handler`) must be same-origin with the app:
// browsers partition third-party storage, so a cross-origin helper iframe cannot read the
// redirect result written by the authDomain handler. Proxy `/__/auth/*` (and the Firebase
// config helper path) through our origin so the client can use the app host as authDomain.
// This mirrors Firebase's documented "proxy auth requests" best practice for redirect sign-in.
const firebaseProjectId = (
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
  process.env.FIREBASE_PROJECT_ID ||
  ''
).trim();
const configuredAuthDomain = (process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || '').trim();
const firebaseAuthHelperHost = firebaseProjectId
  ? `${firebaseProjectId}.firebaseapp.com`
  : /(^|\.)(firebaseapp\.com|web\.app)$/i.test(configuredAuthDomain)
    ? configuredAuthDomain
    : '';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async rewrites() {
    if (!firebaseAuthHelperHost) return [];
    return [
      {
        source: '/__/auth/:path*',
        destination: `https://${firebaseAuthHelperHost}/__/auth/:path*`,
      },
      {
        source: '/__/firebase/:path*',
        destination: `https://${firebaseAuthHelperHost}/__/firebase/:path*`,
      },
    ];
  },
};

export default nextConfig;
