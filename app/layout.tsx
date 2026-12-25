import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Elo — Your daily proof, rated.',
  description:
    'Elo is a skill and habit tracker for small friend groups. Pick a skill, practise daily, record a short voice proof, and climb a fair Season League with your Crew.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1E2A78',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
