"use client";

import { useEffect, useRef, useState } from "react";
import { beginGoogleSignIn, localSignIn, type AuthAccount, type PersonalStats, useAuth } from "./useAuth";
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
      <path fill="#FBBC05" d="M11.69 28.18C11.08 26.55 10.74 24.79 10.74 23s.34-3.55.95-5.18v-5.7H4.34C2.85 15.69 2 19.22 2 23s.85 7.31 2.34 10.88l7.35-5.7z" />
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
    <div ref={menuRef} className="relative">
      {account ? (
        <button
          type="button"
          onClick={() => {
            getRaceAudio().ui("click");
            setDialog((prev) => (prev === "menu" ? null : "menu"));
          }}
          className="group flex items-center gap-2.5 rounded-full border border-white/12 bg-black/40 py-1.5 pl-1.5 pr-3 text-left backdrop-blur transition hover:border-heat/50 sm:pr-4"
          aria-haspopup="menu"
          aria-expanded={dialog === "menu"}
        >
          {account.avatarUrl ? (
            <img
              src={account.avatarUrl}
              alt=""
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full border border-white/15 object-cover"
              width={32}
              height={32}
            />
          ) : (
            <span className="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-heat to-ember font-brand text-sm font-bold text-black">
              {initials}
            </span>
          )}
          <span className="hidden min-w-0 sm:block">
            <span className="block max-w-[120px] truncate text-[13px] font-semibold leading-tight text-white">
              {account.displayName}
            </span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.18em] text-white/45">
              {stats && stats.bestWpm > 0 ? `${stats.bestWpm} wpm best` : "first run pending"}
            </span>
          </span>
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-white/40 transition group-hover:text-white" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
            <path d="M6 9l6 6 6-6" strokeLinecap="round" />
          </svg>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void startGoogle()}
          disabled={loading || redirecting}
          className={`btn ${variant === "compact" ? "btn-sm" : ""} inline-flex items-center gap-2.5 border border-white/15 bg-white text-black hover:bg-white disabled:opacity-60`}
          style={{ clipPath: "none", borderRadius: "999px", padding: variant === "compact" ? "0.55rem 1rem" : "0.7rem 1.35rem" }}
        >
          <GoogleMark className="h-[18px] w-[18px]" />
          <span className="font-brand text-[13px] font-bold uppercase tracking-[0.1em] sm:text-[14px]" style={{ fontStyle: "normal" }}>
            {redirecting ? "Opening Google..." : "Sign in with Google"}
          </span>
        </button>
      )}

      {/* account menu */}
      {dialog === "menu" && account ? (
        <div className="panel-solid animate-pop absolute right-0 z-50 mt-2 w-[270px] rounded-2xl p-4 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]">
          <div className="flex items-center gap-3">
            {account.avatarUrl ? (
              <img src={account.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-11 w-11 rounded-full border border-white/15 object-cover" width={44} height={44} />
            ) : (
              <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-heat to-ember font-brand text-lg font-bold text-black">
                {initials}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{account.displayName}</p>
              <p className="truncate text-[10px] uppercase tracking-[0.18em] text-white/40">
                @{account.handle} · {account.provider === "google" ? "Google" : "Local"}
              </p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center">
            {[
              { label: "Best", value: stats?.bestWpm ?? account.bestWpm ?? 0 },
              { label: "Wins", value: stats?.wins ?? account.wins ?? 0 },
              { label: "Races", value: stats?.races ?? account.races ?? 0 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/8 bg-white/[0.03] px-2 py-2">
                <p className="font-brand text-xl font-bold leading-none text-white">{item.value}</p>
                <p className="mt-1 text-[8px] font-semibold uppercase tracking-[0.18em] text-white/40">{item.label}</p>
              </div>
            ))}
          </div>
          {stats && stats.races > 0 ? (
            <p className="mt-3 text-center text-[10px] font-semibold uppercase tracking-[0.18em] text-heat">
              World rank #{stats.rank}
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

      {/* local / fallback sign-in */}
      {dialog === "signin" ? (
        <div
          className="animate-fade fixed inset-0 z-[60] flex items-center justify-center bg-[#03040a]/85 p-4 backdrop-blur-md"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDialog(null);
          }}
        >
          <div className="panel-solid animate-pop w-full max-w-md rounded-3xl p-6 sm:p-7">
            <p className="kicker text-heat">Sign in</p>
            <h2 className="mt-2 font-brand text-4xl font-bold uppercase leading-[0.92] text-white">
              Lock in your <span className="text-heat">name</span>
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-white/55">
              {googleConfigured
                ? "Google sign in did not complete. You can still keep a permanent record with a local account."
                : "Google keys are not set on this deployment, so use a local account instead. It is permanent in this browser and it keeps your handle, your stats and your leaderboard spot."}
            </p>
            <label htmlFor="signin-name" className="mt-5 block text-[9px] font-semibold uppercase tracking-[0.26em] text-white/45">
              Racer name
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
              <p role="alert" className="mt-3 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs font-semibold text-rose-200">
                {error}
              </p>
            ) : null}
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row">
              <button type="button" onClick={() => void doLocalSignIn()} disabled={busy} className="btn btn-heat btn-block sm:flex-1">
                {busy ? "Saving..." : "Create account"}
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
