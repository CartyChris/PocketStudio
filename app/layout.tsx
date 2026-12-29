import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';
import '../components/SoundLab.css';
import '../components/PixelStudio.css';
import '../components/EngineLab.css';
import '../components/Safekeeping.css';

export const metadata: Metadata = {
  title: 'PocketStudio — build apps and games from your phone',
  description: 'Write, run and AI-upgrade web apps, games, Python, game builds and homebrew ROMs in your browser. Monaco editor, live preview, cloud terminal.',
  applicationName: 'PocketStudio',
  appleWebApp: { capable: true, title: 'PocketStudio', statusBarStyle: 'black-translucent' },
  icons: { icon: '/icons/icon.svg', apple: '/icons/apple-touch-icon.png' }
};
export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, viewportFit: 'cover', interactiveWidget: 'resizes-content',
  themeColor: '#12151d'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-scheme="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
