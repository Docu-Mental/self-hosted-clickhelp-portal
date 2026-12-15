import { runAgent, type ChatMessage } from "./agent";
import { GUIDES, type Guide } from "./retrieval";

export { DailyCap } from "./dailycap"; // Cloudflare finds the Durable Object class here

const MAX_MESSAGES = 10; // history kept per request (bounds API spend)
const MAX_CHARS = 2000;  // per message

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function isChatMessage(m: unknown): m is ChatMessage {
  if (typeof m !== "object" || m === null) return false;
  const { role, content } = m as Record<string, unknown>;
  return (role === "user" || role === "assistant") && typeof content === "string" && content.trim().length > 0;
}

// Asks Cloudflare whether this Turnstile token is genuine. Tokens are single-use.
async function verifyTurnstile(env: Env, token: string, ip: string | null): Promise<boolean> {
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET_KEY);
  form.append("response", token);
  if (ip) form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch (err) {
    console.error("Turnstile verification failed to run", err);
    return false; // if we can't verify, we don't serve
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    // In production only /api/* reaches this code (run_worker_first); this is for safety.
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname !== "/api/chat") return json({ error: "Not found" }, 404);
    if (request.method !== "POST") return json({ error: "Use POST" }, 405);

    // Cheap per-visitor throttle, checked before any other work.
    const ip = request.headers.get("CF-Connecting-IP");
    const { success } = await env.CHAT_LIMITER.limit({ key: ip ?? "local" });
    if (!success) {
      return new Response(
        JSON.stringify({ error: "Too many requests. Please wait a minute and try again." }),
        { status: 429, headers: { "content-type": "application/json; charset=utf-8", "retry-after": "60" } }
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Request body must be JSON" }, 400);
    }

    const { messages, guide, turnstileToken } = (body ?? {}) as {
      messages?: unknown;
      guide?: unknown;
      turnstileToken?: unknown;
    };

    // Verify the visitor before doing any expensive work.
    if (typeof turnstileToken !== "string" || turnstileToken.length === 0) {
      return json({ error: "Verification required" }, 403);
    }
    if (!(await verifyTurnstile(env, turnstileToken, ip))) {
      return json({ error: "Verification failed" }, 403);
    }

    if (guide !== undefined && !GUIDES.includes(guide as Guide)) {
      return json({ error: "guide must be clinician, supervisor or release-notes" }, 400);
    }
    if (!Array.isArray(messages) || !messages.every(isChatMessage)) {
      return json({ error: "messages must be an array of {role, content}" }, 400);
    }

    const trimmed = messages
      .slice(-MAX_MESSAGES)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
    while (trimmed.length > 0 && trimmed[0].role !== "user") trimmed.shift();
    if (trimmed.length === 0 || trimmed[trimmed.length - 1].role !== "user") {
      return json({ error: "The last message must be from the user" }, 400);
    }

    // Global daily cap: counted only for requests that will actually call Claude.
    const cap = env.DAILY_CAP.get(env.DAILY_CAP.idFromName("global"));
    if (!(await cap.hit(Number(env.DAILY_LIMIT)))) {
      return json({ error: "The demo has reached its daily limit. Please try again tomorrow." }, 503);
    }

    try {
      return json(await runAgent(env, trimmed, guide as Guide | undefined));
    } catch (err) {
      console.error(err);
      return json({ error: "The assistant is unavailable right now." }, 502);
    }
  },
};