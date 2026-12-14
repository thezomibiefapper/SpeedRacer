import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { eq, sql } from "drizzle-orm";
import { isDatabaseConfigured, withDb } from "@/db";
import { accounts } from "@/db/schema";
import {
  memCreateLocalAccount,
  memFindAccountByHandle,
  memReadAccount,
  memUpsertGoogleAccount,
  type MemoryAccount,
} from "./memory-store";
import { sanitizeName } from "./race-core";
import { getSiteUrl } from "./site-url";

export const SESSION_COOKIE = "sr_session";
export const STATE_COOKIE = "sr_oauth";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 60; // 60 days

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

export type SessionAccount = {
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

export function googleConfig(requestOrigin?: string): { clientId: string; clientSecret: string; redirect: string } | null {
  const clientId = process.env.GOOGLE_CLIENT_ID ?? process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  const origin = getSiteUrl(requestOrigin);
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret, redirect: `${origin}/api/auth/google/callback` };
}

function secret(): string {
  return process.env.SESSION_SECRET || `speedracer-dev-secret:${process.env.DATABASE_URL?.slice(-24) ?? "fallback"}`;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function encodeSession(accountId: number): string {
  const payload = Buffer.from(JSON.stringify({ a: accountId, e: Date.now() + SESSION_TTL_MS })).toString(
    "base64url",
  );
  return `${payload}.${sign(payload)}`;
}

function decodeSession(token: string | undefined): number | null {
  if (!token) return null;
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as { a?: number; e?: number };
    if (typeof data.a !== "number" || typeof data.e !== "number" || data.e < Date.now()) return null;
    return data.a;
  } catch {
    return null;
  }
}

function randomHandle(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(6);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return `racer-${out}`;
}

function toSession(row: typeof accounts.$inferSelect | MemoryAccount): SessionAccount {
  return {
    id: row.id,
    handle: row.handle,
    provider: row.provider === "google" ? "google" : "local",
    displayName: row.displayName,
    avatarUrl: row.avatarUrl,
    email: row.email,
    bestWpm: row.bestWpm,
    bestAccuracy: row.bestAccuracy,
    races: row.races,
    wins: row.wins,
  };
}

/** Current signed-in account, or null. Never throws. */
export async function readSessionAccount(): Promise<SessionAccount | null> {
  try {
    const store = await cookies();
    const accountId = decodeSession(store.get(SESSION_COOKIE)?.value);
    if (accountId === null) return null;
    if (!isDatabaseConfigured()) {
      const mem = memReadAccount(accountId);
      return mem ? toSession(mem) : null;
    }
    return await withDb(async (db) => {
      const [row] = await db.select().from(accounts).where(eq(accounts.id, accountId)).limit(1);
      return row ? toSession(row) : null;
    });
  } catch (error) {
    console.error("[auth:session]", error);
    return null;
  }
}

export function isHttpsRequest(request?: Request): boolean {
  if (!request) return process.env.NODE_ENV === "production";
  const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return true;
  if (proto === "http") return false;
  return request.url.startsWith("https://") || process.env.NODE_ENV === "production";
}

export function sessionCookie(name: string, value: string, maxAgeSeconds: number, request?: Request) {
  const https = isHttpsRequest(request);
  return {
    name,
    value,
    maxAge: maxAgeSeconds,
    httpOnly: true,
    sameSite: (https ? "none" : "lax") as "none" | "lax",
    secure: https,
    path: "/",
  };
}

export function createSessionCookie(accountId: number, request?: Request) {
  return sessionCookie(SESSION_COOKIE, encodeSession(accountId), SESSION_TTL_MS / 1000, request);
}

export function clearSessionCookie(request?: Request) {
  return { ...sessionCookie(SESSION_COOKIE, "", 0, request), maxAge: 0, expires: new Date(0) };
}

/** Create-or-update an account from a Google profile. */
export async function upsertGoogleAccount(profile: {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
}): Promise<SessionAccount> {
  if (!isDatabaseConfigured()) {
    return toSession(memUpsertGoogleAccount(profile));
  }
  const displayName = sanitizeName(profile.name ?? "", "Racer");
  return withDb(async (db) => {
    const [found] = await db
      .select()
      .from(accounts)
      .where(sql`${accounts.provider} = 'google' and ${accounts.sub} = ${profile.sub}`)
      .limit(1);

    if (found) {
      const [updated] = await db
        .update(accounts)
        .set({
          displayName,
          email: profile.email ?? found.email,
          avatarUrl: profile.picture ?? found.avatarUrl,
          lastLoginAt: new Date(),
        })
        .where(eq(accounts.id, found.id))
        .returning();
      return toSession(updated ?? found);
    }

    // Handle must stay unique: start from the display name, fall back to random.
    const base =
      displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 18) || "racer";
    let handle = base;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const clash = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.handle, handle)).limit(1);
      if (clash.length === 0) break;
      handle = `${base}${attempt + 1}`;
      if (attempt === 5) handle = randomHandle();
    }

    const [created] = await db
      .insert(accounts)
      .values({
        handle,
        provider: "google",
        sub: profile.sub,
        email: profile.email ?? null,
        displayName,
        avatarUrl: profile.picture ?? null,
        lastLoginAt: new Date(),
      })
      .returning();
    return toSession(created);
  });
}

