export const GUIDES = ["clinician", "supervisor", "release-notes"] as const;
export type Guide = (typeof GUIDES)[number];

const EMBED_MODEL = "@cf/baai/bge-base-en-v1.5";

export interface Chunk {
  id: string;
  score?: number;
  guide: string;
  type: string;
  title: string;
  path: string;
  url: string;
  content: string;
}

// A role sees its own guide plus the release notes.
// "release-notes" alone means release notes only; no guide means everything.
function scopeFor(guide?: Guide): string[] | undefined {
  if (!guide) return undefined;
  if (guide === "release-notes") return ["release-notes"];
  return [guide, "release-notes"];
}

function toChunk(
  id: string,
  score: number | undefined,
  md: Record<string, unknown> | undefined
): Chunk {
  const m = md ?? {};
  return {
    id,
    score,
    guide: String(m.guide ?? ""),
    type: String(m.type ?? ""),
    title: String(m.title ?? ""),
    path: String(m.path ?? ""),
    url: String(m.url ?? ""),
    content: String(m.content ?? ""),
  };
}

// Must use the same pooling ("cls") that embed_portal.py used to index the chunks.
async function embedQuery(env: Env, text: string): Promise<number[]> {
  const res = (await env.AI.run(EMBED_MODEL, {
    text: [text],
    pooling: "cls",
  })) as unknown as { data: number[][] };
  return res.data[0];
}

export async function searchChunks(
  env: Env,
  query: string,
  guide?: Guide,
  topK = 4
): Promise<Chunk[]> {
  const vector = await embedQuery(env, query);
  const scope = scopeFor(guide);
  const result = await env.VECTORIZE.query(vector, {
    topK: Math.min(Math.max(topK, 1), 5),
    returnMetadata: "all",
    ...(scope ? { filter: { guide: { $in: scope } } } : {}),
  });
  return result.matches.map((m) =>
    toChunk(m.id, m.score, m.metadata as Record<string, unknown> | undefined)
  );
}

// Returns null if the id doesn't exist, or is outside the allowed scope.
export async function getChunk(
  env: Env,
  id: string,
  guide?: Guide
): Promise<Chunk | null> {
  const [vec] = await env.VECTORIZE.getByIds([id]);
  if (!vec) return null;
  const chunk = toChunk(vec.id, undefined, vec.metadata as Record<string, unknown> | undefined);
  const scope = scopeFor(guide);
  if (scope && !scope.includes(chunk.guide)) return null;
  return chunk;
}