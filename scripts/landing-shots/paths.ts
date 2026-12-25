// Where the landing screenshots' run keeps its state, shared by the seed's runner (bun) and the
// capture (Playwright, on node), so neither imports the other.

/** The seeded boards, written by run.ts and read by the capture. */
export const SEEDED = '.cache/landing-shots/seeded.json';

/** The capture writes here; run.ts moves the files into OUT only once every capture has passed. */
export const STAGED = '.cache/landing-shots/out';
export const OUT = 'public/landing';
/** The link previews' images, `og-<locale>.png`, named by build/social.ts. */
export const SOCIAL = 'public/social';

/** Each shot's size per language, which the page reads to reserve its room. */
export const SIZES = 'src/features/landing/shots.json';

/** The installation's account, which marks what the seed reported to the GitHub ingest. */
export const SHOTS_ACCOUNT = 'landing-shots';
