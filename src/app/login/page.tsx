"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const result = await authClient.signIn.email({ email, password });

      if (result.error) {
        setError("Connexion impossible. Vérifiez vos identifiants ou contactez l’administrateur.");
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Le service de connexion est temporairement indisponible. Réessayez dans quelques instants.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="brand-mark login-mark">G<span>+</span></div>
        <p className="eyebrow">GUILAOTECHTH · PHARMACIE</p>
        <h1>Connexion</h1>
        <p className="login-description">Connectez-vous avec le compte créé par votre administrateur.</p>
        <label htmlFor="email">Adresse e-mail</label>
        <input id="email" type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor="password">Mot de passe</label>
        <input id="password" type="password" autoComplete="current-password" required minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} />
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="button primary login-submit" type="submit" disabled={loading}>{loading ? "Connexion…" : "Se connecter"}</button>
        <p className="login-footnote">Les inscriptions publiques sont désactivées.</p>
      </form>
    </main>
  );
}
