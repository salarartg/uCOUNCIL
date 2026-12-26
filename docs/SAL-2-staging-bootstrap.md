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


## UI acceptance follow-up — 2026-12-26
- The deployed Staging Preview now labels the empty model selection explicitly in Persian and English: Worker default; no Model Registry entry required. The selected value remains the empty string, preserving Worker-side default selection without introducing a synthetic model key.
- Browser-based Staging test passed for anonymous guest sign-in followed by initial Workspace creation through the UI.
- The New Project modal was also exercised in the live UI. Both created workspaces were read back from Staging and contain 7 council members (1 Director + 6 specialists), 7 specialties, 6 specialty links, 1 run profile, and 0 model rows.
- Test workspaces retained as isolated Staging QA fixtures: `8af9fe09-4ea8-4e52-a789-2f179f9b35e5` (initial Workspace flow) and `750a9ce3-ce5e-4d53-bd4d-192590f7895b` (New Project modal flow). Their session count is 0.
- The attachment UI acceptance test selected a small text file, uploaded it to the private `council-attachments` bucket, and generated a signed URL through the UI attachment link. The browser intercepted the subsequent Preview Worker `/chat-turn-stream` request and returned a local test-only 503 before the Worker received it; therefore no inference was invoked.
- The test conversation was deleted through the UI. Read-back confirms 0 session rows, 0 session snapshots, 0 objects for that test session, and 0 total objects in the Staging attachment bucket.
- Staging now has 5 anonymous users in total. No credentials, access tokens, or signed URLs were recorded.
- Browser assertions confirmed the empty model default label in both Persian and English and saved `model_key=""` in local preferences.
- Previous Pages Preview deployment: `fdac5ed8-9b4f-4ed0-8f32-a848ad309ce9`, successful, with alias `staging.council-app-4c5.pages.dev`. Commit: `6901a325f75719d35ac9efcdf61d3f55ec7c75e9`.


## Chat retry and cancellation regression follow-up — 2026-12-26
- Fixed the Staging chat retry action to reuse the original `turn_id`. This preserves the Worker idempotency boundary and prevents a retry from inserting a second human message for the same turn.
- The Preview Worker now reuses only a complete assistant answer for a repeated turn. Incomplete/truncated prior assistant output is marked `superseded` before a retry, excluded from subsequent conversation context, and hidden by the Staging UI message loader.
- The Preview Worker re-checks `request.signal.aborted` after `AI.run` returns its stream and cancels the returned stream when the client disconnected during model stream initialization. The Workers AI binding call itself does not currently document an AbortSignal parameter; cancellation is applied to the returned readable stream.
- Added `tests/staging-preview-worker.test.mjs` and the `test:staging-preview` script. Synthetic local tests cover health without inference, retry idempotency and partial-output supersession, cancellation during stream initialization, and Staging inline-script syntax. The AI binding is stubbed; no live model call or Supabase request is made by these tests.
- CI now runs the Staging Preview regression suite alongside the existing typecheck and web build.
- Source-of-truth risk remains: `deployments/staging-preview/index.html` and `deployments/staging-preview/worker.js` are the actual tested Staging artifacts, while `apps/web/src/App.tsx` and `apps/worker/src/index.ts` remain foundation scaffolds. The regular Vite build does not rebuild the deployed Staging UI. This mismatch must be resolved as a separate source-organization task before treating the scaffold build as validation of the deployed application.
- Worker Preview Version 5 `e3b5071b-0db9-429a-8776-da8c9c0a4649` is active at 100% under deployment `be13e7db-b43d-4fdf-9df2-0059aac8a214`. Its retained bindings were verified after deployment. Health check returned HTTP 200 with `inference_on_health_check=false`; this did not invoke model inference.
- Pages Preview deployment `9a70dbdd-b9c4-4101-ab47-2e32ffc13871` completed successfully and now owns the alias `https://staging.council-app-4c5.pages.dev/`. The live alias returned HTTP 200. Its inline ES module syntax passed Node parsing; the live app contains the same-turn retry, superseded-message filtering, and explicit Worker-default model option. The deployed config points to Staging Supabase project `vbtdyttdydqhumcolcqn` and the Preview Worker host, contains no Production Supabase project ref, and has no un-replaced Staging placeholders.
- These deployment updates affect Preview only. Production Pages, Worker, and Supabase were not modified. No live Chat Stream inference was run. Real inference and Chat Stream persistence acceptance remain blocked until the Owner verifies the Workers AI account plan and remaining free Neurons allocation.


