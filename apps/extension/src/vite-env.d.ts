/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origin of the StackScan web application; see `.env.example`. */
  readonly VITE_WEB_APP_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
