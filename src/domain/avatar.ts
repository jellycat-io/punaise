// The header's avatar: the GitHub picture when the URL is GitHub's avatar host, initials otherwise.
// The URL comes from sign-in metadata, so it is checked before it reaches an <img>; the page
// policy allows that one host too (build/csp.ts).

export const AVATAR_ORIGIN = 'https://avatars.githubusercontent.com';

/** The URL if it is an https address on GitHub's avatar host with no port or credentials, else null. */
export function githubAvatar(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.origin === AVATAR_ORIGIN && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}

/** Up to two initials from a display name, or null when it has no letter or digit. */
export function initials(name: string): string | null {
  const words = name.normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  // The first code point, not the first UTF-16 unit, so a letter outside the BMP stays whole.
  const letters = (words.length > 1 ? [words[0], words.at(-1)] : words.slice(0, 1)).map((w) =>
    [...w!][0]!.toUpperCase(),
  );
  return letters.length ? letters.join('') : null;
}
