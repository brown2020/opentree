import type { Metadata } from 'next';
import { Geist, Geist_Mono, Newsreader } from 'next/font/google';
import { AuthProvider } from '@/components/providers/AuthProvider';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

const display = Newsreader({
  variable: '--font-display',
  subsets: ['latin', 'latin-ext'],
  style: ['normal', 'italic'],
});

export const metadata: Metadata = {
  title: 'OpenTree - Build Your Family Tree',
  description:
    'Create and explore your family history with OpenTree. Build your family tree, upload photos and documents, and preserve your heritage.',
};

/** Runs before paint so a dark page never flashes light; also follows the system while the theme is "system". */
const APPLY_THEME = `(function(){var m=matchMedia('(prefers-color-scheme: dark)');function a(){var t;try{t=localStorage.getItem('theme')}catch(e){}document.documentElement.classList.toggle('dark',t==='dark'||(t!=='light'&&m.matches))}a();m.addEventListener('change',a)})()`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPLY_THEME }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${display.variable} antialiased`}
      >
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
