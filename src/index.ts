import { runAgent, type ChatMessage } from "./agent";
import { GUIDES, type Guide } from "./retrieval";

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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    // In production only /api/* reaches this code (run_worker_first); this is for safety.
    if (!pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    if (pathname !== "/api/chat") return json({ error: "Not found" }, 404);
    if (request.method !== "POST") return json({ error: "Use POST" }, 405);

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Request body must be JSON" }, 400);
    }

    const { messages, guide } = (body ?? {}) as { messages?: unknown; guide?: unknown };
    if (guide !== undefined && !GUIDES.includes(guide as Guide)) {
      return json({ error: `guide must be one of: ${GUIDES.join(", ")}` }, 400);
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

    try {
      return json(await runAgent(env, trimmed, guide as Guide | undefined));
    } catch (err) {
      console.error(err);
      return json({ error: "The assistant is unavailable right now." }, 502);
    }
  },
};