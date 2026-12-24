# uCOUNCIL Architecture

**Status:** Proposed baseline for Owner review  
**Change class:** E — architecture proposal; no infrastructure changes are authorized by this document.

## System boundaries

1. **Web client — Cloudflare Pages**
   - React + TypeScript + Vite.
   - Presentation and client-side interaction only.
   - Public environment variables only; never embed server secrets.

2. **API and orchestration — Cloudflare Workers**
   - TypeScript API boundary.
   - Authentication and authorization must be verified server-side.
   - Model adapters are isolated behind an explicit interface.
   - Provider credentials remain in Worker secrets.
   - No claim of multi-model execution until independently implemented and tested.

3. **Identity and application data — Supabase**
   - Auth and relational application data.
   - RLS is a mandatory security boundary.
   - Staging must use a separate Supabase project before authenticated integration tests.
   - The existing staging deployment currently shares the main Supabase project; it is not a safe test environment.

4. **Public community layer — Solana (optional)**
   - Separate, opt-in public layer.
   - Private conversations, files, credentials, and cognitive profiles must never be written on-chain.
   - Token, treasury, or real-fund functionality requires separate approval.

## Initial request flow

Browser → Pages application → Worker API → verified identity/data boundary → selected model adapter.

The initial scaffold intentionally does not implement this flow. Each integration is gated by SAL-2/SAL-3 and Owner review.

## Engineering gates

- **SAL-2:** establish and verify isolated staging data resources.
- **SAL-3:** define and pass staging acceptance and regression tests.
- Audit Supabase RLS and Storage policies before authenticated data access.
- Restrict CORS to approved application origins before enabling browser API access.
- Keep production and staging Worker bindings separate.

## Non-goals for this scaffold

- No production resource mutation.
- No authenticated CRUD against the shared database.
- No token, treasury, or payments.
- No external retrieval claim.
- No six-independent-model execution claim.
