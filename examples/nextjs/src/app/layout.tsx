import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Stablecoin Payments',
  description: 'Buy digital art with JPYC or USDC.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
