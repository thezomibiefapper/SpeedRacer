import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = getSiteUrl();
  return [
    { url: `${base}/`, changeFrequency: "daily", priority: 1 },
    { url: `${base}/#garage`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/#modes`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${base}/#leaderboard`, changeFrequency: "hourly", priority: 0.8 },
  ];
}