## Subsequent Staging hardening and acceptance review — 2026-12-26

- Preview Worker v7 `6a23a1a3-ccad-43a8-95f1-8dd48dc3468d` is active at 100% under deployment `741afe3f-18ff-4859-8713-a71b128bf556`. Health returned HTTP 200 and `inference_on_health_check=false`.
- Worker CORS is restricted to the canonical Pages Staging origin `https://staging.council-app-4c5.pages.dev`; the response includes `Vary: Origin`. A preflight from an unapproved origin does not receive a matching allow-origin value.
- Request bodies are read through a bounded stream with a 120,000-byte limit; the stream is cancelled when it exceeds the limit. This replaces unbounded `request.text()` buffering before validation.
- The synthetic regression suite now passes 8/8. `npm run typecheck`, `npm run build`, Worker syntax validation, and `git diff --check` pass. CI run #19 for PR head `57cad25f54fe55205e72e9aa55bec7273a56fa04` succeeded.
- Live browser responsive checks covered widths 320, 360, 390, 430, 768, 1024, 1280, and 1440 px in both Persian/RTL and English/LTR (16 combinations); no horizontal overflow was observed. Mobile sidebar open/backdrop behavior was checked in RTL. The settings modal was opened and cancelled without saving.
- Accessibility findings remain open: the settings modal lacks `role="dialog"` and `aria-modal="true"`; focus is not moved into the modal at open; Escape does not close it; history rename/delete buttons have symbol-only accessible names. These require a source-level fix and regression verification.
- The source/build mismatch is confirmed and quantified: the deploy bundle remains separate from the foundation scaffold. The Vite build and TypeScript checks do not constitute validation of the deployed UI or Preview Worker. No source-of-truth consolidation was made.
- No real message was submitted, no authenticated CRUD was performed in this follow-up, and no model inference was invoked. Plan/quota confirmation remains an Owner gate. Production Pages, Worker, and Supabase were not changed.
- SAL-2 remains In Progress; SAL-3 remains incomplete/Backlog. PR #1 remains open, Draft, and unmerged.


## Approved interim source-of-truth and CI boundary — 2026-12-26

The Owner selected option 1 (temporary Staging stabilization). Until SAL-2 and SAL-3 are closed:

- `deployments/staging-preview/index.html` and `deployments/staging-preview/worker.js` are the operational Staging source artifacts.
- `apps/web/` and `apps/worker/` remain independent Foundation scaffolds. `npm run build:foundation` and `npm run typecheck:foundation` explicitly label their scope.
- CI now separates Foundation TypeScript checks and Vite build from Staging Worker syntax validation and the 8-test synthetic Staging Preview suite.
- Existing `build` and `typecheck` aliases remain for compatibility and delegate to their explicit Foundation targets.
- No deployment artifact, Worker version, Pages deployment, Supabase resource, or Production service was changed by this documentation/CI update.
- A future consolidation is deferred until after the acceptance gates and must be proposed separately with behavior parity tests, rollback, and explicit Owner approval.

### Local verification for this CI boundary

- `npm run typecheck:foundation`: pass.
- `node --check deployments/staging-preview/worker.js`: pass.
- `npm run test:staging-preview`: 8/8 pass.
- `npm run build:foundation`: pass.
- `git diff --check`: pass.


## Staging modal and navigation accessibility remediation — 2026-12-26

