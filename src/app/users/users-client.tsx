"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type User = { id: string; fullName: string; email: string; role: string; isActive: boolean; createdAt?: string };
type ApiError = { error?: string };
const roleLabels: Record<string,string> = { OWNER:"Propriétaire", ADMIN:"Administrateur", PHARMACIST:"Pharmacien", CASHIER:"Caissier", STOCK_MANAGER:"Gestionnaire de stock", ACCOUNTANT:"Comptable" };

export default function UsersClient() {
  const [users,setUsers] = useState<User[]>([]);
  const [form,setForm] = useState({fullName:"",email:"",password:"",role:"CASHIER"});
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function load() {
    const response=await fetch("/api/users");
    const data: User[] | ApiError = await response.json();
    if(!response.ok) {
      const error = !Array.isArray(data) && typeof data.error === "string" ? data.error : "Chargement impossible.";
      throw new Error(error);
    }
    if(!Array.isArray(data)) throw new Error("Réponse utilisateurs invalide.");
    setUsers(data);
  }
  useEffect(()=>{load().catch(e=>setMessage(e.message));},[]);
  async function createUser(event:React.FormEvent) {
    event.preventDefault();setBusy(true);setMessage("");
    try {
      const response=await fetch("/api/users",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(form)});
      const data:ApiError=await response.json();
      if(!response.ok){setMessage(data.error||"Création impossible.");return;}
      setForm({fullName:"",email:"",password:"",role:"CASHIER"});
      setMessage("Compte créé. Communiquez les identifiants de manière sécurisée au membre du personnel.");
      await load();
    } catch {setMessage("Erreur réseau.");} finally {setBusy(false);}
  }
  async function changeStatus(user:User) {
    setBusy(true);setMessage("");
    try {
      const response=await fetch("/api/users",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({userId:user.id,isActive:!user.isActive})});
      const data:ApiError=await response.json();
      if(!response.ok){setMessage(data.error||"Modification impossible.");return;}
      setMessage(user.isActive?"Compte désactivé. Les sessions ont été révoquées.":"Compte réactivé.");
      await load();
    } catch {setMessage("Erreur réseau.");} finally {setBusy(false);}
  }
  return <div className="module-page"><div className="module-heading"><div><p className="eyebrow">ADMINISTRATION · ACCÈS</p><h1>Utilisateurs</h1><p className="subtitle">Créez les comptes du personnel et contrôlez leur accès.</p></div><Link className="button secondary" href="/">Tableau de bord</Link></div>
    {message&&<div className="module-message" role="status">{message}</div>}
    <div className="module-grid"><section className="panel module-form"><div className="panel-heading"><div><h2>Nouveau compte</h2><p>Les inscriptions publiques sont désactivées.</p></div></div><form className="form-grid" onSubmit={createUser}>
      <label className="full-field">Nom complet<input required maxLength={120} value={form.fullName} onChange={e=>setForm(v=>({...v,fullName:e.target.value}))}/></label>
      <label className="full-field">E-mail professionnel<input type="email" required value={form.email} onChange={e=>setForm(v=>({...v,email:e.target.value}))}/></label>
      <label className="full-field">Mot de passe initial<input type="password" required minLength={12} maxLength={128} value={form.password} onChange={e=>setForm(v=>({...v,password:e.target.value}))}/><small className="field-help">12 caractères minimum. Transmettez-le au personnel par un canal privé.</small></label>
      <label className="full-field">Rôle<select value={form.role} onChange={e=>setForm(v=>({...v,role:e.target.value}))}>{Object.entries(roleLabels).filter(([role])=>role!=="OWNER").map(([role,label])=><option key={role} value={role}>{label}</option>)}</select></label>
      <button className="button primary form-submit" disabled={busy}>{busy?"Création…":"Créer le compte"}</button>
    </form></section>
    <section className="panel module-table"><div className="panel-heading"><div><h2>Personnel</h2><p>{users.length} compte(s)</p></div></div><div className="table-wrap"><table><thead><tr><th>NOM</th><th>RÔLE</th><th>ÉTAT</th><th>ACTION</th></tr></thead><tbody>{users.map(user=><tr key={user.id}><td><b>{user.fullName}</b><small className="table-sub">{user.email}</small></td><td>{roleLabels[user.role]||user.role}</td><td><span className={user.isActive?"status":"status status-disabled"}>● {user.isActive?"Actif":"Désactivé"}</span></td><td><button className="button secondary user-toggle" disabled={busy} onClick={()=>changeStatus(user)}>{user.isActive?"Désactiver":"Réactiver"}</button></td></tr>)}</tbody></table></div></section></div>
  </div>;
}
