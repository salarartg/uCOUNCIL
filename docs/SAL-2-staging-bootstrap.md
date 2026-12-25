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