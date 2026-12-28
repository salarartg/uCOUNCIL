# Staging Pages Preview deployment

This runbook deploys only the council-app Pages Preview, using the fixed staging branch. It does not deploy Workers, Supabase, or Production.

## Prerequisites

Use Node.js 20 or newer and install repository dependencies with npm ci.

Set these environment variables in your local shell or approved secret store. Never commit them or paste their values into GitHub, Notion, Linear, logs, or chat.

Required for artifact rendering and dry-run:
- STAGING_SUPABASE_URL: URL of the approved Staging Supabase project.
- STAGING_SUPABASE_PUBLISHABLE_KEY: the Staging Supabase publishable key.
- STAGING_WORKER_URL: the approved Preview Worker URL.

Additional variables for deployment:
- CLOUDFLARE_ACCOUNT_ID: 32-character account ID.
- CLOUDFLARE_API_TOKEN: a Cloudflare token scoped to read the Pages project and create Preview deployments / upload assets.
- STAGING_PREVIEW_DEPLOY_CONFIRMED=YES: second explicit guard required with --deploy.
- SOURCE_COMMIT_SHA or GITHUB_SHA is optional inside a Git checkout; required outside Git.

## Validate without publishing

    npm run deploy:staging-preview -- --dry-run

The dry-run renders HTML in memory, substitutes only the three runtime variables, computes the inline module SHA-256 after substitution, injects that hash into _headers, validates the Report-Only policy, and calculates Cloudflare's Pages BLAKE3 asset hash. It makes no Cloudflare API calls and creates no files. Runtime values, including the publishable key, are never printed.

## Publish Staging Preview explicitly

Only after reviewing the dry-run artifact and confirming publication is intended:

    STAGING_PREVIEW_DEPLOY_CONFIRMED=YES npm run deploy:staging-preview -- --deploy

The script preflights the Pages project (council-app, production branch main, known Pages domain), obtains a short-lived upload JWT, checks/uploads/registers the HTML asset using the documented BLAKE3 formula, and creates a deployment with the text manifest field plus a named _headers file part. It pins the deployment branch to staging and reports success only if Cloudflare confirms environment=preview, deploy=success, and the canonical Staging alias.

The tool has no Production or Worker deployment option. It refuses unapproved Supabase/Worker hosts, changed inline source structure/hash, enforcing CSP, or unresolved placeholders.

## Operational notes

- Pages REST Direct Upload requires _headers as a multipart file part with filename _headers; it is not a normal asset in the manifest. The manifest itself must be plain text.
- The tracked _headers contains a dynamic hash marker. Every run computes the hash against the exact runtime-substituted inline module. This handles publishable-key rotation without a stale CSP hash.
- No report-uri or report-to endpoint is configured. The policy remains Report-Only.
- The script is manual by default. CI runs synthetic deployment-plan tests only; CI does not publish Pages Preview.
