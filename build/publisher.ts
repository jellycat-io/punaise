// The publisher's identity reaches the legal pages through build-time variables, so it stays out
// of the public repository. A production build without every one of them fails.

/** The variables `src/features/legal/publisher.ts` reads, each required in production. */
export const PUBLISHER_ENV = [
  'VITE_PUBLISHER_NAME',
  'VITE_PUBLISHER_STATUS',
  'VITE_PUBLISHER_ADDRESS',
  'VITE_PUBLISHER_EMAIL',
  'VITE_PUBLISHER_PHONE',
  'VITE_PUBLICATION_DIRECTOR',
] as const;

/** The publisher variables that are unset or blank. */
export function missingPublisherEnv(env: Record<string, string | undefined>): string[] {
  return PUBLISHER_ENV.filter((key) => !env[key]?.trim());
}

/** Throws when a Vercel production build lacks any publisher variable; other builds show blanks. */
export function requirePublisherInProduction(env: Record<string, string | undefined>): void {
  if (env.VERCEL_ENV !== 'production') return;
  const missing = missingPublisherEnv(env);
  if (missing.length) {
    throw new Error(`a production build needs the legal notice's publisher: set ${missing.join(', ')}`);
  }
}
