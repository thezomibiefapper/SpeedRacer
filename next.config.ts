import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow proxied preview and iframe hosts to load Next.js dev assets without 403 cross-origin blocks.
  allowedDevOrigins: [
    "**.run.app",
    "*.run.app",
    "**.googleusercontent.com",
    "*.googleusercontent.com",
    "aistudio.google.com",
    "**.aistudio.google.com",
  ],
  // Cloudflare Workers / Pages does not run the Node.js Sharp image optimizer natively.
  images: {
    unoptimized: true,
  },
  // Keep pg external so esbuild/OpenNext does not fail trying to bundle optional pg-native bindings.
  serverExternalPackages: ["pg"],
};

export default nextConfig;
