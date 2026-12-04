"use client";

import { useEffect,useRef,useState } from "react";

type Product={id:string;name:string;sku:string;purchasePrice:string};
type Supplier={id:string;name:string};
type Purchase={id:string;receiptNumber:string;createdAt:string;subtotal:string;currencyCode:string;supplier:{name:string};items:Array<{product:{name:string;sku:string};quantity:string;unitCost:string}>};
type Line={productId:string;quantity:string;unitCost:string;batchNumber:string;expiryDate:string};
type ApiError={error?:string};
type ProductListResponse={items?:Product[]};
type CurrencySettings={currencySymbol?:string;currencyDigits?:number};
const emptyLine:Line={productId:"",quantity:"1",unitCost:"",batchNumber:"",expiryDate:""};
export default function PurchasesClient(){
 const [products,setProducts]=useState<Product[]>([]);const [suppliers,setSuppliers]=useState<Supplier[]>([]);const [purchases,setPurchases]=useState<Purchase[]>([]);
 const [supplierId,setSupplierId]=useState("");const [lines,setLines]=useState<Line[]>([{...emptyLine}]);
 const [supplierName,setSupplierName]=useState("");const [supplierPhone,setSupplierPhone]=useState("");const [addingSupplier,setAddingSupplier]=useState(false);
 const [symbol,setSymbol]=useState("FG");const [currencyDigits,setCurrencyDigits]=useState(0);const [productSearch,setProductSearch]=useState("");const [busy,setBusy]=useState(false);const [message,setMessage]=useState("");
 const pendingPurchase=useRef<{idempotencyKey:string;payload:{supplierId:string;items:Array<Record<string,unknown>>}}|null>(null);
 const [retryPending,setRetryPending]=useState(false);
 async function load(){
  const [p,s,orders,c]=await Promise.all([
   fetch("/api/products?limit=100").then(r=>r.json() as Promise<ProductListResponse>),
   fetch("/api/suppliers").then(r=>r.json() as Promise<Supplier[]>),
   fetch("/api/purchases").then(r=>r.json() as Promise<Purchase[]>),
   fetch("/api/settings/currency").then(r=>r.json() as Promise<CurrencySettings>),
  ]);
  setProducts(p.items||[]);setSuppliers(Array.isArray(s)?s:[]);setPurchases(Array.isArray(orders)?orders:[]);setSymbol(c.currencySymbol||"FG");setCurrencyDigits(Number(c.currencyDigits)||0);
  if(!supplierId&&s?.[0])setSupplierId(s[0].id);
 }
 useEffect(()=>{load().catch(()=>setMessage("Impossible de charger les achats."));},[]);
 useEffect(()=>{
  const controller=new AbortController();const timer=setTimeout(async()=>{
   try{const response=await fetch(`/api/products?limit=100&q=${encodeURIComponent(productSearch)}`,{signal:controller.signal});const data:ProductListResponse=await response.json();if(response.ok)setProducts(data.items||[]);}
   catch(error){if(!(error instanceof DOMException&&error.name==="AbortError"))setMessage("Recherche produit indisponible.");}
  },180);
  return()=>{clearTimeout(timer);controller.abort();};
 },[productSearch]);
 const factor=10**currencyDigits;
 const money=(v:string|number)=>Number(v).toLocaleString("fr-FR",{minimumFractionDigits:currencyDigits,maximumFractionDigits:currencyDigits})+" "+symbol;
 const total=lines.reduce((sum,line)=>sum+Math.round(Number(line.unitCost||0)*factor*Number(line.quantity||0)),0);
 function changeLine(index:number,key:keyof Line,value:string){
  setLines(current=>current.map((line,i)=>i===index?{...line,[key]:value}:line));
  if(key==="productId"){
   const product=products.find(p=>p.id===value);
   if(product)setLines(current=>current.map((line,i)=>i===index?{...line,productId:value,unitCost:product.purchasePrice}:line));
  }
 }
 async function createSupplier(){
  if(!supplierName.trim())return;setBusy(true);
  try{
   const response=await fetch("/api/suppliers",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:supplierName,phone:supplierPhone})});const data:Supplier&ApiError=await response.json();
   if(!response.ok){setMessage(data.error||"Fournisseur impossible.");return;}
   setSuppliers(list=>[...list,data].sort((a,b)=>a.name.localeCompare(b.name)));setSupplierId(data.id);setSupplierName("");setSupplierPhone("");setAddingSupplier(false);setMessage("Fournisseur ajouté.");
  }catch{setMessage("Erreur réseau.");}finally{setBusy(false);}
 }
 async function submit(event:React.FormEvent){
  event.preventDefault();
  if(busy)return;
  if(!pendingPurchase.current){
   pendingPurchase.current={
    idempotencyKey:crypto.randomUUID(),
    payload:{supplierId,items:lines.map(line=>({...line,quantity:Number(line.quantity),unitCost:Number(line.unitCost),expiryDate:line.expiryDate||null}))},
   };
  }
  setBusy(true);setMessage("");
  try{
   const pending=pendingPurchase.current;
   if(!pending)throw new Error("Référence de réception absente.");
   const response=await fetch("/api/purchases",{
    method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...pending.payload,idempotencyKey:pending.idempotencyKey}),
   });
   const data:{receiptNumber?:string}&ApiError=await response.json();
   if(!response.ok){
    const transient=response.status>=500||(response.status===409&&(data.error||"").includes("Conflit simultané"));
    setMessage(data.error||"Réception impossible.");
    if(transient)setRetryPending(true);
    else{pendingPurchase.current=null;setRetryPending(false);}
    return;
   }
   pendingPurchase.current=null;setRetryPending(false);
   setMessage(`Achat ${data.receiptNumber||""} enregistré et stock mis à jour.`);
   setLines([{...emptyLine}]);
   try{await load();}catch{setMessage("Réception enregistrée. Actualisez la page pour recharger les données.");}
  }catch{
   setRetryPending(true);
   setMessage("Erreur réseau. Les données sont conservées : réessayez sans modifier la réception.");
  }finally{setBusy(false);}
 }
 return <div className="module-page"><div className="module-heading"><div><p className="eyebrow">APPROVISIONNEMENT · RÉCEPTION</p><h1>Achats & fournisseurs</h1><p className="subtitle">Enregistrez une réception : les lots et quantités sont mis à jour ensemble.</p></div></div>
 {message&&<div className="module-message" role="status">{message}</div>}
 <div className="module-grid"><section className="panel module-form"><div className="panel-heading"><div><h2>Nouvelle réception</h2><p>Une réception valide augmente le stock.</p></div></div>
 <form className="purchase-form" onSubmit={submit}><fieldset disabled={busy||retryPending} style={{border:0,padding:0,margin:0,minWidth:0}}><label>Fournisseur<select required value={supplierId} onChange={e=>setSupplierId(e.target.value)}><option value="">Sélectionner…</option>{suppliers.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <button type="button" className="text-button" onClick={()=>setAddingSupplier(v=>!v)}>{addingSupplier?"Annuler":"＋ Nouveau fournisseur"}</button>
 {addingSupplier&&<div className="customer-inline"><input placeholder="Nom fournisseur" value={supplierName} onChange={e=>setSupplierName(e.target.value)}/><input placeholder="Téléphone" value={supplierPhone} onChange={e=>setSupplierPhone(e.target.value)}/><button type="button" className="button secondary" disabled={busy} onClick={createSupplier}>Enregistrer</button></div>}
 <label>Rechercher un produit<input placeholder="Nom, SKU ou code-barres" value={productSearch} onChange={e=>setProductSearch(e.target.value)}/></label><div className="purchase-lines">{lines.map((line,index)=><div className="purchase-line" key={index}><div className="purchase-line-title"><b>Ligne {index+1}</b>{lines.length>1&&<button type="button" onClick={()=>setLines(v=>v.filter((_,i)=>i!==index))}>Supprimer</button>}</div>
 <label>Produit<select required value={line.productId} onChange={e=>changeLine(index,"productId",e.target.value)}><option value="">Choisir produit…</option>{products.map(p=><option key={p.id} value={p.id}>{p.name} — {p.sku}</option>)}</select></label>
 <div className="form-grid"><label>Quantité<input required type="number" min="0.001" step="0.001" value={line.quantity} onChange={e=>changeLine(index,"quantity",e.target.value)}/></label><label>Coût unitaire ({symbol})<input required type="number" min="0" step={currencyDigits===0?"1":"0.01"} value={line.unitCost} onChange={e=>changeLine(index,"unitCost",e.target.value)}/></label><label>N° lot<input required value={line.batchNumber} onChange={e=>changeLine(index,"batchNumber",e.target.value)}/></label><label>Péremption<input type="date" value={line.expiryDate} onChange={e=>changeLine(index,"expiryDate",e.target.value)}/></label></div></div>)}</div>
 <button type="button" className="button secondary" onClick={()=>setLines(v=>[...v,{...emptyLine}])}>＋ Ajouter une ligne</button><div className="purchase-total"><span>Total achat</span><b>{money(total/factor)}</b></div></fieldset><button className="button primary" disabled={busy||(!retryPending&&(!supplierId||!lines.every(l=>l.productId&&l.batchNumber&&Number(l.quantity)>0&&Number(l.unitCost)>=0)))}>{busy?"Enregistrement…":retryPending?"Réessayer la même réception":"Confirmer la réception"}</button></form>
 </section>
 <section className="panel module-table"><div className="panel-heading"><div><h2>Réceptions récentes</h2><p>{purchases.length} achat(s) chargé(s)</p></div></div><div className="table-wrap"><table><thead><tr><th>RÉFÉRENCE</th><th>FOURNISSEUR</th><th>DATE</th><th>TOTAL</th></tr></thead><tbody>{purchases.map(p=><tr key={p.id}><td className="receipt">{p.receiptNumber}<small className="table-sub">{p.items.length} ligne(s)</small></td><td>{p.supplier.name}</td><td>{new Date(p.createdAt).toLocaleDateString("fr-FR")}</td><td><b>{Number(p.subtotal).toLocaleString("fr-FR",{maximumFractionDigits:["GNF","XOF","XAF"].includes(p.currencyCode)?0:2})} {p.currencyCode}</b></td></tr>)}</tbody></table></div></section></div>
 </div>;
}
