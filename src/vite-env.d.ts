/** Written in by vite.config.ts's `define`: the version from package.json and the build's commit. */
interface ImportMetaEnv {
  readonly APP_VERSION: string;
  /**
   * Short sha, `<sha>-dev` for a tree with uncommitted changes, null when unknown. The dev server
   * reads it once at start, so it does not follow edits made while it runs.
   */
  readonly APP_REVISION: string | null;
  /** The GitHub App's URL name; the GitHub App settings say it is not set up without it. */
  readonly VITE_GITHUB_APP_SLUG?: string;
  /** The publisher's identity for the legal pages (build/publisher.ts), unset outside production. */
  readonly VITE_PUBLISHER_NAME?: string;
  readonly VITE_PUBLISHER_STATUS?: string;
  readonly VITE_PUBLISHER_ADDRESS?: string;
  readonly VITE_PUBLISHER_EMAIL?: string;
  readonly VITE_PUBLISHER_PHONE?: string;
  readonly VITE_PUBLICATION_DIRECTOR?: string;
}

/** A docs page's markdown, rendered at build time by vite.config.ts (build/docs.ts). */
declare module '*.md' {
  const doc: { title: string; description: string; html: string };
  export default doc;
}
