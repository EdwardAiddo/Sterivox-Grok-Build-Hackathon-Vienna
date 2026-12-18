import type { Metadata, Viewport } from 'next';
import './operator.css';

export const metadata: Metadata = {
  title: 'Sterivox',
  description: 'Operator console for particle counts on Fill Suite 2.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#e7edf3',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
