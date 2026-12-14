/**
 * Resolve a valid public site URL without ever throwing `Invalid URL` during
 * static metadata evaluation or Cloudflare Pages / Workers builds.
 */
export function getSiteUrl(fallbackOrigin?: string): string {
  const candidates = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.CF_PAGES_URL,
    fallbackOrigin,
    "http://localhost:3000",
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = raw.trim().replace(/\/+$/, "");
    if (!trimmed) continue;
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(withProtocol);
      return parsed.origin;
    } catch {
      // try next candidate
    }
  }

  return "http://localhost:3000";
}
