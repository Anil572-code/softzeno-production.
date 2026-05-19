"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "../../hooks/useAuth";
import { authStorage } from "../../services/api";
import { applyTheme, getStoredTheme } from "../../stores/ui.store";
export default function LoginPage() {
  const router = useRouter();
  const { login, isLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    applyTheme(getStoredTheme());
    const token = authStorage.getToken();
    if (token) {
      router.replace("/dashboard");
    }
  }, [router]);
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      await login(email.trim(), password);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to login right now";
      setError(message);
    }
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10 text-slate-950 dark:bg-slate-950 dark:text-slate-100">
      <div className="grid w-full max-w-5xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900 md:grid-cols-2">
        <section className="hidden bg-slate-950 p-10 text-white dark:bg-black md:flex md:flex-col md:justify-between">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-blue-300">
              SoftZeno
            </p>
            <h1 className="mt-6 text-4xl font-bold tracking-tight">
              Production-grade Restaurant POS / ERP
            </h1>
            <p className="mt-5 text-sm leading-6 text-slate-300">
              Secure login, role-based access, KOT/BOT workflow, billing,
              audit logs, and IRD-ready invoice foundation.
            </p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <p className="text-sm font-semibold">No public signup</p>
            <p className="mt-1 text-xs leading-5 text-slate-300">
              Only SoftZeno-created business users can access this system.
            </p>
          </div>
        </section>
        <section className="p-6 sm:p-10">
          <div className="mb-8">
            <p className="text-2xl font-bold tracking-tight">Login</p>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Enter your assigned account credentials.
            </p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="mb-2 block text-sm font-medium">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@business.com"
                className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none ring-blue-600 transition focus:ring-2 dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-2 block text-sm font-medium">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter password"
                className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm outline-none ring-blue-600 transition focus:ring-2 dark:border-slate-800 dark:bg-slate-950"
              />
            </div>
            {error ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            ) : null}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full rounded-2xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
