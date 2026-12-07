'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const sections = [
  { title: 'ESPACE DE TRAVAIL', items: [{ label: 'Vue d’ensemble', href: '/' }, { label: 'Point de vente', href: '/pos' }, { label: 'Ventes', href: '/reports' }] },
  { title: 'GESTION', items: [{ label: 'Produits & stock', href: '/products' }, { label: 'Lots & péremptions', href: '/products?tab=batches' }, { label: 'Clients', href: '/products' }, { label: 'Fournisseurs', href: '/purchases' }] },
  { title: 'FINANCES', items: [{ label: 'Caisses', href: '/cash' }, { label: 'Achats', href: '/purchases' }, { label: 'Rapports', href: '/reports' }] },
  { title: 'ADMINISTRATION', items: [{ label: 'Utilisateurs', href: '/users' }, { label: 'Journal d’activité', href: '/audit' }, { label: 'Paramètres', href: '/?settings=1' }] },
];

export default function AppNavigation({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return <div className="app-shell">
    <aside className="sidebar" aria-label="Navigation principale">
      <Link className="brand" href="/" aria-label="GuilaoTecth, accueil"><div className="brand-mark">G<span>+</span></div><div><strong>GuilaoTecth</strong><small>PHARMACY MANAGEMENT</small></div></Link>
      <div className="store-switch"><span className="store-avatar">GT</span><span><b>Ma pharmacie</b><small>Établissement principal</small></span></div>
      <nav>{sections.map(section => <div className="nav-section" key={section.title}><div className="nav-label">{section.title}</div>{section.items.map(item => {
        const active = item.href === '/' ? pathname === '/' : pathname === item.href.split('?')[0];
        return <Link key={item.label} href={item.href} className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined}><span className="nav-icon" aria-hidden="true">{item.label === 'Vue d’ensemble' ? '⌂' : item.label === 'Point de vente' ? '▣' : item.label === 'Ventes' ? '↗' : item.label.includes('Produits') ? '▤' : item.label.includes('Lots') ? '◷' : item.label === 'Clients' ? '♙' : item.label === 'Fournisseurs' ? '♧' : item.label === 'Caisses' ? '▣' : item.label === 'Achats' ? '⇩' : item.label === 'Rapports' ? '▥' : item.label === 'Utilisateurs' ? '♧' : item.label.includes('Journal') ? '▧' : '⚙'}</span><span>{item.label}</span></Link>;
      })}</div>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><span className="help-icon">?</span><b>Besoin d’aide ?</b><button type="button">Centre d’assistance →</button></div><div className="profile"><div className="profile-avatar">GT</div><div><b>Mon compte</b><small>Session active</small></div></div></div>
    </aside>
    <main className="main-area"><header className="topbar"><div className="breadcrumbs"><Link href="/">GuilaoTecth</Link><b>/</b><strong>{sections.flatMap(s=>s.items).find(i=>i.href.split('?')[0]===pathname)?.label || 'Gestion'}</strong></div><div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString('fr-FR')}</span></div></header>{children}</main>
  </div>;
}
