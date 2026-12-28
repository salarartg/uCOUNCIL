import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPreviewArtifacts, pagesAssetHash, deployStagingPreview, main } from "../scripts/deploy-staging-preview.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [htmlTemplate, headersTemplate] = await Promise.all([
  readFile(resolve(root, "deployments/staging-preview/index.html"), "utf8"),
  readFile(resolve(root, "deployments/staging-preview/_headers"), "utf8"),
]);
const runtime = {
  supabaseUrl: "https://vbtdyttdydqhumcolcqn.supabase.co",
  publishableKey: "sb_publishable_" + "A".repeat(32),
  workerUrl: "https://council-inference-preview.salarartg.workers.dev",
};

test("builds runtime HTML and derives the exact inline module CSP hash", () => {
  const artifact = buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime });
  const html = artifact.html.toString("utf8");
  const headers = artifact.headers.toString("utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  const actualHash = "sha256-" + createHash("sha256").update(scripts[0][1]).digest("base64");
  assert.equal(artifact.moduleHash, actualHash);
  assert.equal((html.match(/https:\/\/vbtdyttdydqhumcolcqn\.supabase\.co/g) || []).length, 2);
  assert.equal((html.match(/sb_publishable_A{32}/g) || []).length, 1);
  assert.ok(html.includes(runtime.workerUrl));
  assert.ok(html.includes('IS_STAGING_BUILD=SUPABASE_URL==="https://vbtdyttdydqhumcolcqn.supabase.co"&&location.hostname.endsWith(".council-app-4c5.pages.dev")'));
  assert.ok(html.includes('googleButton.style.display=IS_STAGING_BUILD?"flex":"none"'));

  assert.doesNotMatch(html, /__STAGING_[A-Z0-9_]+__/);
  assert.doesNotMatch(headers, /__STAGING_[A-Z0-9_]+__/);
  assert.ok(headers.includes("'" + actualHash + "'"));
  assert.match(headers, /^\/\*\n  Content-Security-Policy-Report-Only:/);
  assert.doesNotMatch(headers, /^\s*Content-Security-Policy:/m);
  assert.doesNotMatch(headers, /\breport-uri\b|\breport-to\b/i);
});

test("uses Cloudflare BLAKE3 base64-plus-extension asset hashes", async () => {
  const bytes = Buffer.from("abc", "utf8");
  const reference = "81d5c47c184c7b210b5e633746d23ac2";
  assert.equal(pagesAssetHash(bytes, "html"), reference);
  assert.match(pagesAssetHash(bytes, "html"), /^[0-9a-f]{32}$/);
  assert.notEqual(pagesAssetHash(bytes, "html"), pagesAssetHash(bytes, "txt"));
  assert.throws(() => pagesAssetHash(bytes, ".html"), /without a leading dot/);
});

test("rejects runtime endpoints outside the approved Staging services", () => {
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime, supabaseUrl: "https://other.supabase.co" }), /approved Staging host/);
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime, workerUrl: "https://example.workers.dev" }), /approved Staging host/);
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime, publishableKey: "wrong-key" }), /publishable key/);
});

test("rejects changed script structure, unresolved placeholders, or enforcing CSP", () => {
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate: htmlTemplate.replace("</script>", "</script><script></script>"), headersTemplate, ...runtime }), /exactly one inline ES module/);
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate: htmlTemplate.replace("__STAGING_WORKER_URL__", "__CHANGED__"), headersTemplate, ...runtime }), /source inline module changed/);
  assert.throws(() => buildPreviewArtifacts({ htmlTemplate, headersTemplate: headersTemplate.replace("Content-Security-Policy-Report-Only:", "Content-Security-Policy:"), ...runtime }), /must define Report-Only only/);
});

