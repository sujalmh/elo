import { describe, expect, it } from 'vitest';
import { resolveGoogleAuthDomain } from '@/components/auth/googleAuth';
import { googleErrorMessage } from '@/components/auth/googleMessages';

const FIREBASE_DOMAIN = 'elo-auth.firebaseapp.com';

describe('resolveGoogleAuthDomain', () => {
  it('uses the app host on the canonical HTTPS deployment so the auth helper is same-origin', () => {
    expect(
      resolveGoogleAuthDomain(
        FIREBASE_DOMAIN,
        { host: 'elo-lyart-ten.vercel.app', protocol: 'https:' },
        'https://elo-lyart-ten.vercel.app',
      ),
    ).toBe('elo-lyart-ten.vercel.app');
  });

  it('keeps the Firebase-hosted helper when NEXT_PUBLIC_APP_URL is unset on an HTTPS host', () => {
    expect(
      resolveGoogleAuthDomain(
        FIREBASE_DOMAIN,
        { host: 'elo.example.com', protocol: 'https:' },
        undefined,
      ),
    ).toBe('elo.example.com');
  });

  it('keeps the Firebase-hosted helper on preview hosts so popup sign-in keeps working', () => {
    expect(
      resolveGoogleAuthDomain(
        FIREBASE_DOMAIN,
        { host: 'elo-pr-12-preview.vercel.app', protocol: 'https:' },
        'https://elo-lyart-ten.vercel.app',
      ),
    ).toBe(FIREBASE_DOMAIN);
  });

  it('keeps the Firebase-hosted helper on localhost / loopback and non-HTTPS origins', () => {
    for (const location of [
      { host: 'localhost:3000', protocol: 'http:' },
      { host: 'localhost:3000', protocol: 'https:' },
      { host: '127.0.0.1:3000', protocol: 'http:' },
      { host: '[::1]:3000', protocol: 'https:' },
    ]) {
      expect(resolveGoogleAuthDomain(FIREBASE_DOMAIN, location, 'http://localhost:3000')).toBe(
        FIREBASE_DOMAIN,
      );
    }
    expect(
      resolveGoogleAuthDomain(
        FIREBASE_DOMAIN,
        { host: 'elo.example.com', protocol: 'http:' },
        'http://elo.example.com',
      ),
    ).toBe(FIREBASE_DOMAIN);
  });

  it('respects an explicit custom authDomain as configured', () => {
    expect(
      resolveGoogleAuthDomain(
        'auth.elo.example.com',
        { host: 'elo.example.com', protocol: 'https:' },
        'https://elo.example.com',
      ),
    ).toBe('auth.elo.example.com');
  });

  it('ignores a loopback app URL when running on a public host', () => {
    expect(
      resolveGoogleAuthDomain(
        FIREBASE_DOMAIN,
        { host: 'elo.example.com', protocol: 'https:' },
        'http://localhost:3000',
      ),
    ).toBe('elo.example.com');
  });
});

describe('googleErrorMessage redirect fallback copy', () => {
  it('explains a missing redirect result instead of failing silently', () => {
    expect(googleErrorMessage({ code: 'auth/redirect-result-missing' })).toMatch(
      /didn't finish in this browser/i,
    );
  });

  it('maps a cancelled redirect to the cancelled copy', () => {
    expect(googleErrorMessage({ code: 'auth/redirect-cancelled-by-user' })).toMatch(/cancelled/i);
  });
});
