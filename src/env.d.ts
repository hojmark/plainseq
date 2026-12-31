/** Short id of the commit the frontend was built from. */
declare const __COMMIT__: string;

declare module "virtual:third-party-notices" {
  const text: string;
  export default text;
}

interface ImportMetaEnv {
  /** Set by the release workflow. */
  readonly VITE_RELEASE?: string;
  /** `owner/name` on GitHub, set by the release workflow. */
  readonly VITE_REPOSITORY?: string;
}
