import Link from "next/link";

export default function NotFound() {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-[#05060b] px-5 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_20%_0%,rgba(255,45,122,0.2),transparent_55%),radial-gradient(ellipse_at_85%_10%,rgba(34,229,255,0.16),transparent_55%),linear-gradient(180deg,#070812_0%,#05060b_70%)]" />
      <div className="diag-lines pointer-events-none absolute inset-0 opacity-40" />
      <div className="panel-solid animate-pop relative w-full max-w-lg rounded-3xl p-7 text-center sm:p-10">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#ff2e5b]">404</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-[-0.03em] text-white sm:text-4xl">
          Page not found
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-white/60">
          This link does not point to an active page or race room.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-2.5 sm:flex-row">
          <Link href="/" className="btn btn-heat sm:px-7">
            Back to Home
          </Link>
          <Link href="/#modes" className="btn btn-ghost sm:px-7">
            Race Modes
          </Link>
        </div>
      </div>
    </main>
  );
}
