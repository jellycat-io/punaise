/** Written in by vite.config.ts's `define`: the version from package.json and the build's commit. */
interface ImportMetaEnv {
  readonly APP_VERSION: string;
  /**
   * Short sha, `<sha>-dev` for a tree with uncommitted changes, null when unknown. The dev server
   * reads it once at start, so it does not follow edits made while it runs.
   */
  readonly APP_REVISION: string | null;
}
