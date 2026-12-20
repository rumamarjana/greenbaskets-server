# Server application guidance

The root [AGENTS.md](../AGENTS.md) is authoritative. This file adds server-specific
guidance and must not contradict it.

## Application boundary and layering

- Keep Express application assembly and process startup at `src/app.ts` and
  `src/server.ts`, respectively.
- Place environment/configuration loading in `src/config/`, shared server utilities in
  `src/lib/`, and cross-cutting Express middleware in `src/middleware/`.
- Organize domain code under `src/modules/<module>/`. Keep routes, controllers, services,
  models, validation, and types separate, following the root layering rules.
- Modules own their persistence and expose explicit service interfaces for cross-module
  use; do not import another module's internal implementation.
- Keep provider ports and adapters module-scoped when needed and approved.

## Input, authority, and configuration

- Validate every external request input with Zod at the API boundary.
- Enforce authentication, authorization, and resource ownership in the service layer.
- Derive prices, roles, stock, and payment status from trusted server-side state.
- Read local values from `server/.env.example`; do not commit real `.env` files or use
  example values in production.
- Return stable errors through the shared error handling approach; never expose secrets
  or stack traces to clients.

## Tests

- Place unit, integration, and API/adapter contract tests in the matching subdirectories
  of `tests/`.
- Use isolated test data; never point tests at production databases.
- Use the scripts and tooling in the server package manifest once one is introduced;
  do not add dependencies or application code as part of a structure-only change.
