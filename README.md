# uCOUNCIL

uCOUNCIL is a multidisciplinary AI research and deliberation platform.

## Architecture

- **Cloudflare Pages**: web application.
- **Cloudflare Workers**: API, inference orchestration, and model adapter boundary.
- **Supabase**: authentication and application data.
- **Solana**: optional public Web3/community layer, introduced only after explicit approval.

Private conversations, user files, credentials, and cognitive profiles remain off-chain.

## Repository status

This repository is the canonical source-control and documentation record. For the current Staging Preview only, the approved operational source artifacts are `deployments/staging-preview/index.html` and `deployments/staging-preview/worker.js` until the SAL-2 and SAL-3 gates close. The `apps/web/` and `apps/worker/` packages remain separate Foundation scaffolds and do not generate the deployed Staging application. Staging uses its own verified Supabase project; Production remains a separate, unchanged environment.

The current deployed Council implementation was observed to use one executable model with role prompting. This repository does not claim independent multi-model execution or external retrieval.

## Development

Requirements: Node.js 20+ and npm 10+.

```bash
npm install
npm run dev:web
```

For the Worker:

```bash
npm run dev:worker
```

Copy `.env.example` to `.env.local` for local web configuration. Use Cloudflare's local `.dev.vars` for Worker secrets. Never commit credentials or production values.

## Safety gates

- Do not connect this project to the shared production Supabase database for authenticated CRUD testing.
- SAL-2 (isolated staging database) and SAL-3 (staging acceptance/regression) are prerequisite engineering gates.
- Do not deploy to existing Cloudflare production resources without explicit Owner authorization.
- Do not add tokens, treasury, or real-fund functionality without a separate approval.

## Current implementation

The repository currently contains two distinct implementation tracks:

1. **Foundation scaffold** — `apps/web/` (React/Vite) and `apps/worker/` (TypeScript Worker). These are the intended foundation architecture, but remain minimal scaffolds; their local dev/build commands do not reproduce the deployed Staging application.
2. **Staging Preview bundle** — `deployments/staging-preview/index.html` and `deployments/staging-preview/worker.js`. These are the actual standalone UI and Worker source artifacts currently used by the Staging Preview environment. They are not generated from the foundation scaffold.

Consequently, `npm run build` and `npm run typecheck` validate the foundation packages only; they are not a complete build or acceptance test of the deployed Staging application. `apps/worker/wrangler.toml` also points to the local scaffold at `apps/worker/src/index.ts`, not to the Preview Worker artifact.

The Staging bundle currently implements a single-model, role-conditioned Council interaction flow and Staging Supabase integration. The real model-inference path has not passed live acceptance and remains gated on Owner verification of Cloudflare plan and quota. External retrieval, independent multi-model execution, Solana, token, treasury, and payment features are not represented as implemented.

## Approved interim Staging operating baseline — 2026-12-26

The Owner approved the temporary stabilization path:

- The two files in `deployments/staging-preview/` remain the sole operational source artifacts for the existing Staging Preview through the SAL-2 and SAL-3 gates.
- `apps/web/` and `apps/worker/` remain separate foundation scaffolds. Their development, typecheck and build commands must be labelled as foundation-only and must not be presented as a build of the deployed Staging application.
- CI validates the Staging Worker and UI regression artifacts separately from Foundation TypeScript checks and the Foundation Vite build.
- No source migration, shared build pipeline, artifact replacement, production deployment, or live inference is included in this interim decision. A later consolidation requires a separate proposal and approval after the acceptance gates.

This decision stabilizes the current Preview workflow; it does not declare the two implementation tracks equivalent or the foundation scaffolds production-ready.
