import { GUIDES, searchChunks, getChunk, type Chunk, type Guide } from "./retrieval";

// ---- Settings -------------------------------------------------------------
const MODEL = "claude-haiku-5-5"; // cheapest tier; switch to "claude-sonnet-5-5" if tool use is poor
const MAX_TOKENS = 1024;          // cap on each Claude reply
const MAX_TURNS = 6;              // cap on tool-use round trips per question
const SNIPPET_CHARS = 500;        // search_docs returns excerpts; get_topic returns everything

const SYSTEM_PROMPT = `You are the documentation assistant for Plexus CareFlow. Answer only from the Plexus CareFlow documentation, using the tools.

- If the message is not a question or request (a greeting, "test", or random text), do not call any tools. Reply with one short sentence inviting a question about Plexus CareFlow.
- Otherwise, call search_docs before answering any question about the product. Use get_topic to read a topic in full when an excerpt is not enough (for example, to give exact steps).
- Answer only from what the tools return. If the documentation doesn't contain the answer, say so. Don't use outside knowledge.
- If two searches don't find the answer, stop searching and reply in one sentence that you couldn't find it in the documentation. Never describe your searches or tools.
- Your documentation is limited to the user's own guide plus the release notes. Questions about release notes, new features and known issues are in scope.
- If the question is not about Plexus CareFlow, say you can only help with Plexus CareFlow documentation.
- Be concise. Use numbered steps for procedures.
- End every answer that uses documentation with a line listing the ids of the topics you relied on, in exactly this form: <sources>id1,id2</sources>
- Never write URLs, links or a list of sources in the answer text. The interface shows the sources from that last line.`;

// ---- Types ------------------------------------------------------------------
export interface ChatMessage { role: "user" | "assistant"; content: string }
export interface Source { title: string; path: string; url: string }
export interface AgentResult { answer: string; sources: Source[] }

type TextBlock = { type: "text"; text: string };
type ToolUseBlock = { type: "tool_use"; id: string; name: string; input: Record<string, unknown> };
type ToolResultBlock = { type: "tool_result"; tool_use_id: string; content: string; is_error?: boolean };
type ApiMessage = { role: "user" | "assistant"; content: string | Array<TextBlock | ToolUseBlock | ToolResultBlock> };
type ClaudeResponse = { content: Array<TextBlock | ToolUseBlock>; stop_reason: string };

// ---- Tool definitions (what Claude sees) -------------------------------------
const TOOLS = [
  {
    name: "search_docs",
    description:
      "Search the Plexus CareFlow documentation. Returns the best matching topics with id, title, path and a short excerpt. Use get_topic to read one in full.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "What to look for, phrased as a short search query." },
        guide: {
          type: "string",
          enum: [...GUIDES],
          description: "Optional: restrict the search to one guide.",
        },
      },
      required: ["query"],
    },
  },
  {
    name: "get_topic",
    description: "Return the full text of one documentation topic, by the id returned from search_docs.",
    input_schema: {
      type: "object",
      properties: { id: { type: "string", description: "Topic id, e.g. clinician-override-alert-task" } },
      required: ["id"],
    },
  },
];

// ---- Tool execution (what runs on our side) ----------------------------------
function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > SNIPPET_CHARS ? flat.slice(0, SNIPPET_CHARS) + "…" : flat;
}

async function runTool(
  env: Env,
  call: ToolUseBlock,
  lockedGuide: Guide | undefined,
  seen: Map<string, Chunk>
): Promise<string> {
  if (call.name === "search_docs") {
    const query = String(call.input.query ?? "").trim();
    if (!query) return "Error: query is required.";
    const requested = GUIDES.includes(call.input.guide as Guide) ? (call.input.guide as Guide) : undefined;
    const guide = lockedGuide ?? requested; // the request's guide always wins over Claude's
    const chunks = await searchChunks(env, query, guide, 4);
    if (chunks.length === 0) return "No results.";
    chunks.forEach((c) => seen.set(c.id, c));
    return chunks
      .map((c, i) => `[${i + 1}] id: ${c.id}\ntitle: ${c.title}\npath: ${c.path}\nexcerpt: ${excerpt(c.content)}`)
      .join("\n\n");
  }

  if (call.name === "get_topic") {
    const id = String(call.input.id ?? "").trim();
    const chunk = id ? await getChunk(env, id, lockedGuide) : null;
    if (!chunk) return "No topic with that id is available.";
    seen.set(chunk.id, chunk);
    return `id: ${chunk.id}\ntitle: ${chunk.title}\npath: ${chunk.path}\n\n${chunk.content}`;
  }

  return `Unknown tool: ${call.name}`;
}

// ---- Claude API call ---------------------------------------------------------
async function callClaude(env: Env, messages: ApiMessage[], allowTools: boolean): Promise<ClaudeResponse> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      ...(allowTools ? {} : { tool_choice: { type: "none" } }),
      messages,
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}: ${await res.text()}`);
  return (await res.json()) as ClaudeResponse;
}

// ---- Final answer: split text from the <sources> tag, map ids to metadata -------
function finish(content: ClaudeResponse["content"], seen: Map<string, Chunk>): AgentResult {
  const text = content
    .filter((b): b is TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  const tag = text.match(/<sources>([\s\S]*?)<\/sources>/i);
  const ids = tag ? tag[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
  const answer = text.replace(/<sources>[\s\S]*?<\/sources>/gi, "").trim();
  // Only ids that were really retrieved this request: Claude can't invent a source.
  const sources = [...new Set(ids)].flatMap((id) => {
    const c = seen.get(id);
    return c ? [{ title: c.title, path: c.path, url: c.url }] : [];
  });
  return { answer, sources };
}

// ---- The loop ------------------------------------------------------------------
export async function runAgent(env: Env, history: ChatMessage[], guide?: Guide): Promise<AgentResult> {
  const convo: ApiMessage[] = [...history];
  const seen = new Map<string, Chunk>();

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const isLastTurn = turn === MAX_TURNS - 1;
    const resp = await callClaude(env, convo, !isLastTurn); // last turn: no tools, must answer
    convo.push({ role: "assistant", content: resp.content });

    const toolCalls = resp.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
    if (toolCalls.length === 0) return finish(resp.content, seen); // Claude is done

    const results: ToolResultBlock[] = [];
    for (const call of toolCalls) {
      console.log("tool", call.name, JSON.stringify(call.input));
      try {
        results.push({ type: "tool_result", tool_use_id: call.id, content: await runTool(env, call, guide, seen) });
      } catch (err) {
        console.error(err);
        results.push({ type: "tool_result", tool_use_id: call.id, content: "Tool failed.", is_error: true });
      }
    }
    convo.push({ role: "user", content: results });
  }
  return { answer: "I couldn't finish looking that up. Please try rephrasing your question.", sources: [] };
}