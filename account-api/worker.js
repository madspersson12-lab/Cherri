const corsHeaders = (request, env) => {
  const requestOrigin = request.headers.get("Origin") || "";
  const allowedOrigin = env.ALLOWED_ORIGIN || "";
  const originAllowed = !allowedOrigin || requestOrigin === allowedOrigin;

  return {
    "Access-Control-Allow-Origin": originAllowed ? (allowedOrigin || requestOrigin || "*") : "null",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
};

const json = (request, env, data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    ...corsHeaders(request, env),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  }
});

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "";

    if (allowedOrigin && origin && origin !== allowedOrigin) {
      return json(request, env, { error: "Origin not allowed." }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (request.method === "GET" && url.pathname === "/health") {
      try {
        await env.DB.prepare("SELECT 1 AS ok").first();
        return json(request, env, {
          ok: true,
          service: "cherri-account-api",
          database: "connected",
          stage: "foundation"
        });
      } catch (error) {
        console.error("Database health check failed", error);
        return json(request, env, {
          ok: false,
          service: "cherri-account-api",
          database: "unavailable"
        }, 503);
      }
    }

    if (request.method === "GET" && url.pathname === "/api/catalog") {
      try {
        const [plans, packages] = await Promise.all([
          env.DB.prepare(
            "SELECT id, name, slug, price_minor, currency, billing_interval, interval_count FROM subscription_plans WHERE active = 1 ORDER BY price_minor"
          ).all(),
          env.DB.prepare(
            "SELECT id, name, credits, price_minor, currency FROM credit_packages WHERE active = 1 ORDER BY price_minor"
          ).all()
        ]);

        return json(request, env, {
          subscription_plans: plans.results || [],
          credit_packages: packages.results || []
        });
      } catch (error) {
        console.error("Catalog query failed", error);
        return json(request, env, { error: "Catalog is temporarily unavailable." }, 503);
      }
    }

    if (url.pathname.startsWith("/api/")) {
      return json(request, env, {
        error: "This account endpoint has not been implemented yet.",
        stage: "foundation"
      }, 501);
    }

    return json(request, env, { error: "Not found." }, 404);
  }
};
