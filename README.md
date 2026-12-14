# SpeedRacer

3D neon typing racer built with Next.js 16, Three.js, Drizzle ORM, and PostgreSQL, configured for Cloudflare deployment via `@opennextjs/cloudflare`.

## Deploying to Cloudflare

Next.js 16 apps deploy to Cloudflare using **`@opennextjs/cloudflare`** (replacing the deprecated `@cloudflare/next-on-pages` adapter) with `wrangler.jsonc` and `nodejs_compat`.

### 1. Cloudflare Dashboard (Git integration)
Create a **Workers & Pages → Workers** project connected to your repository (Cloudflare's unified Workers + Static Assets platform handles Next.js 16 SSR, API routes, and static files):

- **Build command:** `npm run cf:build`
- **Deploy command:** `npx opennextjs-cloudflare deploy`

### 2. CLI deployment
```bash
npm install
npm run deploy
```

### 3. Environment variables
Configure these in **Cloudflare Dashboard → Settings → Variables and Secrets** (see `.env.example`):

- `DATABASE_URL` — PostgreSQL connection string (Neon, Supabase, etc.) or bind a **Cloudflare Hyperdrive** instance named `HYPERDRIVE` in `wrangler.jsonc`
- `SESSION_SECRET` — Random secret string for signing session cookies
- `NEXT_PUBLIC_SITE_URL` — Deployed public URL (e.g. `https://speedracer.workers.dev`)
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET` *(optional)* — Enables Google OAuth sign-in
