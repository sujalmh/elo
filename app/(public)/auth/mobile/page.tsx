import type { Metadata } from 'next';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { isGoogleConfigured } from '@/components/auth/googleAuth';
import { MobileAuthHandoff } from '@/components/auth/MobileAuthHandoff';
import { isAllowedMobileRedirect, isValidMobileAuthState } from '@/lib/domain/mobileAuthHandoff';
import { Wordmark } from '@/components/brand/Wordmark';
import { Owl } from '@/components/brand/Owl';
import styles from '@/components/auth/MobileAuthHandoff.module.css';

/* Public, cookie-free handoff page for the native app's "Continue with Google" flow.
   Query: redirect (allow-listed app/web URI) + state (opaque nonce) + optional auto=1. The
   client component signs in with redirect-only Firebase auth, exchanges the cookie session for
   mobile tokens and returns to the app with the tokens + state. When the query is missing
   (Firebase redirects can strip it), the client restores the saved handoff from sessionStorage. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Continue with Google — Elo',
  description: 'Finish signing in to the Elo mobile app with Google.',
  robots: { index: false, follow: false },
};

export interface MobileAuthPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : Array.isArray(value) ? (value[0] ?? '') : '';
}

export default async function MobileAuthPage({ searchParams }: MobileAuthPageProps) {
  const params = await searchParams;
  const redirect = first(params.redirect).trim();
  const state = first(params.state).trim();
  const autoRaw = first(params.auto).trim().toLowerCase();
  const auto = autoRaw === '1' || autoRaw === 'true';
  const googleReady = isGoogleConfigured();
  const hasQueryPair = redirect.length > 0 && state.length > 0;
  const valid = hasQueryPair && isAllowedMobileRedirect(redirect) && isValidMobileAuthState(state);
  const restoring = !hasQueryPair;

  return (
    <main className={styles.page}>
      <div className={styles.card} data-testid="mobile-auth-card">
        <div className={styles.brandRow}>
          <Wordmark tone="ink" />
        </div>
        <div className={styles.owlWrap}>
          <Owl variant="stamp" title="" className={styles.owl} />
        </div>
        {valid ? (
          <MobileAuthHandoff
            redirectUri={redirect}
            state={state}
            auto={auto}
            googleReady={googleReady}
          />
        ) : restoring ? (
          <MobileAuthHandoff redirectUri="" state="" auto={auto} googleReady={googleReady} />
        ) : (
          <>
            <p className={styles.kicker}>Google sign-in</p>
            <h1 className={styles.title}>This sign-in link is incomplete.</h1>
            <p className={styles.copy} role="alert" data-testid="mobile-auth-invalid">
              Open the Elo app and tap &ldquo;Continue with Google&rdquo; again to get a fresh link.
              You can close this tab.
            </p>
            <Link href={PAGES.landing} className={styles.link}>
              Back to Elo
            </Link>
          </>
        )}
      </div>
      <p className={styles.foot}>You&apos;ll be sent straight back to the Elo app after signing in.</p>
    </main>
  );
}
