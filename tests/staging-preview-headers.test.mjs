import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const stagingDir = resolve(root, "deployments/staging-preview");
const DEPLOYED_INLINE_MODULE_HASH_MARKER = "__STAGING_INLINE_MODULE_HASH__";
const SOURCE_INLINE_MODULE_HASH = "sha256-FxdPLkZvm9xSPsj3Jyeai3SnqEOwgN+AwXg5UNa/cT0=";

const [headersSource, htmlSource] = await Promise.all([
  readFile(resolve(stagingDir, "_headers"), "utf8"),
  readFile(resolve(stagingDir, "index.html"), "utf8"),
]);

function digest(value) {
  return "sha256-" + createHash("sha256").update(value).digest("base64");
}

function parsePagesHeaders(source) {
  const lines = source.replace(/\r\n/g, "\n").trimEnd().split("\n");
  assert.equal(lines[0], "/*", "Pages header rule must target all Staging Preview paths");
  assert.equal(lines.length, 2, "The Staging Preview rule should define exactly one response header");
  const match = lines[1].match(/^  Content-Security-Policy-Report-Only:\s*(.+)$/);
  assert.ok(match, "The only configured response header must be Content-Security-Policy-Report-Only");
  assert.doesNotMatch(source, /^\s*Content-Security-Policy:/im, "Do not enable enforcing CSP in this Preview-only experiment");
  assert.doesNotMatch(source, /\[exit status \d+\]/, "Do not commit tool output");
  assert.equal((source.match(/__STAGING_INLINE_MODULE_HASH__/g) || []).length, 1, "Keep one dynamic inline-module hash marker");
  return match[1].trim();
}

function parseDirectives(policy) {
  const entries = policy.split(";").map(item => item.trim()).filter(Boolean);
  const directives = new Map();
  for (const entry of entries) {
    const [name, ...sources] = entry.split(/\s+/);
    const key = name.toLowerCase();
    assert.equal(directives.has(key), false, "Duplicate CSP directive: " + key);
    directives.set(key, sources);
  }
  return directives;
}

test("Staging Pages headers remain Report-Only and use Cloudflare Pages syntax", () => {
  const policy = parsePagesHeaders(headersSource);
  assert.ok(policy.length > 300);
  assert.match(policy, /(?:^|;\s*)default-src 'self'(?:;|$)/);
  assert.match(policy, /(?:^|;\s*)object-src 'none'(?:;|$)/);
  assert.match(policy, /(?:^|;\s*)base-uri 'self'(?:;|$)/);
  assert.match(policy, /(?:^|;\s*)frame-ancestors 'none'(?:;|$)/);
  assert.doesNotMatch(policy, /\b(?:unsafe-eval)\b/);
});

test("Staging CSP directives are unique and restrict scripts and network origins", () => {
  const directives = parseDirectives(parsePagesHeaders(headersSource));
  const expected = {
    "default-src": ["'self'"],
    "base-uri": ["'self'"],
    "object-src": ["'none'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "script-src": ["'self'", "'" + DEPLOYED_INLINE_MODULE_HASH_MARKER + "'", "https://esm.sh", "https://cdnjs.cloudflare.com"],
    "script-src-attr": ["'none'"],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "style-src-attr": ["'unsafe-inline'"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "connect-src": [
      "'self'",
      "https://vbtdyttdydqhumcolcqn.supabase.co",
      "wss://vbtdyttdydqhumcolcqn.supabase.co",
      "https://council-inference-preview.salarartg.workers.dev",
    ],
    "img-src": ["'self'", "data:", "blob:", "https://vbtdyttdydqhumcolcqn.supabase.co"],
    "worker-src": ["'self'", "blob:", "https://cdnjs.cloudflare.com"],
    "frame-src": ["'none'"],
    "manifest-src": ["'self'"],
    "media-src": ["'self'", "blob:", "data:", "https://vbtdyttdydqhumcolcqn.supabase.co"],
  };
  assert.deepEqual([...directives.keys()].sort(), Object.keys(expected).sort());
  for (const [name, sources] of Object.entries(expected)) assert.deepEqual(directives.get(name), sources);
  assert.equal(directives.has("report-uri"), false);
  assert.equal(directives.has("report-to"), false);
});

test("the runtime inline-module hash placeholder is pinned for the Preview artifact builder", () => {
  const scripts = [...htmlSource.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(scripts.length, 1);
  assert.match(scripts[0][1], /\btype=["']module["']/i);
  assert.equal(digest(scripts[0][2]), SOURCE_INLINE_MODULE_HASH);
  const policy = parsePagesHeaders(headersSource);
  assert.ok(policy.includes("'" + DEPLOYED_INLINE_MODULE_HASH_MARKER + "'"));
  for (const placeholder of ["__STAGING_SUPABASE_URL__", "__STAGING_SUPABASE_PUBLISHABLE_KEY__", "__STAGING_WORKER_URL__"]) {
    assert.ok(htmlSource.includes(placeholder), "Expected source placeholder missing: " + placeholder);
  }
});
