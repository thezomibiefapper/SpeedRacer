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

async function fetchAuthMe(): Promise<{
  account: AuthAccount | null;
  googleConfigured: boolean;
  stats: PersonalStats | null;
} | null> {
  try {
    const response = await fetch("/api/auth/me", { cache: "no-store" });
    const data = (await response.json()) as {
      account?: AuthAccount | null;
      googleConfigured?: boolean;
      stats?: PersonalStats | null;
    };
    return {
      account: data.account ?? null,
      stats: data.stats ?? null,
      googleConfigured: Boolean(data.googleConfigured),
    };
  } catch {
    return null;
  }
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

  const applyAuth = useCallback(
    (data: { account: AuthAccount | null; googleConfigured: boolean; stats: PersonalStats | null } | null) => {
      if (data) {
        setAccount(data.account);
        setStats(data.stats);
        setGoogleConfigured(data.googleConfigured);
        notifyAuthChange(data.account);
      }
      setLoading(false);
    },
    [],
  );

  const refresh = useCallback(async () => {
    const data = await fetchAuthMe();
    applyAuth(data);
  }, [applyAuth]);

  useEffect(() => {
    let active = true;
    void fetchAuthMe().then((data) => {
      if (active) applyAuth(data);
    });
    return () => {
      active = false;
    };
  }, [applyAuth]);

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
    const oauthUrl = new URL(`/api/auth/google?returnTo=${encodeURIComponent(returnTo)}`, window.location.origin).toString();
    if (response.type === "opaqueredirect") {
      window.location.assign(oauthUrl);
      return true;
    }
    if (response.ok) {
      const data = (await response.json()) as { configured?: boolean };
      if (data.configured === false) return false;
      window.location.assign(oauthUrl);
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
