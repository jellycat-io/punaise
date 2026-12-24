// The visitor's download at `/`: the entry and the landing page's chunk, with everything they
// import statically. Built here, in memory, from the project's own Vite config.
import { expect, test } from 'bun:test';
import { gzipSync } from 'bun';
import { build, type Rolldown } from 'vite';

type Chunk = Rolldown.OutputChunk;

// React and React DOM are 68 kB of it; the shadcn Button (Base UI, tailwind-merge) about 19.
const BUDGET = 100 * 1024;

async function chunks(): Promise<Chunk[]> {
  // bun test sets NODE_ENV to test, which would build React's development copy.
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const result = await build({ logLevel: 'silent', build: { write: false } }).finally(() => {
    if (nodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = nodeEnv;
  });
  const outputs = (Array.isArray(result) ? result : [result]) as Rolldown.RolldownOutput[];
  return outputs.flatMap((o) => o.output).filter((c): c is Chunk => c.type === 'chunk');
}

/** A chunk and every chunk it imports statically, by file name. */
function closure(all: Chunk[], start: Chunk): Chunk[] {
  const byName = new Map(all.map((c) => [c.fileName, c]));
  const seen = new Map<string, Chunk>();
  const visit = (c: Chunk) => {
    if (seen.has(c.fileName)) return;
    seen.set(c.fileName, c);
    for (const name of c.imports) visit(byName.get(name)!);
  };
  visit(start);
  return [...seen.values()];
}

// The build needs the Supabase origin for its page policy (vite.config.ts); bun reads it from .env.
const buildable = !!process.env.VITE_SUPABASE_URL;
if (!buildable) console.warn('landing-bundle: skipped, VITE_SUPABASE_URL is not set (see .env.example)');

test.skipIf(!buildable)(
  'a visitor at / downloads no supabase-js and stays within the budget',
  async () => {
    const all = await chunks();
    const entry = all.find((c) => c.isEntry);
    const landing = all.find((c) => c.facadeModuleId?.endsWith('src/features/landing/landing.tsx'));
    expect(entry).toBeDefined();
    expect(landing).toBeDefined();
    const visitor = [
      ...new Map([...closure(all, entry!), ...closure(all, landing!)].map((c) => [c.fileName, c])).values(),
    ];
    const modules = visitor.flatMap((c) => c.moduleIds);
    expect(modules.filter((id) => id.includes('@supabase/'))).toEqual([]);
    expect(modules.filter((id) => id.includes('/src/features/board/') || id.includes('/src/db/'))).toEqual([]);
    const gzip = visitor.reduce((sum, c) => sum + gzipSync(c.code).length, 0);
    console.info(`visitor script: ${(gzip / 1024).toFixed(1)} kB gzip in ${visitor.length} chunks`);
    expect(gzip).toBeLessThanOrEqual(BUDGET);
  },
  60_000,
);
