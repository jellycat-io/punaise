import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { withContentSecurityPolicy } from './build/csp.ts';
import { requirePublisherInProduction } from './build/publisher.ts';
import { docModule } from './build/docs.ts';
import { buildRevision } from './build/revision.ts';
import { BUILT_PAGES, withSocialTags } from './build/social.ts';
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

/**
 * Writes the landing page's title and preview tags into index.html, and emits the French landing
 * page, the docs pages' heads and the plain pages for every other path (build/social.ts), which vercel.json serves: link
 * previews read the HTML, not the script.
 */
function socialPreview(): Plugin {
  return {
    name: 'punaise:social',
    transformIndexHtml: (html) => withSocialTags(html, 'en'),
    // After Vite's own HTML step, which emits the finished index.html.
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const index = bundle['index.html'];
        if (index?.type !== 'asset') throw new Error('no built index.html to write the other pages from');
        for (const { file, locale, page } of BUILT_PAGES)
          this.emitFile({ type: 'asset', fileName: file, source: withSocialTags(String(index.source), locale, page) });
      },
    },
  };
}

/** Renders a docs page's markdown at build time: a `.md` import is its title, description and HTML. */
function docsMarkdown(): Plugin {
  return {
    name: 'punaise:docs',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\?.*$/, '').endsWith('.md')) return null;
      return { code: docModule(code), map: null };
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
    plugins: [
      react(),
      tailwindcss(),
      docsMarkdown(),
      contentSecurityPolicy(env.VITE_SUPABASE_URL),
      socialPreview(),
      publisherRequired(env),
    ],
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
