import type { ReactNode } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

const title = 'Engram';
const description = 'Explore and search source-linked memory.';
const image = '/social-preview.png';

export const metadata: Metadata = {
  metadataBase: new URL('https://engram.builtbyatharva.com'),
  title,
  description,
  openGraph: {
    title,
    description,
    type: 'website',
    images: [{ url: image, width: 1280, height: 640, alt: 'Engram brain map' }],
  },
  twitter: {
    card: 'summary_large_image',
    title,
    description,
    images: [image],
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="site-header-inner">
            <Link className="wordmark" href="/">
              Engram
            </Link>
            <nav aria-label="Main navigation">
              <Link href="/">Brain map</Link>
              <Link href="/search">Search</Link>
              <Link href="/how-it-works">How it works</Link>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