/** Local (no-OAuth) account used when Google keys are not configured. */
export async function createLocalAccount(nameInput: string): Promise<SessionAccount> {
  if (!isDatabaseConfigured()) {
    return toSession(memCreateLocalAccount(nameInput));
  }
  const displayName = sanitizeName(nameInput, "Racer");
  return withDb(async (db) => {
    let handle =
      displayName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "")
        .slice(0, 18) || "racer";
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const clash = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.handle, handle)).limit(1);
      if (clash.length === 0) break;
      handle = `${(displayName.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 14) || "racer")}${attempt + 1}`;
      if (attempt === 7) handle = randomHandle();
    }
    const [created] = await db
      .insert(accounts)
      .values({ handle, provider: "local", displayName, lastLoginAt: new Date() })
      .returning();
    return toSession(created);
  });
}

export async function findAccountByHandle(handle: string): Promise<SessionAccount | null> {
  if (!isDatabaseConfigured()) {
    const mem = memFindAccountByHandle(handle);
    return mem ? toSession(mem) : null;
  }
  return withDb(async (db) => {
    const [row] = await db.select().from(accounts).where(eq(accounts.handle, handle)).limit(1);
    return row ? toSession(row) : null;
  });
}

// ── OAuth helpers ───────────────────────────────────────────────────────────
export function createState(returnTo: string): {
  state: string;
  verifier: string;
  challenge: string;
  cookieValue: string;
} {
  const state = randomBytes(16).toString("hex");
  // PKCE S256 (RFC 7636): SHA-256 hash of the verifier, base64url encoded.
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const payload = Buffer.from(JSON.stringify({ s: state, v: verifier, r: returnTo, t: Date.now() })).toString(
    "base64url",
  );
  return { state, verifier, challenge, cookieValue: `${payload}.${sign(payload)}` };
}

export function readStateCookie(cookieValue: string | undefined): { verifier: string; returnTo: string } | null {
  if (!cookieValue) return null;
  const [payload, signature] = cookieValue.split(".");
  if (!payload || !signature) return null;
  const expected = sign(payload);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as {
      v?: string;
      r?: string;
      t?: number;
    };
    if (!data.v || typeof data.t !== "number" || Date.now() - data.t > 10 * 60 * 1000) return null;
    return { verifier: data.v, returnTo: typeof data.r === "string" ? data.r : "/" };
  } catch {
    return null;
  }
}

export function googleAuthUrl(config: { clientId: string; redirect: string }, state: string, challenge: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirect,
    response_type: "code",
    scope: "openid email profile",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    access_type: "online",
    prompt: "select_account",
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

export async function exchangeGoogleCode(
  config: { clientId: string; clientSecret: string; redirect: string },
  code: string,
  verifier: string,
): Promise<{ access_token?: string; id_token?: string } | null> {
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: config.redirect,
      code_verifier: verifier,
    });
    const response = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      cache: "no-store",
    });
    if (!response.ok) {
      console.error("[auth:google:token]", response.status, (await response.text()).slice(0, 240));
      return null;
    }
    return (await response.json()) as { access_token?: string; id_token?: string };
  } catch (error) {
    console.error("[auth:google:token]", error);
    return null;
  }
}

export async function fetchGoogleProfile(accessToken: string): Promise<{
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
} | null> {
  try {
    const response = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { sub?: string; email?: string; name?: string; picture?: string };
    if (!data.sub) return null;
    return { sub: data.sub, email: data.email, name: data.name, picture: data.picture };
  } catch (error) {
    console.error("[auth:google:userinfo]", error);
    return null;
  }
}

/** Decode an id_token payload without verifying (we already hold the access token). */
export function decodeIdToken(idToken: string): { sub?: string; email?: string; name?: string; picture?: string } | null {
  try {
    const parts = idToken.split(".");
    if (parts.length < 2) return null;
    return JSON.parse(Buffer.from(parts[1], "base64url").toString()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };
  } catch {
    return null;
  }
}
