"use client";

import { useCallback, useEffect, useState } from "react";

export type AuthAccount = {
  id: number;
  handle: string;
  provider: "google" | "local";
  displayName: string;
  avatarUrl: string | null;
  email: string | null;
  bestWpm: number;
  bestAccuracy: number;
  races: number;
  wins: number;
};

export type PersonalStats = {
  handle: string;
  races: number;
  wins: number;
  bestWpm: number;
  bestAccuracy: number;
  rank: number;
};

export type AuthState = {
  account: AuthAccount | null;
  stats: PersonalStats | null;
  googleConfigured: boolean;
  loading: boolean;
};

const listeners = new Set<(account: AuthAccount | null) => void>();

export function notifyAuthChange(account: AuthAccount | null): void {
  listeners.forEach((fn) => fn(account));
}

/** Shared auth state for every surface (header chip, modals, race HUD). */
export function useAuth(): AuthState & {
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
} {
  const [account, setAccount] = useState<AuthAccount | null>(null);
  const [stats, setStats] = useState<PersonalStats | null>(null);
  const [googleConfigured, setGoogleConfigured] = useState(false);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me", { cache: "no-store" });
      const data = (await response.json()) as {
        account?: AuthAccount | null;
        googleConfigured?: boolean;
        stats?: PersonalStats | null;
      };
      setAccount(data.account ?? null);
      setStats(data.stats ?? null);
      setGoogleConfigured(Boolean(data.googleConfigured));
      notifyAuthChange(data.account ?? null);
    } catch {
      // stay signed out
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handler = () => void refresh();
    window.addEventListener("sr:auth", handler);
    return () => window.removeEventListener("sr:auth", handler);
  }, [refresh]);

  const signOut = useCallback(async () => {
    try {
      await fetch("/api/auth/signout", { method: "POST" });
    } finally {
      await refresh();
    }
  }, [refresh]);

  return { account, stats, googleConfigured, loading, refresh, signOut };
}

/** Redirect to Google. Falls back to local sign-in when keys are missing. */
export async function beginGoogleSignIn(returnTo = "/"): Promise<boolean> {
  try {
    const response = await fetch(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`, {
      redirect: "manual",
      cache: "no-store",
    });
    if (response.type === "opaqueredirect") {
      window.location.href = `/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`;
      return true;
    }
    if (response.ok) {
      const data = (await response.json()) as { configured?: boolean };
      if (data.configured === false) return false;
      window.location.href = `/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`;
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function localSignIn(name: string): Promise<{ account?: AuthAccount; error?: string }> {
  const response = await fetch("/api/auth/local", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const data = (await response.json().catch(() => null)) as { account?: AuthAccount; error?: string } | null;
  if (!response.ok || !data?.account) {
    return { error: data?.error ?? "Sign-in failed. Try again." };
  }
  notifyAuthChange(data.account);
  window.dispatchEvent(new Event("sr:auth"));
  return { account: data.account };
}
