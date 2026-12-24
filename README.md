# uCOUNCIL

uCOUNCIL is a multidisciplinary AI research and deliberation platform.

## Architecture

- **Cloudflare Pages**: web application.
- **Cloudflare Workers**: API, inference orchestration, and model adapter boundary.
- **Supabase**: authentication and application data.
- **Solana**: optional public Web3/community layer, introduced only after explicit approval.

Private conversations, user files, credentials, and cognitive profiles remain off-chain.

## Repository status

This repository is the greenfield source of truth. Existing Cloudflare deployments and the existing Supabase project are reference systems only until their environments are isolated and changes are explicitly approved.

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

Initial scaffold only. Authentication, persistence, model inference, file handling, external retrieval, and Solana integration are not implemented in this codebase yet.
