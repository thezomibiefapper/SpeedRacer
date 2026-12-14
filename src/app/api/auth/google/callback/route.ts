import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  createSessionCookie,
  decodeIdToken,
  exchangeGoogleCode,
  fetchGoogleProfile,
  googleConfig,
  readStateCookie,
  STATE_COOKIE,
  upsertGoogleAccount,
} from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const config = googleConfig(url.origin);
  const denied = (reason: string) =>
    NextResponse.redirect(new URL(`/auth-status?state=error&reason=${encodeURIComponent(reason)}`, url), 302);

  if (!config) return denied("Google sign-in is not configured.");
  if (url.searchParams.get("error")) return denied("Sign-in was cancelled.");

  const code = url.searchParams.get("code");
  if (!code) return denied("Missing authorisation code.");

  const store = await cookies();
  const stateData = readStateCookie(store.get(STATE_COOKIE)?.value);
  if (!stateData) return denied("Expired sign-in request. Try again.");

  const tokens = await exchangeGoogleCode(config, code, stateData.verifier);
  if (!tokens?.access_token && !tokens?.id_token) return denied("Google rejected the authorisation code.");

  let profile: { sub: string; email?: string; name?: string; picture?: string } | null = null;
  if (tokens.access_token) {
    profile = await fetchGoogleProfile(tokens.access_token);
  }
  if (!profile && tokens.id_token) {
    const decoded = decodeIdToken(tokens.id_token);
    if (decoded?.sub) {
      profile = { sub: decoded.sub, email: decoded.email, name: decoded.name, picture: decoded.picture };
    }
  }
  if (!profile) return denied("Could not read your Google profile.");

  const account = await upsertGoogleAccount(profile);
  const response = NextResponse.redirect(new URL(stateData.returnTo || "/", url), 302);
  response.cookies.set(createSessionCookie(account.id, request));
  response.cookies.delete(STATE_COOKIE);
  return response;
}
