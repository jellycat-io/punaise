import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { withContentSecurityPolicy } from './build/csp.ts';
import { requirePublisherInProduction } from './build/publisher.ts';
import { buildRevision } from './build/revision.ts';
import { version } from './package.json' with { type: 'json' };

/** Writes the Content-Security-Policy into the built index.html; the dev server runs without it. */
function contentSecurityPolicy(supabaseUrl: string | undefined): Plugin {
  return {
    name: 'punaise:csp',
    apply: 'build',
    transformIndexHtml(html) {
      if (!supabaseUrl) throw new Error('VITE_SUPABASE_URL must be set to build (see .env.example)');
      return withContentSecurityPolicy(html, supabaseUrl);
    },
  };
}

/** Fails a Vercel production build that lacks the legal notice's publisher. */
function publisherRequired(env: Record<string, string | undefined>): Plugin {
  return {
    name: 'punaise:publisher',
    apply: 'build',
    buildStart() {
      requirePublisherInProduction(env);
    },
  };
}

export default defineConfig(({ mode }) => {
  // loadEnv reads the .env files and the process environment's VITE_ variables alike.
  const env: Record<string, string | undefined> = {
    ...loadEnv(mode, process.cwd(), 'VITE_'),
    VERCEL_ENV: process.env.VERCEL_ENV,
  };
  return {
    plugins: [react(), tailwindcss(), contentSecurityPolicy(env.VITE_SUPABASE_URL), publisherRequired(env)],
    // Only the version and the build's commit reach the bundle, not the rest of package.json.
    define: {
      'import.meta.env.APP_VERSION': JSON.stringify(version),
      'import.meta.env.APP_REVISION': JSON.stringify(buildRevision()),
    },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      host: '127.0.0.1',
      port: 5199,
      strictPort: true,
      fs: { deny: ['.env', '.env.*', 'supabase/.env', '**/.git/**'] },
      // The GitHub App's routes run beside the MCP server (`bun run mcp`), as Vercel serves them
      // from the same origin as the site.
      proxy: { '/github/': { target: 'http://127.0.0.1:8787' } },
    },
  };
});
