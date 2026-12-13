/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "1" only when started by `npm run preview` (local, development-only). */
  readonly VITE_DEV_PREVIEW?: string;
}
