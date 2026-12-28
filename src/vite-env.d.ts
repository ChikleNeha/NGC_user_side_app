/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL: string;
  readonly VITE_TTS_PROVIDER: 'dev' | 'prod';
  readonly VITE_USE_MOCKS: 'true' | 'false';
  /** Build-time feature flags; all off until the backend contract is published. */
  readonly VITE_FEATURE_UPLOADS?: 'true';
  readonly VITE_FEATURE_HISTORY?: 'true';
  readonly VITE_FEATURE_FEEDBACK?: 'true';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
