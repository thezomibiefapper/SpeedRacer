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
        <p className="kicker mt-6 text-ice">{failed ? "Sign-in incomplete" : "Signed in"}</p>
        <h1 className="mt-2 font-brand text-4xl font-bold uppercase leading-[0.92] text-white sm:text-5xl">
          {failed ? "We could not reach " : "Welcome to "}
          <span className="text-heat">the grid</span>
        </h1>
        <p className="mx-auto mt-4 max-w-sm text-sm leading-relaxed text-white/55">
          {failed
            ? reason ??
              "Google did not complete the handoff. If the keys are not set on this deployment, use the local sign in from the home page."
            : "Your account is linked to the permanent leaderboard. Head to the garage and take a run."}
        </p>
        <div className="mt-7 flex flex-col justify-center gap-2.5 sm:flex-row">
          <Link href="/" className="btn btn-heat sm:px-8">
            Back to the garage
          </Link>
          <Link href="/#leaderboard" className="btn btn-ghost sm:px-8">
            Leaderboard
          </Link>
        </div>
      </div>
    </main>
  );
}
