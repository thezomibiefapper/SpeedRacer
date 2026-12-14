"use client";

import { useEffect, useRef, useState } from "react";
import { beginGoogleSignIn, localSignIn, useAuth } from "./useAuth";
import { getRaceAudio } from "@/game/audio";

function GoogleMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M45.12 24.5c0-1.56-.14-3.06-.4-4.5H24v8.51h11.84c-.51 2.75-2.06 5.08-4.39 6.64v5.52h7.11c4.16-3.83 6.56-9.47 6.56-16.17z"
      />
      <path
        fill="#34A853"
        d="M24 46c5.94 0 10.92-1.97 14.56-5.33l-7.11-5.52c-1.97 1.32-4.49 2.1-7.45 2.1-5.73 0-10.58-3.87-12.31-9.07H4.34v5.7C7.92 41.07 15.42 46 24 46z"
      />
      <path
        fill="#FBBC05"
        d="M11.69 28.18C11.08 26.55 10.74 24.79 10.74 23s.34-3.55.95-5.18v-5.7H4.34C2.85 15.69 2 19.22 2 23s.85 7.31 2.34 10.88l7.35-5.7z"
      />
      <path
        fill="#EA4335"
        d="M24 10.03c3.24 0 6.16 1.12 8.45 3.31l6.34-6.34C34.89 3.73 29.93 1.5 24 1.5c-8.58 0-16.08 4.9-19.66 12.09l7.35 5.7c1.73-5.2 6.58-9.06 12.31-9.06z"
      />
    </svg>
  );
}

export default function AuthPanel({ variant = "site" }: { variant?: "site" | "compact" }) {
  const { account, stats, googleConfigured, loading, refresh, signOut } = useAuth();
  const [dialog, setDialog] = useState<"signin" | "menu" | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dialog) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialog(null);
    };
    const onDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setDialog(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [dialog]);

  const startGoogle = async () => {
    getRaceAudio().ui("click");
    setRedirecting(true);
    setError(null);
    const started = await beginGoogleSignIn(window.location.pathname + window.location.search);
    if (!started) {
      setRedirecting(false);
      setDialog("signin");
    }
  };

  const doLocalSignIn = async () => {
    setBusy(true);
    setError(null);
    const result = await localSignIn(name || "Racer");
    setBusy(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setDialog(null);
    setName("");
    await refresh();
  };

  const initials = (account?.displayName ?? "R").slice(0, 1).toUpperCase();

  return (
    <div ref={menuRef} className="relative shrink-0">
      {account ? (
        <button
          type="button"
          onClick={() => {
            getRaceAudio().ui("click");
            setDialog((prev) => (prev === "menu" ? null : "menu"));
          }}
          className="group flex items-center gap-2.5 rounded-xl border border-white/14 bg-white/[0.06] py-1.5 pl-1.5 pr-3 text-left backdrop-blur-md transition hover:border-heat/50 hover:bg-white/[0.1]"
          aria-haspopup="menu"
          aria-expanded={dialog === "menu"}
        >
          {account.avatarUrl ? (
            <img
              src={account.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-lg border border-white/15 object-cover"
              width={32}
              height={32}
            />
          ) : (
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-heat to-ember font-brand text-sm font-bold text-black">
              {initials}
            </span>
          )}
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-[125px] truncate text-sm font-semibold leading-tight text-white">
              {account.displayName}
            </span>
            <span className="block text-xs font-medium text-white/55 tabular-nums">
              {stats && stats.bestWpm > 0 ? `${stats.bestWpm} WPM best` : "Ready to race"}
            </span>
          </span>
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4 text-white/45 transition group-hover:text-white"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" strokeLinecap="round" />
          </svg>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void startGoogle()}
          disabled={loading || redirecting}
          className={`inline-flex items-center gap-2.5 whitespace-nowrap rounded-xl border border-white/16 bg-white/[0.07] font-medium text-white backdrop-blur-md transition hover:border-white/35 hover:bg-white/[0.13] disabled:opacity-60 ${
            variant === "compact" ? "px-3.5 py-2 text-xs" : "px-4 py-2.5 text-sm"
          }`}
        >
          <GoogleMark className="h-4 w-4 shrink-0" />
          <span>{redirecting ? "Opening Google..." : "Sign in"}</span>
        </button>
      )}

      {/* Account dropdown menu */}
      {dialog === "menu" && account ? (
        <div className="panel-solid animate-pop absolute right-0 z-50 mt-2 w-[280px] rounded-2xl p-4 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
          <div className="flex items-center gap-3">
            {account.avatarUrl ? (
              <img
                src={account.avatarUrl}
                alt=""
                referrerPolicy="no-referrer"
                className="h-11 w-11 rounded-xl border border-white/15 object-cover"
                width={44}
                height={44}
              />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-heat to-ember font-brand text-lg font-bold text-black">
                {initials}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{account.displayName}</p>
              <p className="truncate text-xs text-white/50">
                @{account.handle} · {account.provider === "google" ? "Google" : "Local"}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Best WPM", value: stats?.bestWpm ?? account.bestWpm ?? 0 },
              { label: "Wins", value: stats?.wins ?? account.wins ?? 0 },
              { label: "Races", value: stats?.races ?? account.races ?? 0 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/10 bg-white/[0.03] px-2 py-2.5">
                <p className="font-brand text-xl font-bold leading-none text-white tabular-nums">{item.value}</p>
                <p className="mt-1 text-xs text-white/50">{item.label}</p>
              </div>
            ))}
          </div>
          {stats && stats.races > 0 ? (
            <p className="mt-3 text-center text-xs font-semibold text-heat tabular-nums">
              World Rank #{stats.rank}
            </p>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setDialog(null);
              void signOut();
            }}
            className="btn btn-ghost btn-sm btn-block mt-4"
          >
            Sign out
          </button>
        </div>
      ) : null}

      {/* Local / fallback sign-in dialog */}
      {dialog === "signin" ? (
        <div
          className="animate-fade fixed inset-0 z-[60] flex items-center justify-center bg-[#03040a]/85 p-4 backdrop-blur-md"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <div className="panel-solid animate-pop w-full max-w-md rounded-3xl p-6 sm:p-7">
            <p className="kicker text-heat">Driver Account</p>
            <h2 className="mt-2 font-brand text-3xl font-bold uppercase leading-tight text-white">
              Lock in your <span className="text-heat">callsign</span>
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/65">
              {googleConfigured
                ? "Google sign-in did not complete. You can still save a permanent leaderboard record with a local driver profile."
                : "Create a local driver profile in this browser to keep your handle, garage unlocks, and permanent leaderboard records."}
            </p>
            <label htmlFor="signin-name" className="mt-5 block text-xs font-semibold uppercase tracking-[0.14em] text-white/60">
              Driver name
            </label>
            <input
              id="signin-name"
              value={name}
              maxLength={16}
              autoFocus
              onChange={(event) => setName(event.target.value.slice(0, 16))}
              onKeyDown={(event) => {
                if (event.key === "Enter") void doLocalSignIn();
              }}
              placeholder="Midnight"
              className="field mt-2"
            />
            {error ? (
              <p role="alert" className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-sm font-medium text-rose-200">
                {error}
              </p>
            ) : null}
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button type="button" onClick={() => void doLocalSignIn()} disabled={busy} className="btn btn-heat btn-block sm:flex-1">
                {busy ? "Saving..." : "Create Profile"}
              </button>
              <button type="button" onClick={() => setDialog(null)} className="btn btn-ghost btn-block sm:w-32">
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
