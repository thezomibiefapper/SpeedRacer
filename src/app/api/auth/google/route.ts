import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createState, googleAuthUrl, googleConfig, sessionCookie, STATE_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawReturn = url.searchParams.get("returnTo") ?? "/";
  // Only allow same-origin relative paths.
  const returnTo = rawReturn.startsWith("/") && !rawReturn.startsWith("//") ? rawReturn : "/";
  const config = googleConfig(url.origin);

  if (!config) {
    return NextResponse.json(
      {
        configured: false,
        error:
          "Google sign-in is not configured on this deployment. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then restart.",
      },
      { status: 501 },
    );
  }

  const { state, challenge, cookieValue } = createState(returnTo);
  const store = await cookies();
  store.set(sessionCookie(STATE_COOKIE, cookieValue, 600, request));
  return NextResponse.redirect(googleAuthUrl(config, state, challenge), 302);
}
