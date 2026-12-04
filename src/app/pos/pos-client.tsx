"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

type Product = { id: string; sku: string; barcode: string | null; name: string; sellingPrice: string; stockQuantity: number; unit: string };
type CartLine = { product: Product; quantity: number };
type Sale = { id: string; receiptNumber: string; total: string; currencyCode: string; paymentCurrencyCode: string; paidAmount: string; exchangeRateToBase: string; createdAt: string; items: Array<{ product: { name: string }; quantity: string; lineTotal: string }> };
type CurrencyOption = { code: string; label: string; symbol: string; digits: number; enabled: boolean; rateToBase: string };
type Customer = { id: string; fullName: string; phone: string | null };
type ProductListResponse = { items?: Product[] };
type CurrencySettings = { currencyCode: string; currencySymbol: string; currencyDigits: number };
type ApiError = { error?: string };

export default function PosClient() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [query, setQuery] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("CASH");
  const [currency, setCurrency] = useState({ code: "GNF", symbol: "FG", digits: 0 });
  const [currencyOptions, setCurrencyOptions] = useState<CurrencyOption[]>([]);
  const [paymentCurrencyCode, setPaymentCurrencyCode] = useState("GNF");
  const [cashOpen, setCashOpen] = useState(false);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState("");
  const [addingCustomer, setAddingCustomer] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sale, setSale] = useState<Sale | null>(null);
  const pendingSale=useRef<{idempotencyKey:string;payload:Record<string,unknown>}|null>(null);
  const [retryPending,setRetryPending]=useState(false);

  useEffect(() => {
    Promise.all([
      fetch("/api/products?limit=100").then(r => r.json() as Promise<ProductListResponse>),
      fetch("/api/settings/currency").then(r => r.json() as Promise<CurrencySettings>),
      fetch("/api/cash/session").then(r => r.json() as Promise<unknown>),
      fetch("/api/customers").then(r => r.json() as Promise<Customer[]>),
      fetch("/api/settings/currencies").then(r => r.json() as Promise<CurrencyOption[]>),
    ]).then(([p, c, session, customers, currencies]) => {
      setProducts(p.items || []);
      setCurrency({ code: c.currencyCode, symbol: c.currencySymbol, digits: c.currencyDigits });
      const enabled = Array.isArray(currencies) ? currencies.filter((item: CurrencyOption) => item.enabled) : [];
      setCurrencyOptions(enabled);
      setPaymentCurrencyCode("GNF");
      setCashOpen(Boolean(session));
      setCustomers(Array.isArray(customers) ? customers : []);
    }).catch(() => setMessage("Impossible de charger les données du point de vente."));
  }, []);

  // Search the full catalogue on the server instead of restricting the cashier
  // to the first 100 products loaded at startup (barcode scanners use this too).
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/products?limit=100&q=${encodeURIComponent(query)}`, { signal: controller.signal });
        const data: ProductListResponse = await response.json();
        if (response.ok) setProducts(data.items || []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("Recherche produit indisponible.");
      }
    }, 220);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [query]);

  const filtered = useMemo(() => products.filter(p => [p.name,p.sku,p.barcode||""].some(v => v.toLowerCase().includes(query.toLowerCase())) && p.stockQuantity > 0).slice(0, 40), [products,query]);
  const currencyFactor = 10 ** currency.digits;
  const total = cart.reduce((sum,line) => sum + Math.round(Number(line.product.sellingPrice) * currencyFactor * line.quantity), 0);
  const money = (minorUnits: number) => (minorUnits / currencyFactor).toLocaleString("fr-FR", { minimumFractionDigits: currency.digits, maximumFractionDigits: currency.digits }) + " " + currency.symbol;

  function add(product: Product) {
    if(busy||retryPending)return;
    setSale(null); setMessage("");
    setCart(lines => {
      const existing = lines.find(line => line.product.id === product.id);
      if (existing) return lines.map(line => line.product.id === product.id ? { ...line, quantity: Math.min(product.stockQuantity, line.quantity + 1) } : line);
      return [...lines, { product, quantity: 1 }];
    });
  }
  function change(id: string, qty: number) {
    if(busy||retryPending)return;
    setCart(lines => lines.map(line => line.product.id === id ? { ...line, quantity: Math.max(0, Math.min(line.product.stockQuantity, qty)) } : line).filter(line => line.quantity > 0));
  }

  async function createCustomer() {
    if (!customerName.trim()) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fullName: customerName, phone: customerPhone }) });
      const data: Customer & ApiError = await response.json();
      if (!response.ok) { setMessage(data.error || "Création client impossible."); return; }
      setCustomers(list => [...list, data].sort((a,b) => a.fullName.localeCompare(b.fullName)));
      setCustomerId(data.id); setCustomerName(""); setCustomerPhone(""); setAddingCustomer(false); setMessage("Client ajouté au ticket.");
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  async function checkout() {
    if (busy||(!retryPending&&!cart.length)) return;
    if (paymentMethod === "CASH" && !cashOpen) {
      setMessage("Ouvrez votre session de caisse avant d’encaisser en espèces.");
      return;
    }
    if(!pendingSale.current){
      pendingSale.current={idempotencyKey:crypto.randomUUID(),payload:{items:cart.map(line=>({productId:line.product.id,quantity:line.quantity})),paymentMethod,paymentCurrencyCode,customerId:customerId||null}};
    }
    setBusy(true); setMessage("");
    try {
      const pending=pendingSale.current;
      if(!pending)throw new Error("Référence de vente absente.");
      const response = await fetch("/api/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({...pending.payload,idempotencyKey:pending.idempotencyKey}) });
      const data: Sale & ApiError = await response.json();
      if (!response.ok) {
        const transient=response.status>=500||(response.status===409&&(data.error||"").toLowerCase().includes("conflit"));
        setMessage(data.error || "Vente refusée.");
        if(transient)setRetryPending(true);else{pendingSale.current=null;setRetryPending(false);}
        return;
      }
      pendingSale.current=null;setRetryPending(false);
      setSale(data); setCart([]); setMessage("Vente enregistrée. Le stock a été déduit par lot, en priorité selon la date de péremption.");
      try{const p: ProductListResponse = await fetch(`/api/products?limit=100&q=${encodeURIComponent(query)}`).then(r => r.json()); setProducts(p.items || []);}catch{setMessage("Vente enregistrée. Actualisez la page pour recharger le stock.");}
    } catch { setRetryPending(true);setMessage("Erreur réseau. Le ticket est conservé : réessayez sans le modifier."); } finally { setBusy(false); }
  }

  return <div className="module-page pos-page">
    <div className="module-heading"><div><p className="eyebrow">CAISSE · VENTE COMPToir</p><h1>Point de vente</h1><p className="subtitle">Sélectionnez les articles et encaissez une transaction.</p></div><Link className="button secondary" href="/products">Produits & stock</Link></div>
    {message && <div className="module-message" role="status">{message}</div>}
    {sale && <section className="panel receipt-panel"><div className="receipt-success">✓ Vente confirmée</div><h2>{sale.receiptNumber}</h2><p>Total comptabilisé : <b>{money(Math.round(Number(sale.total) * currencyFactor))}</b> · {sale.currencyCode}</p><p>Montant encaissé : <b>{Number(sale.paidAmount).toLocaleString("fr-FR", { minimumFractionDigits: ["GNF","XOF","XAF"].includes(sale.paymentCurrencyCode) ? 0 : 2, maximumFractionDigits: ["GNF","XOF","XAF"].includes(sale.paymentCurrencyCode) ? 0 : 2 })} {sale.paymentCurrencyCode}</b> · Taux : 1 {sale.paymentCurrencyCode} = {Number(sale.exchangeRateToBase).toLocaleString("fr-FR")} GNF</p><div className="receipt-items">{sale.items.map((item,i) => <div key={i}><span>{item.product.name} × {item.quantity}</span><b>{money(Math.round(Number(item.lineTotal) * currencyFactor))}</b></div>)}</div><button className="button secondary" onClick={() => window.print()}>Imprimer le reçu</button></section>}
    <div className="pos-layout"><section className="panel pos-products"><div className="panel-heading"><div><h2>Articles disponibles</h2><p>Recherche par nom ou référence</p></div></div><input className="table-search" placeholder="Rechercher un produit…" value={query} onChange={e => setQuery(e.target.value)}/><div className="pos-product-grid">{filtered.map(p => <button key={p.id} className="pos-product" onClick={() => add(p)}><b>{p.name}</b><small>{p.sku} · Stock {p.stockQuantity}</small><strong>{money(Math.round(Number(p.sellingPrice) * currencyFactor))}</strong></button>)}</div></section>
      <section className="panel pos-cart"><div className="panel-heading"><div><h2>Panier</h2><p>{cart.length} référence(s)</p></div></div>{cart.length ? <div className="cart-lines">{cart.map(line => <div className="cart-line" key={line.product.id}><div><b>{line.product.name}</b><small>{money(Math.round(Number(line.product.sellingPrice) * currencyFactor))} / {line.product.unit}</small></div><div className="qty-control"><button onClick={() => change(line.product.id,line.quantity-1)} aria-label="Diminuer">−</button><span>{line.quantity}</span><button onClick={() => change(line.product.id,line.quantity+1)} aria-label="Augmenter" disabled={line.quantity >= line.product.stockQuantity}>＋</button></div></div>)}</div> : <div className="empty-state">Votre panier est vide. Cliquez sur un produit pour l’ajouter.</div>}<div className="cart-bottom"><label>Client<select value={customerId} onChange={e => setCustomerId(e.target.value)}><option value="">Client comptoir</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.fullName}{customer.phone ? ` · ${customer.phone}` : ""}</option>)}</select></label><button className="text-button" type="button" onClick={() => setAddingCustomer(v => !v)}>{addingCustomer ? "Annuler l’ajout client" : "＋ Ajouter un client"}</button>{addingCustomer && <div className="customer-inline"><input placeholder="Nom complet" value={customerName} onChange={e => setCustomerName(e.target.value)}/><input placeholder="Téléphone (facultatif)" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)}/><button className="button secondary" type="button" disabled={busy} onClick={createCustomer}>Enregistrer le client</button></div>}{paymentMethod === "CASH" && !cashOpen && <div className="cash-required"><span>La caisse n’est pas ouverte.</span><Link className="button secondary" href="/cash">Ouvrir la caisse</Link></div>}<label>Mode de paiement<select value={paymentMethod} onChange={e => { const method = e.target.value; setPaymentMethod(method); if (method === "CASH") setPaymentCurrencyCode("GNF"); }}><option value="CASH">Espèces</option><option value="MOBILE_MONEY">Mobile money</option><option value="CARD">Carte bancaire</option><option value="BANK_TRANSFER">Virement</option><option value="INSURANCE" disabled>Assurance — module à venir</option><option value="CREDIT" disabled>Crédit client — module à venir</option></select></label><label>Devise encaissée<select value={paymentCurrencyCode} onChange={e => setPaymentCurrencyCode(e.target.value)}>{currencyOptions.map(option => <option key={option.code} value={option.code} disabled={paymentMethod === "CASH" && option.code !== "GNF"}>{option.label} ({option.code})</option>)}</select></label>{paymentMethod === "CASH" && <p className="field-help">Pour les paiements en espèces, seule la caisse GNF est disponible. Les devises étrangères sont réservées aux paiements électroniques dans cette version.</p>}<div className="cart-total"><span>Total de référence (GNF)</span><strong>{money(total)}</strong></div>{paymentCurrencyCode !== "GNF" && <div className="cart-total"><span>Équivalent estimé ({paymentCurrencyCode})</span><strong>{(() => { const option = currencyOptions.find(item => item.code === paymentCurrencyCode); if (!option) return "—"; const amount = (total / currencyFactor) / Number(option.rateToBase); return amount.toLocaleString("fr-FR", { minimumFractionDigits: option.digits, maximumFractionDigits: option.digits }) + " " + option.symbol; })()}</strong></div>}<button className="button primary checkout-button" disabled={busy||(!retryPending&&!cart.length)} onClick={checkout}>{busy ? "Validation…" : retryPending ? "Réessayer la même vente" : "Valider et encaisser"}</button></div></section></div>
  </div>;
}
