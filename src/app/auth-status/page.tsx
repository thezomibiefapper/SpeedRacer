import Link from "next/link";
import Logo from "@/components/Logo";

export const dynamic = "force-dynamic";

export default async function AuthStatus({
  searchParams,
}: {
  searchParams: Promise<{ state?: string; reason?: string }>;
}) {
  const { state, reason } = await searchParams;
  const failed = state === "error";

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#05060b] px-5 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(255,45,122,0.2),transparent_55%),radial-gradient(ellipse_at_85%_10%,rgba(34,229,255,0.16),transparent_55%)]" />
      <div className="panel-solid animate-pop relative w-full max-w-lg rounded-3xl p-7 text-center sm:p-10">
        <div className="flex justify-center">
          <Logo size="lg" />
        </div>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.14em] text-[#22d3ee]">
          {failed ? "Sign-in incomplete" : "Signed in"}
        </p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
          {failed ? "Could not finish sign-in" : "You are signed in"}
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-white/60">
          {failed
            ? reason ?? "Google sign-in did not complete. You can create a local driver profile from the home page."
            : "Your account is linked. Head back to pick a car and race."}
        </p>
        <div className="mt-7 flex flex-col justify-center gap-2.5 sm:flex-row">
          <Link href="/" className="btn btn-heat sm:px-7">
            Back to Home
          </Link>
          <Link href="/#leaderboard" className="btn btn-ghost sm:px-7">
            Leaderboard
          </Link>
        </div>
      </div>
    </main>
  );
}
