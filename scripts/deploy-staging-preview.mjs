#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hash as blake3Hash } from "blake3-wasm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = "https://api.cloudflare.com/client/v4";
const PROJECT = "council-app";
const PRODUCTION_BRANCH = "main";
const PREVIEW_BRANCH = "staging";
const PREVIEW_ALIAS = "https://staging.council-app-4c5.pages.dev";
const SUPABASE_HOST = "vbtdyttdydqhumcolcqn.supabase.co";
const WORKER_HOST = "council-inference-preview.salarartg.workers.dev";
const HASH_MARKER = "'__STAGING_INLINE_MODULE_HASH__'";
const SOURCE_HASH = "sha256-RWOH6LTIoj7ksdQAmyfyoWW+LAlHjFtFBY3M+Zbq1KU=";

function occurrences(text, value) { return text.split(value).length - 1; }

function replaceExact(text, marker, value, expected, label) {
  const count = occurrences(text, marker);
  if (count !== expected) throw new Error(label + " placeholder count changed (expected " + expected + ", found " + count + ").");
  return text.split(marker).join(value);
}

function origin(value, host, label) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error(label + " must be a valid HTTPS URL."); }
  if (parsed.protocol !== "https:" || parsed.hostname !== host || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash || !["", "/"].includes(parsed.pathname)) {
    throw new Error(label + " must use the approved Staging host " + host + ".");
  }
  return parsed.origin;
}

function validateRuntime({ supabaseUrl, publishableKey, workerUrl }) {
  const sb = origin(supabaseUrl, SUPABASE_HOST, "STAGING_SUPABASE_URL");
  const worker = origin(workerUrl, WORKER_HOST, "STAGING_WORKER_URL");
  if (!/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(publishableKey || "")) {
    throw new Error("STAGING_SUPABASE_PUBLISHABLE_KEY must be a valid-looking Supabase publishable key; it will never be printed.");
  }
  return { supabaseUrl: sb, publishableKey, workerUrl: worker };
}