test("creates a Pages Preview deployment with the special multipart _headers file part", async () => {
  const artifacts = buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime });
  const calls = [];
  let uploadJwtUsed = false;
  let latestStage = { name: "deploy", status: "success" };
  const fetchImpl = async (url, init = {}) => {
    const path = new URL(url).pathname.replace("/client/v4", "");
    calls.push({ path, method: init.method || "GET", auth: init.headers?.Authorization });
    const ok = result => new Response(JSON.stringify({ success: true, result, errors: [], messages: [] }), { status: 200 });
    if (path.endsWith("/pages/projects/council-app") && (init.method || "GET") === "GET") return ok({ name: "council-app", production_branch: "main", domains: ["council-app-4c5.pages.dev"] });
    if (path.endsWith("/upload-token")) return ok({ jwt: "synthetic-upload-jwt" });
    if (path === "/pages/assets/check-missing") {
      uploadJwtUsed = init.headers.Authorization === "Bearer synthetic-upload-jwt";
      const hashes = JSON.parse(init.body).hashes;
      return ok(hashes);
    }
    if (path === "/pages/assets/upload") {
      const values = JSON.parse(init.body);
      assert.equal(values.length, 1);
      assert.equal(values[0].base64, true);
      return ok({ successful_key_count: 1, unsuccessful_keys: [] });
    }
    if (path === "/pages/assets/upsert-hashes") return ok(null);
    if (path.endsWith("/pages/projects/council-app/deployments") && init.method === "POST") {
      assert.equal(init.headers.Authorization, "Bearer test-api-token");
      assert.ok(init.body instanceof FormData);
      assert.equal(init.body.get("branch"), "staging");
      assert.equal(init.body.get("commit_hash"), "b".repeat(40));
      assert.equal(typeof init.body.get("manifest"), "string");
      assert.deepEqual(Object.keys(JSON.parse(init.body.get("manifest"))), ["/index.html"]);
      const headerPart = init.body.get("_headers");
      assert.ok(headerPart instanceof Blob);
      assert.equal(headerPart.name, "_headers");
      assert.equal(await headerPart.text(), artifacts.headers.toString("utf8"));
      return ok({ id: "preview-deployment-123", environment: "preview", url: "https://preview123.council-app-4c5.pages.dev" });
    }
    if (path.endsWith("/pages/projects/council-app/deployments/preview-deployment-123")) {
      return ok({ id: "preview-deployment-123", environment: "preview", url: "https://preview123.council-app-4c5.pages.dev", aliases: ["https://staging.council-app-4c5.pages.dev"], latest_stage: latestStage });
    }
    throw new Error("Unexpected test request: " + init.method + " " + path);
  };
  const result = await deployStagingPreview({ artifacts, accountId: "a".repeat(32), apiToken: "test-api-token", commitSha: "b".repeat(40), fetchImpl });
  assert.equal(uploadJwtUsed, true);
  assert.equal(result.environment, "preview");
  assert.equal(result.alias, "https://staging.council-app-4c5.pages.dev");
  assert.equal(result.branch, "staging");
  for (const path of ["/pages/assets/check-missing", "/pages/assets/upload", "/pages/assets/upsert-hashes"]) assert.ok(calls.some(call => call.path === path));
  assert.equal(calls.some(call => /workers\/scripts|deployments\/rollback/.test(call.path)), false);

  latestStage = { name: "build", status: "success" };
  await assert.rejects(() => deployStagingPreview({
    artifacts,
    accountId: "a".repeat(32),
    apiToken: "test-api-token",
    commitSha: "b".repeat(40),
    fetchImpl,
    pollIntervalMs: 50,
    timeoutMs: 25,
  }), /Pages did not confirm a successful Preview deployment before timeout/);
});


test("defaults to a network-free dry-run and never prints runtime values", async () => {
  let requests = 0;
  const logs = [];
  const originalLog = console.log;
  console.log = value => logs.push(String(value));
  try {
    const result = await main([], {
      STAGING_SUPABASE_URL: runtime.supabaseUrl,
      STAGING_SUPABASE_PUBLISHABLE_KEY: runtime.publishableKey,
      STAGING_WORKER_URL: runtime.workerUrl,
      SOURCE_COMMIT_SHA: "c".repeat(40),
    }, async () => { requests++; throw new Error("Dry-run must not use the network"); });
    assert.equal(result.mode, "dry-run");
    assert.equal(requests, 0);
    assert.ok(logs[0].includes("dry-run"));
    assert.equal(logs.join("\n").includes(runtime.publishableKey), false);
  } finally {
    console.log = originalLog;
  }
});

test("requires the explicit second guard before any deploy-mode API request", async () => {
  let requests = 0;
  await assert.rejects(() => main(["--deploy"], {
    STAGING_SUPABASE_URL: runtime.supabaseUrl,
    STAGING_SUPABASE_PUBLISHABLE_KEY: runtime.publishableKey,
    STAGING_WORKER_URL: runtime.workerUrl,
  }, async () => { requests++; throw new Error("Must not send a request before the explicit guard"); }), /STAGING_PREVIEW_DEPLOY_CONFIRMED=YES/);
  assert.equal(requests, 0);
});

test("refuses to continue if the Pages project production branch is not main", async () => {
  const artifacts = buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime });
  let requests = 0;
  await assert.rejects(() => deployStagingPreview({
    artifacts,
    accountId: "a".repeat(32),
    apiToken: "test-api-token",
    commitSha: "b".repeat(40),
    fetchImpl: async () => {
      requests++;
      return new Response(JSON.stringify({ success: true, result: { name: "council-app", production_branch: "staging", domains: ["council-app-4c5.pages.dev"] } }), { status: 200 });
    },
  }), /production branch main/);
  assert.equal(requests, 1, "No asset or deployment API call may follow a failed project preflight");
});

test("Preview artifact keeps guest-to-Google linking Staging-only", () => {
  const artifact = buildPreviewArtifacts({ htmlTemplate, headersTemplate, ...runtime });
  const html = artifact.html.toString("utf8");
  assert.ok(html.includes('IS_STAGING_BUILD=SUPABASE_URL==="https://vbtdyttdydqhumcolcqn.supabase.co"&&location.hostname.endsWith(".council-app-4c5.pages.dev")'));
  assert.ok(html.includes("function guestLinkButtonHTML()"));
  assert.ok(html.includes("if(!IS_STAGING_BUILD||!S.user?.is_anonymous)return"));
  assert.ok(html.includes("guestLinkButtonHTML()"));
  assert.ok(html.includes('id="linkGoogleBtn"'));
  assert.ok(html.includes('sb.auth.linkIdentity({provider:"google",options:{redirectTo:window.location.origin}})'));
});
