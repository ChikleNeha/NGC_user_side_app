# API contract

This folder is where the backend contract lives once it is publishable.

- The backend publishes OpenAPI 3.1 at `/v1/openapi.json` (backend spec §12.1).
- No OpenAPI file was available in Phase 1. `src/lib/api/types.ts` therefore holds
  temporary hand-written types from the backend spec.
- When `/v1/openapi.json` is available, save it as `api/openapi.json` and run:

  ```sh
  npm run api:generate
  ```

  This writes `src/lib/api/schema.d.ts` with `openapi-typescript`. Keep the
  hand-written aliases in `src/lib/api/types.ts` only where they add meaning
  (`Language`, `PublicId`, error helpers) and switch request/response types to
  the generated `components['schemas']` types.

Do not add endpoints, fields, statuses or data here that the backend does not
publish. Record anything unverified in `progress.md`.