function moduleHash(html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  if (scripts.length !== 1 || !/\btype=["']module["']/i.test(scripts[0][1])) {
    throw new Error("Expected exactly one inline ES module. Review CSP before changing script structure.");
  }
  return "sha256-" + createHash("sha256").update(scripts[0][2]).digest("base64");
}

function validatePolicy(headers) {
  const lines = headers.replace(/\r\n/g, "\n").trimEnd().split("\n");
  if (lines[0] !== "/*" || lines.length !== 2) throw new Error("Pages _headers must contain one /* rule and one response header.");
  const match = lines[1].match(/^  Content-Security-Policy-Report-Only:\s*(.+)$/);
  if (!match || /^  Content-Security-Policy:/m.test(headers)) throw new Error("_headers must define Report-Only only.");
  const policy = match[1];
  if (occurrences(policy, "script-src ") !== 1 || !policy.includes("script-src-attr 'none'") || policy.includes("unsafe-eval") || /\breport-uri\b|\breport-to\b/i.test(policy)) {
    throw new Error("CSP script/report directives do not match the approved Staging policy.");
  }
  for (const source of [SUPABASE_HOST, WORKER_HOST, "https://esm.sh", "https://cdnjs.cloudflare.com", "'sha256-"]) {
    if (!policy.includes(source)) throw new Error("CSP is missing an approved Staging source or inline hash.");
  }
  return policy;
}

export function buildPreviewArtifacts({ htmlTemplate, headersTemplate, supabaseUrl, publishableKey, workerUrl }) {
  const runtime = validateRuntime({ supabaseUrl, publishableKey, workerUrl });
  if (moduleHash(htmlTemplate) !== SOURCE_HASH) {
    throw new Error("The Staging source inline module changed. Review it and update the pinned source hash before deploying.");
  }
  let html = htmlTemplate;
  html = replaceExact(html, "__STAGING_SUPABASE_URL__", runtime.supabaseUrl, 2, "Supabase URL");
  html = replaceExact(html, "__STAGING_SUPABASE_PUBLISHABLE_KEY__", runtime.publishableKey, 1, "Supabase publishable key");
  html = replaceExact(html, "__STAGING_WORKER_URL__", runtime.workerUrl, 1, "Worker URL");
  const inlineHash = moduleHash(html);
  const headers = replaceExact(headersTemplate, HASH_MARKER, "'" + inlineHash + "'", 1, "CSP inline hash");
  validatePolicy(headers);
  for (const [label, value] of [["HTML", html], ["_headers", headers]]) {
    if (/__STAGING_[A-Z0-9_]+__|\[exit status \d+\]/.test(value)) throw new Error(label + " contains an unresolved placeholder or tool marker.");
  }
  return {
    html: Buffer.from(html, "utf8"),
    headers: Buffer.from(headers, "utf8"),
    moduleHash: inlineHash,
    htmlSha256: createHash("sha256").update(html).digest("hex"),
    headerSha256: createHash("sha256").update(headers).digest("hex"),
  };
}

export function pagesAssetHash(bytes, extension) {
  if (!Buffer.isBuffer(bytes)) throw new TypeError("Asset bytes must be a Buffer.");
  if (typeof extension !== "string" || extension.startsWith(".")) throw new TypeError("Use an extension without a leading dot.");
  return blake3Hash(Buffer.from(bytes.toString("base64") + extension, "utf8")).toString("hex").slice(0, 32);
}

async function api(path, { method = "GET", token, body, form, fetchImpl = fetch } = {}) {
  const headers = { Authorization: "Bearer " + token };
  const init = { method, headers };
  if (form) init.body = form;
  else if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const response = await fetchImpl(API_BASE + path, init);
  let payload;
  try { payload = await response.json(); } catch { throw new Error("Cloudflare API returned non-JSON for " + method + " " + path + "."); }
  if (!response.ok || payload.success !== true) {
    const details = (payload.errors || []).map(item => item.code + ": " + item.message).join("; ");
    throw new Error("Cloudflare API " + method + " " + path + " failed (" + response.status + "): " + (details || "unknown error"));
  }
  return payload.result;
}

function envValue(env, name) {
  const value = env[name];
  if (!value || !String(value).trim()) throw new Error("Missing required environment variable: " + name);
  return String(value).trim();
}

function sourceCommit(env) {
  const value = env.SOURCE_COMMIT_SHA || env.GITHUB_SHA;
  if (value && /^[0-9a-f]{40}$/i.test(value)) return value.toLowerCase();
  if (value) throw new Error("SOURCE_COMMIT_SHA/GITHUB_SHA must be a full 40-character SHA.");
  try { return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(); }
  catch { throw new Error("Set SOURCE_COMMIT_SHA outside a Git checkout."); }
}

export async function deployStagingPreview({ artifacts, accountId, apiToken, commitSha, fetchImpl = fetch, sleep = ms => new Promise(resolveSleep => setTimeout(resolveSleep, ms)), pollIntervalMs = 1500, timeoutMs = 120000 }) {
  if (!/^[0-9a-f]{32}$/i.test(accountId || "")) throw new Error("CLOUDFLARE_ACCOUNT_ID must be 32 hex characters.");
  if (!apiToken) throw new Error("CLOUDFLARE_API_TOKEN is required.");
  if (!/^[0-9a-f]{40}$/i.test(commitSha || "")) throw new Error("A full source commit SHA is required.");

  const projectPath = "/accounts/" + accountId + "/pages/projects/" + PROJECT;
  const project = await api(projectPath, { token: apiToken, fetchImpl });
  if (project?.name !== PROJECT || project?.production_branch !== PRODUCTION_BRANCH || !(project?.domains || []).includes("council-app-4c5.pages.dev")) {
    throw new Error("Pages preflight failed: expected council-app, production branch main, and the known Pages domain.");
  }

  const upload = await api(projectPath + "/upload-token", { token: apiToken, fetchImpl });
  if (!upload?.jwt) throw new Error("Pages did not return a short-lived upload JWT.");
  const assetHash = pagesAssetHash(artifacts.html, "html");
  const manifest = { "/index.html": assetHash };
  const missing = await api("/pages/assets/check-missing", {
    method: "POST", token: upload.jwt, body: { hashes: [assetHash] }, fetchImpl,
  });
  if (!Array.isArray(missing)) throw new Error("Pages returned an invalid missing-assets response.");

  if (missing.includes(assetHash)) {
    const uploaded = await api("/pages/assets/upload", {
      method: "POST",
      token: upload.jwt,
      body: [{
        base64: true,
        key: assetHash,
        metadata: { contentType: "text/html; charset=utf-8" },
        value: artifacts.html.toString("base64"),
      }],
      fetchImpl,
    });
    if (uploaded?.successful_key_count !== 1 || uploaded?.unsuccessful_keys?.length) {
      throw new Error("Pages did not confirm exactly one successful HTML asset upload.");
    }
  }

  await api("/pages/assets/upsert-hashes", {
    method: "POST", token: upload.jwt, body: { hashes: [assetHash] }, fetchImpl,
  });

  const form = new FormData();
  form.append("manifest", JSON.stringify(manifest));
  form.append("_headers", new Blob([artifacts.headers], { type: "text/plain" }), "_headers");
  form.append("branch", PREVIEW_BRANCH);
  form.append("commit_hash", commitSha.toLowerCase());
  form.append("commit_message", "deploy(staging): refresh runtime-configured Preview and CSP report-only headers");
  form.append("commit_dirty", "true");

  const deployment = await api(projectPath + "/deployments", { method: "POST", token: apiToken, form, fetchImpl });
  if (!deployment?.id) throw new Error("Pages did not return a deployment ID.");
  if (deployment.environment && deployment.environment !== "preview") throw new Error("Pages did not classify the new deployment as Preview.");

  const deadline = Date.now() + timeoutMs;
  let current = deployment;
  while (Date.now() <= deadline) {
    current = await api(projectPath + "/deployments/" + deployment.id, { token: apiToken, fetchImpl });
    if (current.environment && current.environment !== "preview") throw new Error("The created deployment is not Preview.");
    if (current.latest_stage?.name === "deploy" && current.latest_stage.status === "success") break;
    if (current.latest_stage?.name === "deploy" && current.latest_stage.status === "failure") throw new Error("Pages Preview deployment failed.");
    await sleep(pollIntervalMs);
  }
  if (current.latest_stage?.name !== "deploy" || current.latest_stage?.status !== "success" || current.environment !== "preview") throw new Error("Pages did not confirm a successful Preview deployment before timeout.");
  if (!(current.aliases || []).includes(PREVIEW_ALIAS)) throw new Error("Deployment did not claim the canonical Staging Preview alias.");

  return {
    deploymentId: deployment.id,
    deploymentUrl: current.url,
    alias: PREVIEW_ALIAS,
    environment: current.environment,
    status: current.latest_stage.status,
    branch: PREVIEW_BRANCH,
    commitSha: commitSha.toLowerCase(),
    assetHash,
    moduleHash: artifacts.moduleHash,
  };
}

export async function loadTemplates() {
  const [htmlTemplate, headersTemplate] = await Promise.all([
    readFile(resolve(ROOT, "deployments/staging-preview/index.html"), "utf8"),
    readFile(resolve(ROOT, "deployments/staging-preview/_headers"), "utf8"),
  ]);
  return { htmlTemplate, headersTemplate };
}

function usage() {
  console.log([
    "Staging Pages Preview deployment (dry-run by default)",
    "  npm run deploy:staging-preview -- --dry-run",
    "  STAGING_PREVIEW_DEPLOY_CONFIRMED=YES npm run deploy:staging-preview -- --deploy",
    "",
    "Required runtime: STAGING_SUPABASE_URL, STAGING_SUPABASE_PUBLISHABLE_KEY, STAGING_WORKER_URL",
    "Required for --deploy: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, STAGING_PREVIEW_DEPLOY_CONFIRMED=YES",
    "Optional commit: SOURCE_COMMIT_SHA or GITHUB_SHA (auto-detected inside Git otherwise)",
    "Pinned target: Pages council-app, production branch main, Preview branch staging.",
    "No Production or Worker deployment path exists in this tool.",
  ].join("\n"));
}

export async function main(argv = process.argv.slice(2), env = process.env, fetchImpl = fetch) {
  if (argv.includes("--help")) { usage(); return { mode: "help" }; }
  if (argv.some(arg => !["--dry-run", "--deploy"].includes(arg)) || argv.length > 1) throw new Error("Use --dry-run, --deploy, or --help.");
  const deploy = argv[0] === "--deploy";
  if (deploy && env.STAGING_PREVIEW_DEPLOY_CONFIRMED !== "YES") {
    throw new Error("Refusing to deploy without STAGING_PREVIEW_DEPLOY_CONFIRMED=YES and --deploy.");
  }

  const runtime = validateRuntime({
    supabaseUrl: envValue(env, "STAGING_SUPABASE_URL"),
    publishableKey: envValue(env, "STAGING_SUPABASE_PUBLISHABLE_KEY"),
    workerUrl: envValue(env, "STAGING_WORKER_URL"),
  });
  const templates = await loadTemplates();
  const artifacts = buildPreviewArtifacts({ ...templates, ...runtime });
  const summary = {
    mode: deploy ? "deploy-preview" : "dry-run",
    project: PROJECT,
    branch: PREVIEW_BRANCH,
    previewAlias: PREVIEW_ALIAS,
    htmlBytes: artifacts.html.length,
    headersBytes: artifacts.headers.length,
    assetHash: pagesAssetHash(artifacts.html, "html"),
    htmlSha256: artifacts.htmlSha256,
    headerSha256: artifacts.headerSha256,
    inlineModuleHash: artifacts.moduleHash,
    enforcingCspEnabled: false,
    remoteViolationReportingEnabled: false,
    secretsPrinted: false,
  };
  if (!deploy) { console.log(JSON.stringify(summary, null, 2)); return summary; }

  const result = await deployStagingPreview({
    artifacts,
    accountId: envValue(env, "CLOUDFLARE_ACCOUNT_ID"),
    apiToken: envValue(env, "CLOUDFLARE_API_TOKEN"),
    commitSha: sourceCommit(env),
    fetchImpl,
  });
  console.log(JSON.stringify({ ...summary, deployment: result }, null, 2));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error("Staging Preview deployment failed: " + (error?.message || String(error)));
    process.exitCode = 1;
  });
}