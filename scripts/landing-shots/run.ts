// `bun run landing:shots`: seeds a made-up board per language on the local stack, has Playwright
// capture it, moves the images into public/landing/ and the link previews into public/social/ only
// if every capture passed, then removes what it seeded, whether the capture passed or not.
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { OUT, SEEDED, SIZES, SOCIAL, STAGED } from './paths.ts';
import { seed, unseed } from './seed.ts';

await unseed();
let code = 1;
try {
  const boards = [await seed('en'), await seed('fr')];
  rmSync(STAGED, { recursive: true, force: true });
  mkdirSync(STAGED, { recursive: true });
  writeFileSync(SEEDED, JSON.stringify(boards));
  const capture = Bun.spawn(
    ['node_modules/.bin/playwright', 'test', '-c', 'scripts/landing-shots/playwright.config.ts'],
    { stdio: ['inherit', 'inherit', 'inherit'] },
  );
  code = await capture.exited;
  if (code === 0) {
    // The crop sizes the page reserves, per language, then the images themselves.
    const sizes = Object.fromEntries(
      (['en', 'fr'] as const).map((locale) => [
        locale,
        JSON.parse(readFileSync(`${STAGED}/sizes-${locale}.json`, 'utf8')),
      ]),
    );
    writeFileSync(SIZES, `${JSON.stringify(sizes, null, 2)}\n`);
    rmSync(OUT, { recursive: true, force: true });
    mkdirSync(OUT, { recursive: true });
    for (const file of readdirSync(STAGED).filter((f) => f.endsWith('.webp')))
      renameSync(`${STAGED}/${file}`, `${OUT}/${file}`);
    rmSync(SOCIAL, { recursive: true, force: true });
    mkdirSync(SOCIAL, { recursive: true });
    for (const file of readdirSync(STAGED).filter((f) => f.startsWith('og-') && f.endsWith('.png')))
      renameSync(`${STAGED}/${file}`, `${SOCIAL}/${file}`);
  }
} finally {
  await unseed();
}
process.exit(code);
