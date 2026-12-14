import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { clearSessionCookie, SESSION_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  const store = await cookies();
  const response = NextResponse.json({ ok: true });
  const cookie = clearSessionCookie();
  store.delete(SESSION_COOKIE);
  response.cookies.set({ ...cookie, value: "", maxAge: 0 });
  return response;
}
