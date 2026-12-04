"use client";

import { useEffect, useState } from "react";

type ApiError = { error?: string };
type Report = { totalsByCurrency:Array<{currencyCode:string;total:string;count:number}>; count:number; truncated:boolean; sales:Array<{id:string;receiptNumber:string;createdAt:string;cashierId:string;cashierName:string;customerName:string;total:string;currencyCode:string;paymentMethod:string;itemCount:number}>; byCashier:Array<{cashierId:string;cashierName:string;currencyCode:string;total:string;count:number}>; byPaymentMethod:Array<{paymentMethod:string;currencyCode:string;total:string;count:number}>; cashiers:Array<{id:string;fullName:string}> };
const methods:Record<string,string>={CASH:"Espèces",CARD:"Carte",MOBILE_MONEY:"Mobile money",BANK_TRANSFER:"Virement",INSURANCE:"Assurance",CREDIT:"Crédit",OTHER:"Autre"};
function localDate(date:Date){const offset=date.getTimezoneOffset();return new Date(date.getTime()-offset*60000).toISOString().slice(0,10);}
export default function ReportsClient(){
  const today=localDate(new Date());const week=new Date();week.setDate(week.getDate()-6);
  const [from,setFrom]=useState(localDate(week));const [to,setTo]=useState(today);const [cashierId,setCashierId]=useState("");const [paymentMethod,setPaymentMethod]=useState("");
  const [report,setReport]=useState<Report|null>(null);const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
  async function load(){
    setBusy(true);setMessage("");
    try{
      const params=new URLSearchParams({from:new Date(from+"T00:00:00").toISOString(),to:new Date(to+"T23:59:59.999").toISOString()});
      if(cashierId)params.set("cashierId",cashierId);if(paymentMethod)params.set("paymentMethod",paymentMethod);
      const response=await fetch("/api/reports/sales?"+params.toString());const data:Report&ApiError=await response.json();
      if(!response.ok){setMessage(data.error||"Rapport indisponible.");return;}setReport(data);
    }catch{setMessage("Erreur réseau.");}finally{setBusy(false);}
  }
  useEffect(()=>{load();},[]);
  const money=(v:string,code:string)=>Number(v).toLocaleString("fr-FR",{maximumFractionDigits:["GNF","XOF","XAF"].includes(code)?0:2})+" "+code;
  return <div className="module-page"><div className="module-heading"><div><p className="eyebrow">ANALYSE & PILOTAGE</p><h1>Rapports de ventes</h1><p className="subtitle">Filtre par période, caissier et mode de paiement.</p></div><button className="button secondary" onClick={()=>window.print()}>Imprimer / PDF</button></div>
    {message&&<div className="module-message" role="status">{message}</div>}
    <section className="panel report-filter"><div className="report-filter-grid"><label>Du<input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>Au<input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></label><label>Caissier<select value={cashierId} onChange={e=>setCashierId(e.target.value)}><option value="">Tous les utilisateurs</option>{report?.cashiers.map(u=><option key={u.id} value={u.id}>{u.fullName}</option>)}</select></label><label>Mode de paiement<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)}><option value="">Tous</option>{Object.entries(methods).map(([code,label])=><option key={code} value={code}>{label}</option>)}</select></label><button className="button primary" disabled={busy} onClick={load}>{busy?"Calcul…":"Générer le rapport"}</button></div></section>
    {report&&<><div className="report-summary"><article className="stat-card"><div className="stat-head"><span>Chiffre d’affaires</span><span className="stat-icon stat-0">↗</span></div><div className="stat-value report-currency-total">{report.totalsByCurrency.length?report.totalsByCurrency.map(row=><span key={row.currencyCode}>{money(row.total,row.currencyCode)}</span>):"0"}</div><div className="stat-note">Ventes validées sur la période</div></article><article className="stat-card"><div className="stat-head"><span>Transactions</span><span className="stat-icon stat-1">▤</span></div><div className="stat-value">{report.count.toLocaleString("fr-FR")}</div><div className="stat-note">Tickets encaissés</div></article></div>
      <div className="report-breakdowns"><section className="panel"><div className="panel-heading"><div><h2>Par caissier</h2><p>Montants et nombre de ventes</p></div></div><div className="table-wrap"><table><thead><tr><th>CAISSIER</th><th>VENTES</th><th>TOTAL</th></tr></thead><tbody>{report.byCashier.map(row=><tr key={row.cashierId+"-"+row.currencyCode}><td>{row.cashierName}</td><td>{row.count}</td><td>{money(row.total,row.currencyCode)}</td></tr>)}</tbody></table></div></section><section className="panel"><div className="panel-heading"><div><h2>Par paiement</h2><p>Répartition des encaissements</p></div></div><div className="table-wrap"><table><thead><tr><th>MODE</th><th>VENTES</th><th>TOTAL</th></tr></thead><tbody>{report.byPaymentMethod.map(row=><tr key={row.paymentMethod+"-"+row.currencyCode}><td>{methods[row.paymentMethod]||row.paymentMethod}</td><td>{row.count}</td><td>{money(row.total,row.currencyCode)}</td></tr>)}</tbody></table></div></section></div>
      <section className="panel module-table"><div className="panel-heading"><div><h2>Détail des transactions</h2><p>{report.sales.length} ligne(s) affichée(s){report.truncated?" — résultats limités à 500":""}</p></div></div><div className="table-wrap"><table><thead><tr><th>REÇU</th><th>DATE</th><th>CAISSIER</th><th>CLIENT</th><th>PAIEMENT</th><th>MONTANT</th></tr></thead><tbody>{report.sales.map(s=><tr key={s.id}><td className="receipt">{s.receiptNumber}</td><td>{new Date(s.createdAt).toLocaleString("fr-FR")}</td><td>{s.cashierName}</td><td>{s.customerName}</td><td>{methods[s.paymentMethod]||s.paymentMethod}</td><td><b>{money(s.total,s.currencyCode)}</b></td></tr>)}</tbody></table></div></section>
    </>}
  </div>;
}