- Added shared `activateAccessibleModal` behavior to the Settings, New Workspace, and New Project modal flows.
- Each modal now exposes `role="dialog"`, `aria-modal="true"`, and `aria-labelledby` tied to its heading. The close control receives a localized accessible name.
- Opening a modal moves focus to its first interactive control. Tab and Shift+Tab wrap within the modal. Escape closes it, removes its keyboard listener, and restores focus to the invoking control when it remains connected.
- History rename/delete controls now include localized names containing the conversation title. New Project and mobile navigation controls have descriptive localized names. The mobile menu also exposes `aria-controls` and updates `aria-expanded` and its label when toggled or dismissed.
- The synthetic Staging Preview suite now passes 9/9, including static regression assertions for dialog semantics, keyboard handling and accessible control labels.
- An isolated headless-browser harness exercised the modal helper: dialog role/aria-modal/title association, close label, initial focus, forward/reverse Tab wrapping, Escape dismissal, and focus restoration all passed. This harness tested the source helper in a separate blank browser context; it was not a test of a newly deployed Staging UI.
- Local verification passed: Foundation TypeScript checks, Staging Worker syntax check, 9/9 synthetic tests, Foundation Vite build, and `git diff --check`.
- GitHub Actions CI run #25 for head `cd4e86a059591f90486eb15eb9574902d51ddcf8` completed successfully. Foundation checks/build, Staging Worker syntax, and synthetic regression steps all passed.
- The HTML source update is committed to PR #1 only. No Pages Preview deployment, Worker deployment/version update, Supabase operation, CRUD, or inference was performed. Production remains unchanged.
- Remaining acceptance: verify the integrated modal behavior after an explicitly approved Staging Preview deployment; the deployed Staging UI still has the prior version until a Preview deployment is made. SAL-3 remains incomplete.


## Pages Preview deployment and integrated modal smoke test — 2026-12-26

- Published the accessibility-updated Staging HTML as a Pages Preview deployment only: `dae9a133-a15c-489f-8b83-bb5577f80842`.
- Deployment URL: `https://dae9a133.council-app-4c5.pages.dev`; the deployment completed with `latest_stage.status=success` and the canonical alias `https://staging.council-app-4c5.pages.dev`.
- The uploaded artifact was generated from the PR branch `deployments/staging-preview/index.html`, with the live Staging Supabase URL, publishable key and Preview Worker host reinjected from the current live Staging page. Validation confirmed Supabase ref `vbtdyttdydqhumcolcqn`, Preview Worker host `council-inference-preview.salarartg.workers.dev`, no unresolved placeholders, and no Production Supabase ref.
- Live UI snapshot after deployment showed localized accessible names for Project create, history Rename/Delete, and modal close controls.
- Integrated browser smoke tests on the live alias: opened the Settings modal, pressed Escape, and confirmed the dialog and close control disappeared; opened the New Project modal, pressed Escape, and confirmed it also closed. No Workspace was created and no setting was saved.
- The local synthetic regression suite remains 9/9; CI #25 passed for the accessibility code head and CI #26 passed for the subsequent documentation head.
- The helper's full focus trap (initial focus + Tab/Shift+Tab wrap + focus restoration) was previously tested in an isolated headless harness; direct integrated focus-trap verification against the live app remains a follow-up.
- This deployment affected Pages Preview `staging` only. Preview Worker v7 was not redeployed; Supabase resources, Production Pages/Worker/Supabase, and database contents were not changed. No model inference was invoked.
- SAL-2 remains In Progress. SAL-3 is still incomplete pending the remaining chat-stream, persistence, interruption, attachment and accessibility acceptance gates. PR #1 remains open, Draft and unmerged.


## Additional no-inference SAL-3 checks — 2026-12-26

### Live modal focus management
- On the canonical Staging UI, opened Settings and verified the dialog was exposed to the browser accessibility tree as a dialog.
- Shift+Tab from the close control wrapped to the last interactive control (Save settings). Tab from Save settings wrapped to the close control at the beginning.
- Escape closed the modal. The focused outline returned to the Settings button that invoked it.
- These checks were performed in the live Staging browser, not only in a helper harness. No setting was saved.

### Bilingual UI smoke test
- Switched the live UI from Persian to English; the page navigation, history actions, New Project control and modal labels were localized in English.
- Opened Settings and confirmed the dialog title, close action and response-language field labels were English.
- Dismissed the dialog and restored Persian. The current workspace selection and conversation history remained unchanged.

