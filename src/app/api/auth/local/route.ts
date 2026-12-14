import { NextResponse } from "next/server";
import { createLocalAccount, createSessionCookie } from "@/lib/auth";
import { sanitizeName } from "@/lib/race-core";

export const dynamic = "force-dynamic";

/** Quick sign-in: a persistent local account when Google keys are not set. */
export async function POST(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    const raw = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const name = sanitizeName(raw.name, "");
    if (!name) {
      return NextResponse.json({ error: "Enter a racer name to sign in." }, { status: 400 });
    }
    const account = await createLocalAccount(name);
    const response = NextResponse.json({ account });
    response.cookies.set(createSessionCookie(account.id, request));
    return response;
  } catch (error) {
    console.error("[auth:local]", error);
    return NextResponse.json({ error: "Sign-in failed. Try again." }, { status: 500 });
  }
}
