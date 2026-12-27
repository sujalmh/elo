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
   Query: redirect (allow-listed app/web URI) + state (opaque nonce). The client component signs
   in with the existing Firebase helper, exchanges the cookie session for mobile tokens and
   redirects back to the app with the tokens + state. */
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
  const valid = isAllowedMobileRedirect(redirect) && isValidMobileAuthState(state);
  const googleReady = isGoogleConfigured();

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
          <MobileAuthHandoff redirectUri={redirect} state={state} googleReady={googleReady} />
        ) : (
          <>
            <p className={styles.kicker}>Google sign-in</p>
            <h1 className={styles.title}>This sign-in link is incomplete.</h1>
            <p className={styles.copy} role="alert" data-testid="mobile-auth-invalid">
              Open the Elo app and tap “Continue with Google” again to get a fresh link. You can
              close this tab.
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
