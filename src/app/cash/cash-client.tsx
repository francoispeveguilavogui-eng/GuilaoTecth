"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Session = { id: string; openingAmount: string; openedAt: string; movements: Array<{ id: string; type: string; amount: string; note: string | null; createdAt: string }> };

export default function CashClient() {
  const [session, setSession] = useState<Session | null>(null);
  const [currencySymbol, setCurrencySymbol] = useState("FG");
  const [currencyDigits, setCurrencyDigits] = useState(0);
  const [opening, setOpening] = useState("0");
  const [counted, setCounted] = useState("");
  const [amount, setAmount] = useState("");
  const [movementType, setMovementType] = useState("IN");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [variance, setVariance] = useState<number | null>(null);

  async function load() {
    const [response,currencyResponse] = await Promise.all([fetch("/api/cash/session"),fetch("/api/settings/currency")]);
    if (!response.ok) throw new Error("Session caisse indisponible");
    const currency=await currencyResponse.json();setCurrencySymbol(currency.currencySymbol||"FG");setCurrencyDigits(Number(currency.currencyDigits)||0);
    setSession(await response.json());
  }
  useEffect(() => { load().catch(() => setMessage("Impossible de charger la caisse.")); }, []);

  async function openSession() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/cash/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ openingAmount: Number(opening) }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.error || "Ouverture impossible."); return; }
      setMessage("Caisse ouverte."); await load();
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  async function addMovement(event: React.FormEvent) {
    event.preventDefault(); if (!session) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/cash/movements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: movementType, amount: Number(amount), note }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.error || "Mouvement impossible."); return; }
      setAmount(""); setNote(""); setMessage("Mouvement enregistré."); await load();
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  async function closeSession() {
    if (!session) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/cash/session/${session.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ closingAmount: Number(counted) }) });
      const data = await response.json();
      if (!response.ok) { setMessage(data.error || "Clôture impossible."); return; }
      setVariance(data.difference);
      setMessage(`Caisse clôturée. Écart : ${Number(data.difference).toLocaleString("fr-FR", { minimumFractionDigits: currencyDigits, maximumFractionDigits: currencyDigits })} ${currencySymbol}`);
      setSession(null);
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  const money = (v: string | number) => Number(v).toLocaleString("fr-FR", { minimumFractionDigits: currencyDigits, maximumFractionDigits: currencyDigits }) + " " + currencySymbol;
  const movementNet = session?.movements.reduce((sum,m) => sum + (m.type === "IN" ? Number(m.amount) : m.type === "OUT" ? -Number(m.amount) : 0),0) ?? 0;
  const cashSales = session?.movements.filter(m => m.type === "SALE").reduce((sum,m) => sum + Number(m.amount),0) ?? 0;
  const expected = session ? Number((Number(session.openingAmount) + movementNet + cashSales).toFixed(currencyDigits)) : 0;

  return <div className="module-page">
    <div className="module-heading"><div><p className="eyebrow">GESTION DES ESPÈCES</p><h1>Caisses</h1><p className="subtitle">Ouverture, mouvements, ventes espèces et clôture.</p></div><Link className="button primary" href="/pos">Aller au point de vente</Link></div>
    {message && <div className="module-message" role="status">{message}</div>}
    {!session ? <section className="panel module-form cash-open-panel"><div className="panel-heading"><div><h2>Ouvrir une session</h2><p>Indiquez le fond de caisse initial.</p></div></div><div className="cash-open-form"><label>Fond de caisse ({currencySymbol})<input type="number" min="0" step={currencyDigits === 0 ? "1" : "0.01"} value={opening} onChange={e => setOpening(e.target.value)}/></label><button className="button primary" disabled={busy} onClick={openSession}>{busy ? "Ouverture…" : "Ouvrir la caisse"}</button></div></section> : <div className="cash-layout">
      <section className="panel"><div className="panel-heading"><div><h2>Session active</h2><p>Ouverte le {new Date(session.openedAt).toLocaleString("fr-FR")}</p></div><span className="status">● Ouverte</span></div><div className="cash-summary"><div><small>Fond initial</small><b>{money(session.openingAmount)}</b></div><div><small>Ventes espèces</small><b>{money(cashSales)}</b></div><div><small>Mouvements nets</small><b>{money(movementNet)}</b></div><div className="cash-expected"><small>Montant théorique</small><b>{money(expected)}</b></div></div>
        <form className="cash-movement-form" onSubmit={addMovement}><h3>Ajouter un mouvement</h3><div className="form-grid"><label>Type<select value={movementType} onChange={e => setMovementType(e.target.value)}><option value="IN">Entrée / dépôt</option><option value="OUT">Sortie / retrait</option></select></label><label>Montant<input type="number" min={currencyDigits === 0 ? "1" : "0.01"} step={currencyDigits === 0 ? "1" : "0.01"} required value={amount} onChange={e => setAmount(e.target.value)}/></label><label className="full-field">Motif<input value={note} onChange={e => setNote(e.target.value)} maxLength={240}/></label><button className="button primary form-submit" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer le mouvement"}</button></div></form>
      </section>
      <section className="panel"><div className="panel-heading"><div><h2>Clôturer la caisse</h2><p>Comptez les espèces présentes puis comparez.</p></div></div><div className="cash-close-form"><label>Montant réellement compté ({currencySymbol})<input type="number" min="0" step={currencyDigits === 0 ? "1" : "0.01"} value={counted} onChange={e => setCounted(e.target.value)}/></label><div className="cash-variance">Écart prévisionnel : <b>{counted === "" ? "—" : money(Number(counted)-expected)}</b></div><button className="button primary" disabled={busy || counted === ""} onClick={closeSession}>{busy ? "Clôture…" : "Clôturer la caisse"}</button></div><div className="cash-history"><h3>Derniers mouvements</h3>{session.movements.slice().reverse().slice(0,12).map(m => <div key={m.id}><span><b>{m.type === "SALE" ? "Vente espèces" : m.type === "IN" ? "Entrée" : "Sortie"}</b><small>{m.note || new Date(m.createdAt).toLocaleTimeString("fr-FR")}</small></span><strong>{m.type === "OUT" ? "−" : "+"}{money(m.amount)}</strong></div>)}</div></section>
    </div>}
    {variance !== null && <div className="module-message">Dernière clôture : écart de {money(variance)}.</div>}
  </div>;
}
