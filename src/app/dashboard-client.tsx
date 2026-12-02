'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';

const menu = [
  { group: 'ESPACE DE TRAVAIL', items: [['Vue d’ensemble', '⌂'], ['Point de vente', '▣'], ['Ventes', '↗']] },
  { group: 'GESTION', items: [['Produits & stock', '▤'], ['Lots & péremptions', '◷'], ['Clients', '♙'], ['Fournisseurs', '♧']] },
  { group: 'FINANCES', items: [['Caisses', '▣'], ['Achats', '⇩'], ['Rapports', '▥']] },
  { group: 'ADMINISTRATION', items: [['Utilisateurs', '♧'], ['Journal d’activité', '▧'], ['Paramètres', '⚙']] },
];
const currencies = [
  { code: 'GNF', label: 'Franc guinéen', symbol: 'FG', digits: 0 },
  { code: 'XOF', label: 'Franc CFA BCEAO', symbol: 'CFA', digits: 0 },
  { code: 'XAF', label: 'Franc CFA BEAC', symbol: 'FCFA', digits: 0 },
  { code: 'EUR', label: 'Euro', symbol: '€', digits: 2 },
  { code: 'USD', label: 'Dollar américain', symbol: '$', digits: 2 },
];
export default function Home() {
  const router = useRouter();
  const [currencyCode, setCurrencyCode] = useState('GNF');
  const [active, setActive] = useState('Vue d’ensemble');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [currencyLoading, setCurrencyLoading] = useState(true);
  const [currencySaving, setCurrencySaving] = useState(false);
  const [currencyMessage, setCurrencyMessage] = useState('');
  const [summary, setSummary] = useState<any>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/dashboard')
      .then(async response => {
        if (!response.ok) throw new Error('Dashboard indisponible.');
        return response.json();
      })
      .then(data => { if (!cancelled) setSummary(data); })
      .catch(() => { if (!cancelled) setCurrencyMessage('Les indicateurs réels ne sont pas disponibles.'); })
      .finally(() => { if (!cancelled) setSummaryLoading(false); });
    fetch('/api/settings/currency')
      .then(async response => {
        if (!response.ok) throw new Error('Impossible de charger les paramètres.');
        return response.json();
      })
      .then(data => {
        if (!cancelled && currencies.some(c => c.code === data.currencyCode)) {
          setCurrencyCode(data.currencyCode);
        }
      })
      .catch(() => {
        if (!cancelled) setCurrencyMessage('Paramètres de monnaie indisponibles pour le moment.');
      })
      .finally(() => {
        if (!cancelled) setCurrencyLoading(false);
      });
    return () => { cancelled = true; };
  }, []);

  async function saveCurrency() {
    setCurrencySaving(true);
    setCurrencyMessage('');
    try {
      const response = await fetch('/api/settings/currency', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currencyCode }),
      });
      const data = await response.json();
      if (!response.ok) {
        setCurrencyMessage(data.error || 'Enregistrement impossible.');
        return;
      }
      setCurrencyCode(data.currencyCode);
      setCurrencyMessage('Monnaie enregistrée dans la base de données.');
    } catch {
      setCurrencyMessage('Erreur réseau. Réessayez.');
    } finally {
      setCurrencySaving(false);
    }
  }
  const stats = [
    { label: 'Ventes du jour', amount: Number(summary?.totalToday || 0), note: summaryLoading ? 'Chargement…' : 'Montant encaissé aujourd’hui', icon: '↗' },
    { label: 'Transactions', amount: Number(summary?.salesToday || 0), note: 'Tickets validés aujourd’hui', icon: '▤' },
    { label: 'Produits en alerte', amount: Number(summary?.lowStock || 0), note: 'Stock au seuil minimum', icon: '!' },
    { label: 'Lots à péremption', amount: Number(summary?.expiringBatches || 0), note: 'Péremption dans les 30 jours', icon: '◷' },
  ];
  const sales = summary?.latestSales ?? [];
  const currency = currencies.find(c => c.code === currencyCode) ?? currencies[0];
  const money = useMemo(() => (value: number) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: currency.digits, maximumFractionDigits: currency.digits }).format(value) + ' ' + currency.symbol, [currency]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">G<span>+</span></div><div><strong>GuilaoTecth</strong><small>PHARMACY MANAGEMENT</small></div></div>
        <div className="store-switch"><span className="store-avatar">GT</span><span><b>Ma pharmacie</b><small>Établissement principal</small></span><span className="chevron">⌄</span></div>
        <nav>{menu.map(section => <div className="nav-section" key={section.group}><div className="nav-label">{section.group}</div>{section.items.map(([label, icon]) => <button key={label} className={`nav-item ${active === label ? 'active' : ''}`} onClick={() => { setActive(label); if(label === 'Paramètres') setSettingsOpen(true); if(label === 'Point de vente') router.push('/pos'); if(label === 'Produits & stock' || label === 'Lots & péremptions') router.push('/products'); if(label === 'Caisses') router.push('/cash'); if(label === 'Utilisateurs') router.push('/users'); if(label === 'Rapports') router.push('/reports'); if(label === 'Journal d’activité') router.push('/audit'); }}><span className="nav-icon">{icon}</span>{label}{label === 'Produits & stock' && <span className="nav-count">→</span>}</button>)}</div>)}</nav>
        <div className="sidebar-bottom"><div className="help-card"><div className="help-icon">?</div><b>Besoin d’aide ?</b><p>Consultez le guide de prise en main de GuilaoTecth.</p><button onClick={() => alert('Le centre d’aide sera ajouté dans une prochaine étape.')}>Centre d’aide <span>↗</span></button></div><div className="profile"><div className="profile-avatar">AD</div><div><b>Administrateur</b><small>Administrateur général</small></div><button className="more" aria-label="Menu utilisateur">•••</button></div></div>
      </aside>
      <main className="main-area">
        <header className="topbar"><div className="breadcrumbs"><span>Accueil</span><b>/</b><strong>{active}</strong></div><div className="top-actions"><button className="icon-button" aria-label="Notifications">♧<i /></button><div className="top-divider"/><button className="date-chip">▦ <span>Mercredi 02 décembre 2026</span></button><button className="top-avatar">AD</button></div></header>
        <div className="page-content">
          <div className="welcome-row"><div><div className="eyebrow">MERCREDI 02 DÉCEMBRE 2026</div><h1>Vue d’ensemble</h1><p className="subtitle">Suivez l’activité et les indicateurs de votre pharmacie.</p></div><div className="welcome-actions"><button className="button secondary" onClick={() => setSettingsOpen(true)}>⚙ Paramètres</button><button className="button primary" onClick={() => router.push('/pos')}>＋ Nouvelle vente</button></div></div>
          <div className="stats-grid">{stats.map((s,i) => <article className="stat-card" key={s.label}><div className="stat-head"><span>{s.label}</span><span className={`stat-icon stat-${i}`}>{s.icon}</span></div><div className="stat-value">{i === 0 ? money(s.amount) : s.amount.toLocaleString('fr-FR')}</div><div className={`stat-note ${i === 0 ? 'positive' : i > 1 ? 'warning' : ''}`}>{i === 0 && <span>↗ </span>}{s.note}</div></article>)}</div>
          <div className="content-grid"><section className="panel sales-panel"><div className="panel-heading"><div><h2>Dernières ventes</h2><p>Les transactions récentes de votre pharmacie</p></div><button className="text-button" onClick={() => setActive('Ventes')}>Voir toutes les ventes <span>→</span></button></div><div className="table-wrap"><table><thead><tr><th>N° DE VENTE</th><th>HEURE</th><th>CLIENT</th><th>MONTANT</th><th>STATUT</th></tr></thead><tbody>{sales.map((s: any) => <tr key={s.id}><td className="receipt">{s.receiptNumber}</td><td>{new Date(s.createdAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}</td><td>{s.customerName}</td><td className="amount">{money(Number(s.total))} <small>{s.currencyCode}</small></td><td><span className="status">● Payée</span></td></tr>)}</tbody></table></div><div className="panel-footer"><span>{summaryLoading ? 'Chargement des transactions…' : `Affichage des ${sales.length} dernières transactions`}</span><button onClick={() => router.push('/reports')}>Consulter l’historique →</button></div></section>
          <section className="panel quick-panel"><div className="panel-heading"><div><h2>Actions rapides</h2><p>Accédez aux opérations courantes</p></div></div><div className="quick-list"><button onClick={() => router.push('/pos')}><span className="quick-icon green">▣</span><span><b>Nouvelle vente</b><small>Créer un ticket de caisse</small></span><span className="quick-arrow">→</span></button><button onClick={() => router.push('/products')}><span className="quick-icon blue">＋</span><span><b>Ajouter un produit</b><small>Enregistrer un article</small></span><span className="quick-arrow">→</span></button><button onClick={() => router.push('/cash')}><span className="quick-icon orange">▤</span><span><b>Gérer les caisses</b><small>Ouverture et clôture</small></span><span className="quick-arrow">→</span></button><button onClick={() => router.push('/reports')}><span className="quick-icon purple">▥</span><span><b>Voir les rapports</b><small>Analyser les performances</small></span><span className="quick-arrow">→</span></button></div></section></div>
          <div className="bottom-grid"><section className="panel"><div className="panel-heading"><div><h2>Évolution des ventes</h2><p>Performance sur les 7 derniers jours</p></div><select className="period-select" aria-label="Période"><option>Cette semaine</option><option>Ce mois</option></select></div><div className="chart-area"><div className="chart-y"><span>1,5 M</span><span>1,0 M</span><span>500 k</span><span>0</span></div><div className="chart"><div className="chart-lines"><i/><i/><i/><i/></div><svg viewBox="0 0 600 150" preserveAspectRatio="none" aria-label="Graphique indicatif des ventes"><defs><linearGradient id="area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#1c9b70" stopOpacity=".20"/><stop offset="100%" stopColor="#1c9b70" stopOpacity="0"/></linearGradient></defs><path d="M0 112 C40 100 48 78 86 89 S142 120 172 82 S230 55 258 68 S310 101 344 60 S400 72 430 38 S500 55 520 25 S570 40 600 12 L600 150 L0 150 Z" fill="url(#area)"/><path d="M0 112 C40 100 48 78 86 89 S142 120 172 82 S230 55 258 68 S310 101 344 60 S400 72 430 38 S500 55 520 25 S570 40 600 12" fill="none" stroke="#1c9b70" strokeWidth="3" strokeLinecap="round"/></svg><div className="chart-x"><span>Jeu.</span><span>Ven.</span><span>Sam.</span><span>Dim.</span><span>Lun.</span><span>Mar.</span><span>Mer.</span></div></div></div></section><section className="panel alert-panel"><div className="panel-heading"><div><h2>Alertes de stock</h2><p>Produits nécessitant votre attention</p></div><span className="alert-badge">{summary?.lowStock ?? '—'}</span></div><div className="alert-list">{(summary?.lowStockProducts ?? []).map((p: any) => <div key={p.id}><span className="alert-dot amber"/><span><b>Stock faible</b><small>{p.name} · {p.sku}</small></span><strong>{p.stock} unités</strong></div>)}{!(summary?.lowStockProducts?.length) && <p className="empty-state">{summaryLoading ? 'Chargement des alertes…' : 'Aucun produit au seuil de stock.'}</p>}</div><button className="alert-link" onClick={() => router.push('/products')}>Voir toutes les alertes →</button></section></div>
          <footer className="footer"><span>© 2026 GuilaoTecth</span><span>Gestion de pharmacie <i>•</i> Version initiale</span></footer>
        </div>
      </main>
      {settingsOpen && <div className="modal-backdrop" role="presentation" onClick={() => setSettingsOpen(false)}><div className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={e => e.stopPropagation()}><div className="modal-head"><div><span className="eyebrow">CONFIGURATION</span><h2 id="settings-title">Paramètres de la pharmacie</h2></div><button className="close-button" onClick={() => setSettingsOpen(false)}>×</button></div><label className="field-label" htmlFor="currency">Monnaie par défaut</label><select id="currency" className="currency-select" value={currencyCode} onChange={e => setCurrencyCode(e.target.value)}>{currencies.map(c => <option key={c.code} value={c.code}>{c.label} ({c.code})</option>)}</select><p className="field-help">{currencyLoading ? 'Chargement des paramètres…' : <>Aperçu : {money(125000)}. La monnaie choisie s’appliquera aux nouveaux tickets. Les ventes déjà enregistrées conserveront leur monnaie.</>}</p>{currencyMessage && <p className="settings-message" role="status">{currencyMessage}</p>}<div className="modal-actions"><button className="button secondary" onClick={() => setSettingsOpen(false)}>Fermer</button><button className="button primary" disabled={currencySaving || currencyLoading} onClick={saveCurrency}>{currencySaving ? 'Enregistrement…' : 'Enregistrer'}</button></div></div></div>}
    </div>
  );
}
