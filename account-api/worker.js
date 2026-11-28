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
  status, headers: { ...corsHeaders(request, env), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
});
const encoder = new TextEncoder();
const bytesToB64Url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
const randomToken = () => { const bytes = crypto.getRandomValues(new Uint8Array(32)); return bytesToB64Url(bytes); };
const sha256 = async value => bytesToB64Url(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
const passwordHash = async password => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 310000 }, key, 256);
  return "pbkdf2$sha256$310000$" + bytesToB64Url(salt) + "$" + bytesToB64Url(bits);
};
const verifyPassword = async (password, stored) => {
  const parts = stored.split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2" || parts[1] !== "sha256") return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 100000 || iterations > 1000000) return false;
  const decode = value => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
  const salt = decode(parts[3]);
  const expected = decode(parts[4]);
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, expected.length * 8));
  if (bits.length !== expected.length) return false;
  let diff = 0; for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
};
const getSession = async (request, env) => {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token || token.length < 40) return null;
  const tokenHash = await sha256(token);
  return env.DB.prepare("SELECT s.id AS session_id, s.user_id, u.email, u.display_name, u.status FROM user_sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'active'").bind(tokenHash, new Date().toISOString()).first();
};
const issueSession = async (env, userId) => {
  const token = randomToken();
  const tokenHash = await sha256(token);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const sessionId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO user_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)").bind(sessionId, userId, tokenHash, expiresAt).run();
  return { token, expires_at: expiresAt };
};
const validEmail = value => typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = env.ALLOWED_ORIGIN || "";
    if (allowedOrigin && origin && origin !== allowedOrigin) return json(request, env, { error: "Origin not allowed." }, 403);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    if (request.method === "GET" && url.pathname === "/health") {
      try { await env.DB.prepare("SELECT 1 AS ok").first(); return json(request, env, { ok: true, service: "cherri-account-api", database: "connected", stage: "registration-preview" }); }
      catch (error) { console.error("Database health check failed", error); return json(request, env, { ok: false, service: "cherri-account-api", database: "unavailable" }, 503); }
    }
    if (request.method === "POST" && (url.pathname === "/api/register" || url.pathname === "/api/login")) {
      let body; try { body = await request.json(); } catch { return json(request, env, { error: "Request body must be valid JSON." }, 400); }
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (!validEmail(email)) return json(request, env, { error: "Enter a valid email address." }, 400);
      if (password.length < 12 || password.length > 256) return json(request, env, { error: "Password must be between 12 and 256 characters." }, 400);
      if (url.pathname === "/api/register") {
        const userId = crypto.randomUUID();
        const walletId = crypto.randomUUID();
        const passwordHashValue = await passwordHash(password);
        try {
          await env.DB.batch([
            env.DB.prepare("INSERT INTO users (id, email, password_hash, display_name) VALUES (?, ?, ?, ?)").bind(userId, email, passwordHashValue, typeof body.display_name === "string" ? body.display_name.trim().slice(0, 80) : null),
            env.DB.prepare("INSERT INTO wallets (id, user_id, balance) VALUES (?, ?, 0)").bind(walletId, userId)
          ]);
        } catch (error) { console.error("Registration failed", error); return json(request, env, { error: "An account with that email may already exist, or registration could not be completed." }, 409); }
        const session = await issueSession(env, userId);
        return json(request, env, { ok: true, user: { id: userId, email, display_name: typeof body.display_name === "string" ? body.display_name.trim().slice(0, 80) : null }, session, subscription: { status: "none", access: false }, wallet: { balance: 0 } }, 201);
      }
      const user = await env.DB.prepare("SELECT id, email, display_name, password_hash, status FROM users WHERE email = ?").bind(email).first();
      if (!user || user.status !== "active" || !(await verifyPassword(password, user.password_hash))) return json(request, env, { error: "Email or password is incorrect." }, 401);
      const session = await issueSession(env, user.id);
      return json(request, env, { ok: true, user: { id: user.id, email: user.email, display_name: user.display_name }, session }, 200);
    }
    if (request.method === "GET" && url.pathname === "/api/me") {
      const session = await getSession(request, env);
      if (!session) return json(request, env, { error: "Authentication required." }, 401);
      const subscription = await env.DB.prepare("SELECT s.status, s.current_period_end, p.name AS plan_name FROM subscriptions s JOIN subscription_plans p ON p.id = s.plan_id WHERE s.user_id = ? ORDER BY s.created_at DESC LIMIT 1").bind(session.user_id).first();
      const wallet = await env.DB.prepare("SELECT balance FROM wallets WHERE user_id = ?").bind(session.user_id).first();
      const active = subscription && subscription.status === "active" && subscription.current_period_end && subscription.current_period_end > new Date().toISOString();
      return json(request, env, { user: { id: session.user_id, email: session.email, display_name: session.display_name }, subscription: subscription || { status: "none", access: false }, access: Boolean(active), wallet: { balance: wallet?.balance || 0 } });
    }
    if (request.method === "POST" && url.pathname === "/api/logout") {
      const session = await getSession(request, env);
      if (!session) return json(request, env, { ok: true });
      await env.DB.prepare("UPDATE user_sessions SET revoked_at = ? WHERE id = ?").bind(new Date().toISOString(), session.session_id).run();
      return json(request, env, { ok: true });
    }
    if (request.method === "GET" && url.pathname === "/api/catalog") {
      try {
        const [plans, packages] = await Promise.all([
          env.DB.prepare("SELECT id, name, slug, price_minor, currency, billing_interval, interval_count FROM subscription_plans WHERE active = 1 ORDER BY price_minor").all(),
          env.DB.prepare("SELECT id, name, credits, price_minor, currency FROM credit_packages WHERE active = 1 ORDER BY price_minor").all()
        ]);
        return json(request, env, { subscription_plans: plans.results || [], credit_packages: packages.results || [] });
      } catch (error) { console.error("Catalog query failed", error); return json(request, env, { error: "Catalog is temporarily unavailable." }, 503); }
    }
    if (url.pathname.startsWith("/api/")) return json(request, env, { error: "This account endpoint has not been implemented yet.", stage: "registration-preview" }, 501);
    return json(request, env, { error: "Not found." }, 404);
  }
};
