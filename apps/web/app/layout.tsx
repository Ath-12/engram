import type { ReactNode } from 'react';
import Link from 'next/link';
import './globals.css';

export const metadata = {
  title: 'Engram',
  description: 'Explore and search source-linked memory.',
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
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
