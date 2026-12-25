# SAL-2 Staging bootstrap remediation

This change applies only to the existing Cloudflare Pages Preview artifact and the isolated Supabase project uCOUNCIL-staging.

## Changes
- Adds an anonymous sign-in button only to the Staging Pages host and Staging Supabase bundle.
- Corrects the Staging banner so it states that writes go to the isolated Staging database.
- Adds public.create_council_session as a SECURITY INVOKER RPC to create a draft session and selected specialist snapshots in one transaction.
- Adds the authenticated council-api/sessions Edge Function. It verifies the user JWT and calls the RPC with the same JWT so RLS is enforced.
- Does not use service_role, change RLS policies, add public access, or invoke the inference Worker.

## Deployment boundaries
- Apply the migration and deploy council-api only to uCOUNCIL-staging.
- Deploy the HTML only as a Pages Preview branch named staging.
- Do not update the Production Pages deployment, Production Worker, or Production Supabase project.
- The checked-in HTML uses placeholders for Staging URL, publishable key, and Preview Worker URL. Real values are injected only in the deployment artifact.

## Verification
- SQL smoke tests use the authenticated role and controlled JWT claims, and are rolled back.
- Edge Function authentication and RPC behavior are checked without running model inference.
- Pages Preview is checked for the correct Supabase URL, guest sign-in affordance, and corrected Staging warning.
## Model Registry and workspace bootstrap follow-up — 2026-12-26
- Both initial workspace creation and the new-workspace modal now call the existing authenticated `public.create_workspace(p_name)` RPC. This uses the canonical seed path for the Director, six specialists, specialty taxonomy/links, and default run profile instead of creating only six specialists through separate client writes.
- An empty model registry is a valid free-first state. The Preview UI now leaves `model_key` empty unless an enabled Cloudflare model is registered in that workspace; it no longer invents the key `cloudflare-gemma-4`.
- The Preview Worker now keeps an empty `model_key` empty in session settings. When no explicit model is selected, the Worker uses its configured default Cloudflare Workers AI model internally without requiring a registry row. This avoids persisting a synthetic registry key that would fail on the next turn.
- `worker.js` is included as the Staging deployment source. It reads the Supabase URL and publishable key only from Worker bindings; no credentials are embedded in the source.
- No model inference was executed during this correction. Chat streaming, persistence across consecutive turns, and attachment UI flows remain unverified until the free Workers AI quota and budget exposure are checked and a controlled inference test is explicitly run.
- Deployment scope: `council-inference-preview` and the Staging Pages Preview only. Production Pages, Worker, and Supabase remain unchanged.
