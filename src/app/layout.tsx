import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'GuilaoTecth | Gestion de pharmacie',
  description: 'Gestion de pharmacie, point de vente et stock — GuilaoTecth',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fr"><body>{children}</body></html>;
}
