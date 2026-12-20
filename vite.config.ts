import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { withContentSecurityPolicy } from './build/csp.ts';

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

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL ?? process.env.VITE_SUPABASE_URL),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    port: 5199,
    strictPort: true,
    fs: { deny: ['.env', '.env.*', 'supabase/.env', '**/.git/**'] },
  },
}));
