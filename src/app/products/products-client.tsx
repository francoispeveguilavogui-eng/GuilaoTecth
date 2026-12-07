"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

type Category = { id: string; name: string };
type Product = { id: string; sku: string; barcode: string | null; name: string; unit: string; purchasePrice: string; sellingPrice: string; minimumStock: string; category: Category | null; stockQuantity: number };
type Batch = { id: string; batchNumber: string; expiryDate: string | null; quantity: string; purchaseCost: string; product: { id: string; name: string; sku: string } };
type ApiError = { error?: string };
type ProductListResponse = { items?: Product[]; pages?: number; total?: number };
type BatchListResponse = { items?: Batch[]; pages?: number; total?: number };
type CurrencySettings = { currencySymbol?: string; currencyDigits?: number };

const blankProduct = { sku: "", name: "", barcode: "", categoryId: "", unit: "boîte", purchasePrice: "", sellingPrice: "", minimumStock: "5" };

export default function ProductsClient() {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [currencySymbol, setCurrencySymbol] = useState("FG");
  const [currencyDigits, setCurrencyDigits] = useState(0);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batchSearch, setBatchSearch] = useState("");
  const [batchPage, setBatchPage] = useState(1);
  const [batchPages, setBatchPages] = useState(1);
  const [batchTotal, setBatchTotal] = useState(0);
  const [form, setForm] = useState(blankProduct);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [batchForm, setBatchForm] = useState({ productId: "", batchNumber: "", expiryDate: "", quantity: "", purchaseCost: "" });
  const [batchProductQuery, setBatchProductQuery] = useState("");
  const [batchProducts, setBatchProducts] = useState<Product[]>([]);
  const [categoryName, setCategoryName] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [tab, setTab] = useState<"products" | "batches">("products");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function loadCatalog(requestPage = page, requestSearch = search) {
    const response = await fetch(`/api/products?limit=25&page=${requestPage}&q=${encodeURIComponent(requestSearch)}`);
    const p: ProductListResponse & ApiError = await response.json();
    if (!response.ok) throw new Error(p.error || "Catalogue indisponible");
    setProducts(p.items || []);
    setPages(Math.max(1, p.pages || 1));
    setTotal(p.total || 0);
    const firstProduct = p.items?.[0];
    if (!batchForm.productId && firstProduct) setBatchForm(v => ({ ...v, productId: firstProduct.id }));
  }

  async function loadExtras() {
    const [c, currency] = await Promise.all([
      fetch("/api/categories").then(r => r.json()),
      fetch("/api/settings/currency").then(r => r.json() as Promise<CurrencySettings>),
    ]);
    setCategories(Array.isArray(c) ? c : []);
    setCurrencySymbol(currency.currencySymbol || "FG");
    setCurrencyDigits(Number(currency.currencyDigits) || 0);
  }

  async function load() {
    await Promise.all([loadCatalog(), loadExtras(), loadBatchList()]);
  }

  async function loadBatchList(requestPage = batchPage, requestSearch = batchSearch) {
    const response = await fetch(`/api/stock/batches?limit=25&page=${requestPage}&q=${encodeURIComponent(requestSearch)}`);
    const data: BatchListResponse & ApiError = await response.json();
    if (!response.ok) throw new Error(data.error || "Lots indisponibles");
    setBatches(data.items || []);
    setBatchPages(Math.max(1, data.pages || 1));
    setBatchTotal(data.total || 0);
  }



  useEffect(() => { loadCatalog(page, search).catch(() => setMessage("Impossible de charger le catalogue.")); }, [page, search]);
  useEffect(() => { loadExtras().catch(() => setMessage("Impossible de charger les catégories et la monnaie.")); }, []);
  useEffect(() => { loadBatchList(batchPage, batchSearch).catch(() => setMessage("Impossible de charger les lots.")); }, [batchPage, batchSearch]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/products?limit=100&q=${encodeURIComponent(batchProductQuery)}`, { signal: controller.signal });
        const data: ProductListResponse = await response.json();
        if (response.ok) setBatchProducts(data.items || []);
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) setMessage("Recherche produit pour lot indisponible.");
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [batchProductQuery]);

  const filtered = products;
  const money = (v: string | number) => Number(v).toLocaleString("fr-FR", { minimumFractionDigits: currencyDigits, maximumFractionDigits: currencyDigits }) + " " + currencySymbol;

  async function submitProduct(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/products", { method: editingId ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...(editingId ? { productId: editingId } : {}), ...form, purchasePrice: Number(form.purchasePrice), sellingPrice: Number(form.sellingPrice), minimumStock: Number(form.minimumStock) }) });
      const data: Pick<Product, "id" | "name"> & ApiError = await response.json();
      if (!response.ok) { setMessage(data.error || "Création impossible."); return; }
      if (editingId) {
        setForm(blankProduct); setEditingId(null); setMessage("Produit mis à jour."); await load();
      } else {
        setForm(blankProduct); setMessage("Produit créé. Ajoutez maintenant son lot initial pour alimenter le stock."); await load();
        setBatchForm(v => ({ ...v, productId: data.id }));
        setBatchProductQuery(data.name);
        setTab("batches");
      }
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  function startEdit(product: Product) {
    setEditingId(product.id);
    setForm({ sku: product.sku, name: product.name, barcode: product.barcode || "", categoryId: product.category?.id || "", unit: product.unit, purchasePrice: String(product.purchasePrice), sellingPrice: String(product.sellingPrice), minimumStock: String(product.minimumStock) });
    setTab("products");
    setMessage("Modification du produit sélectionné.");
  }

  async function deactivate(product: Product) {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/products", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ productId: product.id, status: "INACTIVE" }) });
      const data: ApiError = await response.json();
      if (!response.ok) { setMessage(data.error || "Désactivation impossible."); return; }
      setMessage("Produit désactivé; il ne peut plus être vendu.");
      await load();
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  async function submitCategory() {
    if (!categoryName.trim()) return;
    const response = await fetch("/api/categories", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: categoryName }) });
    const data: Category & ApiError = await response.json();
    if (!response.ok) { setMessage(data.error || "Création catégorie impossible."); return; }
    setCategoryName(""); setCategories(v => [...v, data].sort((a,b) => a.name.localeCompare(b.name)));
    setForm(v => ({ ...v, categoryId: data.id }));
  }

  async function submitBatch(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/stock/batches", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...batchForm, quantity: Number(batchForm.quantity), purchaseCost: Number(batchForm.purchaseCost), expiryDate: batchForm.expiryDate || null }) });
      const data: ApiError = await response.json();
      if (!response.ok) { setMessage(data.error || "Lot impossible à enregistrer."); return; }
      setBatchForm(v => ({ ...v, batchNumber: "", expiryDate: "", quantity: "", purchaseCost: "" }));
      setMessage("Lot ajouté au stock."); await load();
    } catch { setMessage("Erreur réseau."); } finally { setBusy(false); }
  }

  return <div className="module-page">
    <div className="module-heading"><div><p className="eyebrow">CATALOGUE & INVENTAIRE</p><h1>Produits & stock</h1><p className="subtitle">Catalogue, quantités par lot et dates de péremption.</p></div><Link className="button primary" href="/pos">＋ Ouvrir le point de vente</Link></div>
    {message && <div className="module-message" role="status">{message}</div>}
    <div className="module-tabs"><button className={tab === "products" ? "selected" : ""} onClick={() => setTab("products")}>Catalogue ({products.length})</button><button className={tab === "batches" ? "selected" : ""} onClick={() => setTab("batches")}>Lots & péremptions ({batchTotal})</button></div>
    {tab === "products" ? <div className="module-grid">
      <section className="panel module-form"><div className="panel-heading"><div><h2>{editingId ? "Modifier le produit" : "Nouveau produit"}</h2><p>{editingId ? "Mettre à jour la fiche catalogue" : "Créer une fiche catalogue"}</p></div></div>
        <form onSubmit={submitProduct} className="form-grid">
          <label>SKU / Référence<input required maxLength={64} value={form.sku} onChange={e => setForm(v => ({ ...v, sku: e.target.value }))}/></label>
          <label>Nom du produit<input required maxLength={160} value={form.name} onChange={e => setForm(v => ({ ...v, name: e.target.value }))}/></label>
          <label>Code-barres<input value={form.barcode} onChange={e => setForm(v => ({ ...v, barcode: e.target.value }))}/></label>
          <label>Catégorie<select value={form.categoryId} onChange={e => setForm(v => ({ ...v, categoryId: e.target.value }))}><option value="">Sans catégorie</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Prix d’achat ({currencySymbol})<input type="number" min="0" step={currencyDigits === 0 ? "1" : "0.01"} required value={form.purchasePrice} onChange={e => setForm(v => ({ ...v, purchasePrice: e.target.value }))}/></label>
          <label>Prix de vente ({currencySymbol})<input type="number" min="0" step={currencyDigits === 0 ? "1" : "0.01"} required value={form.sellingPrice} onChange={e => setForm(v => ({ ...v, sellingPrice: e.target.value }))}/></label>
          <label>Stock d’alerte<input type="number" min="0" step="0.001" value={form.minimumStock} onChange={e => setForm(v => ({ ...v, minimumStock: e.target.value }))}/></label>
          <label>Unité<input value={form.unit} onChange={e => setForm(v => ({ ...v, unit: e.target.value }))}/></label>
          <button className="button primary form-submit" disabled={busy}>{busy ? "Enregistrement…" : editingId ? "Enregistrer les modifications" : "Créer le produit"}</button>{editingId && <button className="button secondary form-submit" type="button" onClick={() => { setEditingId(null); setForm(blankProduct); }}>Annuler la modification</button>}
        </form>
        <div className="category-inline"><input placeholder="Nouvelle catégorie" value={categoryName} onChange={e => setCategoryName(e.target.value)}/><button className="button secondary" type="button" onClick={submitCategory}>＋ Catégorie</button></div>
      </section>
      <section className="panel module-table"><div className="panel-heading"><div><h2>Catalogue</h2><p>{total} produit(s) · page {page}/{pages}</p></div></div><input className="table-search" placeholder="Rechercher nom, SKU, code-barres…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }}/><div className="table-wrap"><table><thead><tr><th>PRODUIT</th><th>SKU</th><th>STOCK</th><th>ACHAT</th><th>VENTE</th><th>ACTIONS</th></tr></thead><tbody>{filtered.map(p => <tr key={p.id}><td><b>{p.name}</b><small className="table-sub">{p.category?.name || "Sans catégorie"}</small></td><td>{p.sku}</td><td><span className={p.stockQuantity <= Number(p.minimumStock) ? "stock-low" : ""}>{p.stockQuantity} {p.unit}</span></td><td>{money(p.purchasePrice)}</td><td>{money(p.sellingPrice)}</td><td><div className="product-actions"><button className="button secondary" onClick={() => startEdit(p)}>Modifier</button><button className="button secondary" disabled={busy} onClick={() => deactivate(p)}>Désactiver</button></div></td></tr>)}</tbody></table>{!filtered.length && <p className="empty-state">Aucun produit trouvé.</p>}</div><div className="pagination-controls"><button className="button secondary" disabled={page <= 1} onClick={() => setPage(v => Math.max(1, v - 1))}>Précédent</button><span>Page {page} / {pages}</span><button className="button secondary" disabled={page >= pages} onClick={() => setPage(v => Math.min(pages, v + 1))}>Suivant</button></div></section>
    </div> : <div className="module-grid">
      <section className="panel module-form"><div className="panel-heading"><div><h2>Entrée de stock</h2><p>Créer un lot et renseigner sa péremption</p></div></div>
        <form onSubmit={submitBatch} className="form-grid">
          <label className="full-field">Rechercher un produit<input placeholder="Nom, SKU ou code-barres" value={batchProductQuery} onChange={e => setBatchProductQuery(e.target.value)}/><select required value={batchForm.productId} onChange={e => setBatchForm(v => ({ ...v, productId: e.target.value }))}><option value="">Sélectionner parmi les résultats…</option>{batchProducts.map(p => <option key={p.id} value={p.id}>{p.name} — {p.sku}</option>)}</select></label>
          <label>N° de lot<input required value={batchForm.batchNumber} onChange={e => setBatchForm(v => ({ ...v, batchNumber: e.target.value }))}/></label>
          <label>Date péremption<input type="date" value={batchForm.expiryDate} onChange={e => setBatchForm(v => ({ ...v, expiryDate: e.target.value }))}/></label>
          <label>Quantité<input type="number" required min="0.001" step="0.001" value={batchForm.quantity} onChange={e => setBatchForm(v => ({ ...v, quantity: e.target.value }))}/></label>
          <label>Coût unitaire ({currencySymbol})<input type="number" required min="0" step={currencyDigits === 0 ? "1" : "0.01"} value={batchForm.purchaseCost} onChange={e => setBatchForm(v => ({ ...v, purchaseCost: e.target.value }))}/></label>
          <button className="button primary form-submit" disabled={busy || !products.length}>{busy ? "Enregistrement…" : "Ajouter au stock"}</button>
        </form>
      </section>
      <section className="panel module-table"><div className="panel-heading"><div><h2>Lots en stock</h2><p>{batchTotal} lot(s) · page {batchPage}/{batchPages}</p></div></div><input className="table-search" placeholder="Rechercher produit, SKU ou numéro de lot…" value={batchSearch} onChange={e => { setBatchSearch(e.target.value); setBatchPage(1); }}/><div className="table-wrap"><table><thead><tr><th>PRODUIT</th><th>LOT</th><th>EXPIRATION</th><th>QUANTITÉ</th><th>COÛT</th></tr></thead><tbody>{batches.map(b => <tr key={b.id}><td><b>{b.product.name}</b><small className="table-sub">{b.product.sku}</small></td><td>{b.batchNumber}</td><td>{b.expiryDate ? new Date(b.expiryDate).toLocaleDateString("fr-FR") : "Non renseignée"}</td><td>{Number(b.quantity)}</td><td>{money(b.purchaseCost)}</td></tr>)}</tbody></table>{!batches.length && <p className="empty-state">Aucun lot trouvé.</p>}</div><div className="pagination-controls"><button className="button secondary" disabled={batchPage <= 1} onClick={() => setBatchPage(v => Math.max(1, v - 1))}>Précédent</button><span>Page {batchPage} / {batchPages}</span><button className="button secondary" disabled={batchPage >= batchPages} onClick={() => setBatchPage(v => Math.min(batchPages, v + 1))}>Suivant</button></div></section>
    </div>}
  </div>;
}