### Preview Worker live security/health checks
- `GET /health`: HTTP 200; response explicitly reports `inference_on_health_check=false`.
- `OPTIONS /chat-turn-stream` from the canonical Pages Staging origin: HTTP 200; `Access-Control-Allow-Origin` equals the canonical Staging origin; `Vary: Origin` is present.
- The same preflight using an untrusted origin did not receive an allow-origin matching that origin (the server continues to emit the fixed canonical Staging origin, not the request's origin); browser CORS therefore does not authorize the untrusted origin.
- `POST /chat-turn-stream` with no bearer token: HTTP 401 and `Authentication required`. Worker source confirms auth is checked before bounded body parsing, application table reads, Storage reads, or inference dispatch.
- No model inference, database CRUD, Storage upload, session mutation, or Production change occurred.

### Current acceptance boundary
- Modal Escape behavior, initial focus, forward/reverse focus wrapping and return-to-trigger focus are now verified in the live UI.
- Bilingual Persian/English control labels and modal text are verified.
- Worker health, canonical CORS, non-reflection of untrusted origins and missing-bearer rejection are verified live.
- Chat Stream with real inference, authenticated stream persistence, stop/abort under an active model stream, attachment upload/download and end-to-end history remain gated. Do not mark SAL-3 complete until those tests can run under the separate model quota approval and the remaining no-inference persistence tests are safely covered.
- SAL-2 remains In Progress; SAL-3 remains Backlog. PR #1 remains Draft and unmerged.


## Synthetic attachment and active-stream cancellation coverage — 2026-12-26

- Extended `tests/staging-preview-worker.test.mjs` with an active-stream cancellation case: a partial SSE delta is consumed, the client response reader is cancelled, cancellation reaches the upstream model stream, and the partial assistant message is persisted with `incomplete=true` and `finish_reason=cancelled`.
- Added invalid-attachment cases for more than four files, unsupported image MIME, files larger than 5 MiB, aggregate extracted text larger than 40,000 characters, and a path belonging to another session. Each case asserts no Storage read, no model call, no message write, and no session claim.
- The first abort-test implementation produced an unresolved Promise in CI #30. The test was corrected to use the response reader cancellation path; CI #31 was superseded/cancelled while the branch advanced.
- GitHub Actions CI run #32 (`51981370502`) for head `8c12ff0f2e588b91dfb2d897a1a975e8e44fa89d` completed successfully. All workflow steps passed, including Foundation TypeScript, Worker syntax, Foundation build, and synthetic Staging tests **11/11**.
- Tests use mocked in-memory Supabase/Storage and a mocked Workers AI stream. No live inference, Storage access, database mutation, or Production change occurred. No Pages or Worker deployment was made.
- SAL-3 remains incomplete: authenticated live Chat Stream and persistence, real browser interruption, attachment upload/download, and end-to-end history still require acceptance. Real inference remains blocked on Owner verification of Cloudflare plan and quota. SAL-2 remains In Progress; PR #1 remains Draft and unmerged.


## Turn persistence and chronological-history synthetic coverage — 2026-12-26

- Added a successful-turn persistence test: asserts user message precedes assistant message, both share the same turn ID, completion metadata is complete, and replaying the same completed turn returns the saved answer without a second model invocation or duplicate message rows.
- Added a consecutive-turn history test: sends a second user message and verifies the next mocked model prompt contains the immutable first-prompt anchor, the prior user/assistant exchange, and the latest follow-up in chronological order. It also checks round numbers and final message order.
- CI #34 exposed a test-harness assumption: the Worker sends user content as a structured multimodal content array, not a plain string. The test now extracts text parts from that array. Final GitHub Actions CI run #35 (`51981779409`) for head `854c2ee367e84c4e6892257fb0096a628ea8a153` succeeded; all steps passed and the synthetic suite is **13/13**.
- These tests exercise the Worker against in-memory Supabase/Storage mocks and a mocked Workers AI stream. They do not establish live Supabase persistence or real inference. No live database, Storage, model, Pages/Worker runtime, or Production resources were modified.
- SAL-3 remains incomplete pending authenticated live Chat Stream, actual persisted history, real browser interruption, attachment upload/download, and Owner-approved inference quota verification. PR #1 remains Draft and unmerged.


## Attachment composer lifecycle hardening and UI-level synthetic tests — 2026-12-26

- Updated `prepareFiles` to stage an entire selected batch before mutating `S.attachments`. If one file in a multi-select batch is unsupported, too large, or fails extraction, earlier files in that batch are not partially retained.
- The UI now enforces the same 40,000-character aggregate extracted-text limit as the Preview Worker. Persian and English error messages were added.
- Added eight UI-function harness tests using extracted inline functions and in-memory mocks: atomic multi-file rejection, aggregate extracted-text limit, valid batch at exactly 40,000 characters, attachment-chip removal, workspace/session-scoped object key format, upload metadata/options, rollback of prior uploads on a later upload failure, abort cleanup after a just-completed upload, and file input reset/reselection semantics (the set includes eight test cases as implemented).
- CI #37 (`51982104322`) for head `3e885740dbf8111eb682d280857e77b7d0ead0d5` completed successfully: **21/21 synthetic tests passed**, 0 failures/cancellations; Foundation TypeScript checks, Worker syntax check, and Foundation build all passed.
- This is a Staging source-branch change only. No Pages Preview deploy occurred; therefore this UI fix is not yet on the live Staging alias. No Supabase DB/Storage writes, Worker deployment, inference, or Production changes occurred.
- Remaining live acceptance gates are unchanged: authenticated Chat Stream/persistence, real active-stream interruption, attachment upload/download and signed URL, end-to-end history, and model inference only after Owner verification of Cloudflare plan/quota. PR #1 remains Draft and unmerged; SAL-2 remains In Progress and SAL-3 remains incomplete.


## Attachment removal accessibility follow-up — 2026-12-26

- The attachment-chip remove control now includes a localized `aria-label` using the existing `removeAttachment` string, rather than exposing only the multiplication symbol to assistive technology.
- Extended the attachment-chip unit harness to verify the accessible name while retaining the existing removal-state assertion.
- GitHub Actions CI run #39 (`51982284412`) for head `f7664230abd47ac5bceef59e06547b2355bb69ca` completed successfully: **21/21 synthetic tests**, 0 failures; Foundation TypeScript, Worker syntax, and Foundation build all passed.
- The change remains source-only; no Pages Preview deployment occurred. Therefore neither the batch-validation fix nor this label update is yet present on the live Staging alias. No live DB/Storage operation, inference, Worker deployment, or Production change.
- SAL-3 remains incomplete. PR #1 remains Draft and unmerged.


## CI verification for attachment accessibility documentation — 2026-12-26

- GitHub Actions CI run #40 (`51982382044`) for documentation head `759ea5fe0a8785cf22071b66b8a0a7f990748486` completed successfully. Foundation TypeScript, Worker syntax, the 21/21 synthetic Staging suite, and Foundation build all passed.
- No code/runtime changes occurred in this documentation-only commit. PR #1 remains Draft and unmerged; Staging UI source changes have not been deployed to the live Preview alias.


## Staging Preview release and live attachment-composer acceptance — 2026-12-26

- Before deployment, the live Staging HTML configuration was read from the canonical alias and validated in memory: Supabase ref `vbtdyttdydqhumcolcqn`, Preview Worker host `council-inference-preview.salarartg.workers.dev`, no unresolved placeholders, and no Production Supabase reference. The publishable key and short-lived upload token were not written to the repository or included in the deployment report.
- Uploaded the validated `deployments/staging-preview/index.html` from the Draft Staging branch via Cloudflare Pages Direct Upload. Preview deployment `f29de092-66b8-40e3-bf9d-fed7d6d80652` completed with `latest_stage.status=success`, environment `preview`, branch `staging`, URL `https://f29de092.council-app-4c5.pages.dev`, and canonical alias `https://staging.council-app-4c5.pages.dev`.
- Cloudflare read-back confirmed that this is the latest Preview deployment. The production canonical deployment remains `91d894e0-5b67-44b1-96f3-158db83c2860`; no Production deployment was created or modified. The Preview Worker remains v7 and was not redeployed.
- Live browser acceptance on the new canonical alias: selected a small `.txt` file and confirmed its attachment chip appeared; verified the remove control is announced as `حذف پیوست`; removed it; selected the same file again successfully (file input reset/reselection); then selected four text files totaling 48,000 extracted characters. The UI displayed the localized 40,000-character limit error and no partial attachment chips remained, confirming atomic batch rejection.
- The Send control was never activated. No file upload, signed URL generation, Storage write/read, message persistence, database mutation, or model inference occurred. Temporary local QA files were deleted. The Staging workspace selection and conversation history remain unchanged.
- CI #39 for the UI/test source (`f7664230abd47ac5bceef59e06547b2355bb69ca`) passed 21/21 synthetic tests. CI #41 for documentation head `16cee5891630ff8de1e69bdccfdad2b9f26cf5aa` also passed all steps. SAL-3 remains incomplete pending live send/upload/read-back/signed-URL, authenticated stream/persistence, real active-stream interruption, and end-to-end history acceptance. Real inference remains blocked on Owner verification of Cloudflare plan/quota. PR #1 remains Draft and unmerged; SAL-2 remains In Progress.


### Exact 40,000-character live boundary check — 2026-12-26

- On the deployed canonical Staging alias, selected four text files with extracted text lengths of 12,000 + 12,000 + 12,000 + 4,000 characters. All four attachment chips appeared, confirming the exact 40,000-character boundary is accepted in the live UI.
- Removed all four chips and verified the composer returned to zero attachments. Combined with the prior 48,000-character rejection test, both sides of the UI limit are now verified live.
- No Send action was taken; no upload, Storage operation, signed URL, DB/message write, or inference occurred. The temporary boundary test directory was deleted. Workspace and existing history remained unchanged.
- GitHub Actions CI run #42 (`51983175291`) for docs head `4d12df5fabf945c255b11e86f951e78c0649717c` completed successfully: Foundation TypeScript, Worker syntax, synthetic suite 21/21, and Foundation build all passed.

- Follow-up documentation head `d476a046e7d3f74c747e59629c93c151f8fae8e5` passed GitHub Actions CI run #43 (`51983315138`): Foundation TypeScript, Worker syntax, synthetic Staging tests (21/21), and Foundation build all passed. Documentation-only follow-up; no runtime change.


## Signed attachment-download behavior tests — 2026-12-26

- Added two synthetic UI-function tests for `openAttachment`: successful signed URL creation requests a 300-second expiry and opens the URL in a new tab with `noopener,noreferrer`; signed URL creation errors are surfaced through the localized toast and do not open a window.
- These tests use an in-memory Storage mock only; they do not create a real signed URL or access live Storage.
- GitHub Actions CI run #45 (`51983458945`) for head `bf8eca13e3ded330c64b88c8467417f2b319aac9` completed successfully: **23/23 synthetic tests**, 0 failures/cancellations; Foundation TypeScript, Staging Worker syntax and Foundation build all passed.
- Earlier live Staging Preview test confirmed TXT selection/reselection, accessible attachment removal, rejection of a 48,000-character selection without partial state, and acceptance of exactly 40,000 characters. Send was not clicked; no Storage operation or inference occurred.
- SAL-3 remains incomplete pending actual upload/download with signed URL read-back, authenticated Chat Stream persistence, active model-stream interruption, and end-to-end history. PR #1 remains Draft and unmerged.


## Live Staging attachment upload and signed-URL read-back — 2026-12-26

- Using the authenticated Staging Preview UI and existing synthetic acceptance conversation, selected a 133-byte synthetic TXT file. The application uploaded it to the private `council-attachments` bucket under the expected `workspace_id/session_id/object` scope; the Storage upload returned HTTP 200.
- Opened the attachment through the application UI. The signed-URL creation request returned HTTP 200, and the subsequent GET through the signed URL returned HTTP 200 with `Content-Type: text/plain` and 133 bytes.
- Read-back integrity passed: SHA-256 of downloaded bytes exactly matched the source file (`90233494976debfa71cf6300aed10fea0741c53aad5be045277c65aeed5686d2`). The UI open call used `_blank` with `noopener,noreferrer`; application code requests a 300-second signed URL.
- The browser guarded the `/chat-turn-stream` fetch and CDP also blocked matching requests. The send flow stopped at the synthetic guard error after upload. Network evidence contained Storage upload/sign/GET only; no Worker request reached the network. No model inference, message persistence, database write, session change, Worker deployment, Pages deployment, or Production change occurred.
- Cleanup limitation: the dashboard listing showed this session prefix contained exactly the one synthetic QA object. The final irreversible Delete confirmation was blocked by the execution tool, so the object is **not** marked cleaned. It remains in Staging only at `223eb980-3601-420a-a441-8dc44c184d62/69d6def3-e8e3-4479-83e4-dae99fe3acae/9c4453c5-5087-4d3c-a274-f91536553db7_uCOUNCIL-QA-live-attachment.txt`. No other object was selected or removed.
- This proves the live Staging attachment upload, signed-URL generation, and byte-for-byte read-back path. SAL-3 remains incomplete pending cleanup confirmation, authenticated live Chat Stream persistence/order, real active-stream interruption, end-to-end persisted history, and inference only after Owner verifies Cloudflare plan/quota. PR #1 remains Draft and unmerged.


## Live Staging attachment read-back and QA cleanup — 2026-12-26

- Reused the authenticated browser session for the isolated Staging project `vbtdyttdydqhumcolcqn`; Supabase Auth user verification returned HTTP 200. A read-only session lookup confirmed the existing QA conversation and its Workspace scope before the Storage operation.
- Uploaded one unique synthetic text object to the private `council-attachments` bucket under the existing QA Workspace/session path. Storage upload returned HTTP 200.
- Created a 300-second signed URL (HTTP 200), downloaded through that signed URL (HTTP 200), and compared the downloaded text byte-for-byte with the source fixture. Integrity check passed.
- Deleted the newly created object (HTTP 200) and queried the same Storage prefix; the unique filename was absent. Cleanup verification passed.
- The earlier documented 133-byte synthetic QA object (`9c4453c5-5087-4d3c-a274-f91536553db7_uCOUNCIL-QA-live-attachment.txt`) had remained after the earlier browser test. Before deleting it, the object was read through the authenticated Staging Storage endpoint and its SHA-256 matched the exact previously documented fixture hash `90233494976debfa71cf6300aed10fea0741c53aad5be045277c65aeed5686d2`. Only then was that exact object deleted (HTTP 200); a Storage list query confirmed it was absent. No other object was selected or removed.
- No chat message was sent; no `council_sessions`, `debate_messages`, or other database rows were written or changed; no Worker inference or model call occurred. No Worker or Pages deployment was made. Production resources were not accessed or changed.
- Attachment upload, signed-URL creation, download integrity and cleanup are now verified for the tested Staging path. SAL-3 remains incomplete pending authenticated live Chat Stream persistence/order, browser interruption during a real model stream, and end-to-end persisted-history acceptance. Real inference remains blocked until the Owner verifies the Cloudflare plan and remaining Workers AI allocation.
- PR #1 remains Draft and unmerged; SAL-2 remains In Progress and SAL-3 remains incomplete.

## Synthetic Chat UI Stop/Retry acceptance and incomplete-response labeling — 2026-12-26

- The Staging chat UI now marks assistant records with metadata.incomplete=true, finish_reason=cancelled, or finish_reason=length using a localized Persian/English label. This prevents a cancelled or truncated partial answer from appearing as an ordinary complete Council response.
- Added a synthetic Stop integration test around the actual UI sendTurn and stopTurn functions. It verifies the abort signal reaches the in-flight fetch, the client waits for session idle, reloads the persisted user turn and incomplete assistant record, clears transient streaming state, and renders the partial assistant record with an explicit incomplete label.
- Added a synthetic retry integration test. After a mocked transport interruption, the pending turn retains its original turn_id; retry sends the same ID and user text, then clears pending/error state after a mocked successful completion.
- The harness mocks the fetch response, Supabase auth/session/message reads and Worker endpoint; no request reaches the live Worker, no database writes or Storage operations occur, and no model inference is performed.
- Local execution against the exact GitHub branch files: node --test tests/staging-preview-worker.test.mjs — 27/27 passed, 0 failures/cancellations.
- GitHub Actions CI run #55 (51986073313) for head 64d59a3fc7d255859c5c14fc277326c8b750a7d8 completed successfully. Foundation TypeScript checks, Staging Worker syntax, synthetic Staging tests, and Foundation Vite build all passed.
- Initial synthetic UI harness attempts exposed SSE delimiter and event-timing issues in the test fixtures; those fixtures were corrected. The final local run and CI #55 both pass.
- Source and tests only; no Pages Preview or Worker deployment occurred. No Supabase data mutation, real inference, or Production access/change. PR #1 remains Draft and unmerged.
- SAL-3 remains incomplete pending authenticated live Chat Stream persistence/order, interruption during an actual model stream, and end-to-end persisted-history acceptance. Real inference remains gated on Owner verification of Cloudflare plan/quota.

## Final Staging Preview Stop/Retry release and live mock acceptance — 2026-12-26

- Published the current Staging UI source from branch head `d864fc3af87d29c97996c0b7fc4eabca3413acf2` to Cloudflare Pages Preview only. Deployment: `6869c023-479c-4e36-8d78-cefe20ec0c03`; environment `preview`, branch `staging`, unique URL `https://6869c023.council-app-4c5.pages.dev`, canonical alias `https://staging.council-app-4c5.pages.dev`. Cloudflare deployment stage status: success.
- The deployed `index.html` SHA-256 is `993810e1babdaab7760f769bcfbf198a9bfb3890f1a49a109b9065f9dbc59bfb`. Both the unique deployment URL and canonical Staging alias returned HTTP 200 and their bytes matched the uploaded file exactly.
- Read-back validation confirmed Supabase Staging ref `vbtdyttdydqhumcolcqn`, Preview Worker host `council-inference-preview.salarartg.workers.dev`, no unresolved Staging placeholders, and no Production Supabase ref. The Pages project still has production branch `main`; Production latest deployment remains `91d894e0-5b67-44b1-96f3-158db83c2860` on `main`. No Worker deployment or Production change occurred.
- Live browser Stop test used a page-local mocked `fetch` response stream. It delivered a synthetic partial delta, clicked Stop, and verified the fetch AbortSignal was aborted, no request passed through to the real Preview Worker, partial text was cleared, the draft was restored to the composer, the inert Retry action was hidden, and the composer left its busy state.
- Live browser Retry test used a mocked transport interruption followed by a mocked successful SSE stream. Both intercepted requests carried the exact same `turn_id` and user text; the UI cleared transient output and Retry state after completion. No request passed through to the real Preview Worker.
- The live tests revealed and fixed an edge-case UX issue: Stop before persistence previously displayed a Retry button without a pending turn ID and discarded the composer text. The Staging UI now restores the unsaved draft and only renders Retry when a persisted/retryable turn exists. When an interrupted user turn was persisted, the same turn ID remains available for idempotent retry.
- After browser reload, a read-only Supabase check confirmed the QA Workspace still contains exactly the same one QA session, that session has 0 message rows, and no synthetic test text/turn was persisted. The page returned to Persian, the existing QA Workspace remained selected, and the browser-side fetch mock was removed by reload.
- Local tests against exact branch files: **28/28 passed**. GitHub Actions CI #59 (`51987989378`) for code/test head `d864fc3af87d29c97996c0b7fc4eabca3413acf2` completed successfully: Foundation TypeScript, Staging Worker syntax, Staging synthetic tests, and Foundation Vite build all passed.
- No live Worker request, inference, Storage operation, database mutation, or production access/change occurred during Stop/Retry acceptance. Pages Preview HTML alone was deployed; no Worker or Supabase deployment/change occurred.
- SAL-3 remains incomplete pending authenticated live Chat Stream through the real Worker, real persistence/order and end-to-end history, plus interruption of an actual model stream. Real inference remains gated on Owner verification of Cloudflare plan/quota. PR #1 remains Draft and unmerged.
