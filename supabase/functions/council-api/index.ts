import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

Deno.serve(async (request: Request): Promise<Response> => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  const pathname = new URL(request.url).pathname;
  if (!pathname.endsWith("/sessions")) {
    return json({ error: "Not found" }, 404);
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!/^Bearer\s+\S+$/i.test(authorization)) {
    return json({ error: "Authentication required" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const apiKey = Deno.env.get("SUPABASE_ANON_KEY") ?? request.headers.get("apikey");
  if (!supabaseUrl || !apiKey) {
    return json({ error: "Supabase function configuration is incomplete" }, 500);
  }

  const contentLength = Number(request.headers.get("Content-Length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > 64 * 1024) {
    return json({ error: "Request body is too large" }, 413);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainObject(parsed)) return json({ error: "JSON object required" }, 400);
    body = parsed;
  } catch {
    return json({ error: "Body must be valid JSON" }, 400);
  }

  const workspaceId = body.workspace_id;
  const title = body.title;
  const researchQuestion = body.research_question;
  const settings = body.settings;
  const executionProfile = body.execution_profile ?? {};

  if (typeof workspaceId !== "string"
      || typeof title !== "string"
      || typeof researchQuestion !== "string"
      || !isPlainObject(settings)
      || !isPlainObject(executionProfile)) {
    return json({
      error: "workspace_id, title, research_question, settings, and execution_profile are required",
    }, 400);
  }

  try {
    const userResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: apiKey, Authorization: authorization },
    });
    if (!userResponse.ok) {
      return json({ error: "Invalid or expired Supabase session" }, 401);
    }

    const user = await userResponse.json();
    if (!user?.id) return json({ error: "Authenticated user could not be resolved" }, 401);

    const rpcResponse = await fetch(supabaseUrl + "/rest/v1/rpc/create_council_session", {
      method: "POST",
      headers: {
        apikey: apiKey,
        Authorization: authorization,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_workspace_id: workspaceId,
        p_title: title,
        p_research_question: researchQuestion,
        p_settings: settings,
        p_execution_profile: executionProfile,
      }),
    });

    const rpcResult: unknown = await rpcResponse.json().catch(() => null);
    if (!rpcResponse.ok) {
      const error = isPlainObject(rpcResult) ? rpcResult : {};
      const code = typeof error.code === "string" ? error.code : "";
      const message = typeof error.message === "string"
        ? error.message
        : "Could not create the council session";

      const status = code === "42501"
        ? 403
        : ["22023", "22P02", "23503", "23505", "23514"].includes(code)
        ? 400
        : 500;

      console.error("create_council_session RPC failed", { status: rpcResponse.status, code });
      return json({ error: message }, status);
    }

    return json({ data: rpcResult }, 201);
  } catch (error) {
    console.error("council-api request failed", String(error));
    return json({ error: "Unable to create the council session" }, 500);
  }
});