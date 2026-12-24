interface Env {
  APP_ENV: string;
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" }
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ status: "ok", service: "ucouncil-api", environment: env.APP_ENV });
    }

    if (url.pathname.startsWith("/v1/")) {
      return json(
        { error: "not_implemented", message: "API routes are not enabled in the foundation scaffold." },
        501
      );
    }

    return json({ error: "not_found" }, 404);
  }
} satisfies ExportedHandler<Env>;
