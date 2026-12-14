import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/#garage`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/#modes`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/#leaderboard`, changeFrequency: "hourly", priority: 0.8 },
  ];
}
