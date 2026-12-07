'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

const sections = [
  { title: 'ESPACE DE TRAVAIL', items: [
    { label: 'Tableau de bord', href: '/', icon: '⌂' },
    { label: 'Point de vente', href: '/pos', icon: '▣' },
  ]},
  { title: 'GESTION', items: [
    { label: 'Produits et stock', href: '/products', icon: '▤' },
    { label: 'Achats et fournisseurs', href: '/purchases', icon: '⇩' },
  ]},
  { title: 'FINANCES', items: [
    { label: 'Caisse', href: '/cash', icon: '▣' },
    { label: 'Rapports', href: '/reports', icon: '▥' },
  ]},
  { title: 'ADMINISTRATION', items: [
    { label: 'Utilisateurs', href: '/users', icon: '♙' },
    { label: 'Journal d’activité', href: '/audit', icon: '▧' },
  ]},
];

export default function AppNavigation({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Navigation principale">
        <Link className="brand" href="/" aria-label="GuilaoTecth, tableau de bord">
          <div className="brand-mark">G<span>+</span></div>
          <div><strong>GuilaoTecth</strong><small>PHARMACY MANAGEMENT</small></div>
        </Link>
        <div className="store-switch">
          <span className="store-avatar">GT</span>
          <span><b>Ma pharmacie</b><small>Établissement principal</small></span>
        </div>
        <nav aria-label="Modules">
          {sections.map(section => (
            <div className="nav-section" key={section.title}>
              <div className="nav-label">{section.title}</div>
              {section.items.map(item => {
                const active = item.href === '/' ? pathname === '/' : pathname === item.href || pathname.startsWith(item.href + '/');
                return (
                  <Link key={item.href} href={item.href} title={item.label}
                    className={`nav-item ${active ? 'active' : ''}`}
                    aria-current={active ? 'page' : undefined}>
                    <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card"><span className="help-icon">?</span><b>Besoin d’aide ?</b><button type="button">Centre d’assistance →</button></div>
          <div className="profile"><div className="profile-avatar">GT</div><div><b>Compte connecté</b><small>Session active</small></div></div>
        </div>
      </aside>
      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><Link href="/">GuilaoTecth</Link><b>/</b><strong>{sections.flatMap(section => section.items).find(item => item.href === pathname)?.label || sections.flatMap(section => section.items).find(item => item.href === '/' + pathname.split('/')[1])?.label || 'Gestion'}</strong></div>
          <div className="top-actions"><span className="date-chip">{new Date().toLocaleDateString('fr-FR')}</span></div>
        </header>
        {children}
      </main>
    </div>
  );
}
