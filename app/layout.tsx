import type { Metadata, Viewport } from 'next';
import { Fraunces, Instrument_Sans } from 'next/font/google';
import { OG_IMAGE, SITE_DESCRIPTION, SITE_TITLE, siteOrigin } from '@/lib/seo';
import { AppLanguageProvider } from '@/lib/i18n/LanguageProvider';
import { getRequestAppLanguage } from '@/lib/i18n/server';
import './globals.css';

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['600', '700', '800', '900'],
  style: ['normal', 'italic'],
  variable: '--font-display',
  display: 'swap',
});

const instrumentSans = Instrument_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-ui',
  display: 'swap',
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  openGraph: {
    type: 'website',
    siteName: 'Elo',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: '/',
    images: [OG_IMAGE],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#1E2A78',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initialLanguage = await getRequestAppLanguage();
  return (
    <html lang={initialLanguage} className={`${fraunces.variable} ${instrumentSans.variable}`}>
      <body>
        <AppLanguageProvider initialLanguage={initialLanguage}>{children}</AppLanguageProvider>
      </body>
    </html>
  );
}
