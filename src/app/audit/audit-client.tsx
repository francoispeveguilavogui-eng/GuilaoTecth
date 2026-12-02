"use client";

import { useEffect, useState } from "react";
type Log={id:string;action:string;entity:string;entityId:string|null;details:unknown;createdAt:string;actor:{fullName:string;email:string}|null};
const labels:Record<string,string>={CREATE:"Création",STOCK_IN:"Entrée de stock",SALE_COMPLETED:"Vente validée",UPDATE_CURRENCY:"Monnaie modifiée",USER_CREATED:"Compte créé",USER_DISABLED:"Compte désactivé",USER_ENABLED:"Compte réactivé",USER_ROLE_CHANGED:"Rôle modifié",CASH_OPEN:"Caisse ouverte",CASH_CLOSE:"Caisse clôturée",CASH_DEPOSIT:"Dépôt",CASH_WITHDRAWAL:"Retrait"};
export default function AuditClient(){
 const [logs,setLogs]=useState<Log[]>([]);const [message,setMessage]=useState("");
 useEffect(()=>{fetch("/api/audit?limit=100").then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Journal inaccessible");setLogs(d);}).catch(e=>setMessage(e.message));},[]);
 return <div className="module-page"><div className="module-heading"><div><p className="eyebrow">SÉCURITÉ & TRAÇABILITÉ</p><h1>Journal d’activité</h1><p className="subtitle">Historique des opérations sensibles enregistrées dans la base.</p></div><button className="button secondary" onClick={()=>window.print()}>Imprimer</button></div>
 {message&&<div className="module-message" role="status">{message}</div>}
 <section className="panel module-table"><div className="panel-heading"><div><h2>Dernières opérations</h2><p>{logs.length} événement(s)</p></div></div><div className="table-wrap"><table><thead><tr><th>DATE</th><th>UTILISATEUR</th><th>ACTION</th><th>OBJET</th><th>DÉTAIL</th></tr></thead><tbody>{logs.map(log=><tr key={log.id}><td>{new Date(log.createdAt).toLocaleString("fr-FR")}</td><td>{log.actor?.fullName||"Compte supprimé"}<small className="table-sub">{log.actor?.email||"—"}</small></td><td><b>{labels[log.action]||log.action}</b></td><td>{log.entity}<small className="table-sub">{log.entityId||"—"}</small></td><td className="audit-details">{log.details?JSON.stringify(log.details):"—"}</td></tr>)}</tbody></table></div></section></div>;
}
