#!/usr/bin/env python3
"""Step 5: embed chunks.jsonl with Workers AI and upsert into Vectorize.

  python embed_portal.py upsert [chunks.jsonl]
  python embed_portal.py query "your question" [clinician|supervisor|release-notes]

Needs: pip install requests
Env:   CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN
"""
import json
import os
import sys
from pathlib import Path

import requests

INDEX = "portal-docs"
MODEL = "@cf/baai/bge-base-en-v1.5"
POOLING = "cls"  # the chat function MUST use the same pooling when it embeds questions
DIMS = 768
BATCH = 20
MAX_WORDS = 350  # model limit is 512 tokens, roughly 1.4 tokens per word

ACCOUNT = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()  # strip: cmd keeps a space typed after "="
TOKEN = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
if not (ACCOUNT and TOKEN):
    sys.exit("Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN first.")
BASE = f"https://api.cloudflare.com/client/v4/accounts/{ACCOUNT}"
AUTH = {"Authorization": f"Bearer {TOKEN}"}


def call(url, headers=None, **kw):
    r = requests.post(url, headers={**AUTH, **(headers or {})}, timeout=120, **kw)
    if not r.ok:
        sys.exit(f"HTTP {r.status_code} from {url}\n{r.text}")
    body = r.json()
    if not body.get("success", False):
        sys.exit(f"API error: {body.get('errors')}")
    return body["result"]


def embed(texts):
    result = call(f"{BASE}/ai/run/{MODEL}", json={"text": texts, "pooling": POOLING})
    data = result["data"]
    assert len(data) == len(texts) and all(len(v) == DIMS for v in data), \
        "unexpected embedding shape"
    return data


def upsert(path):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    chunks = [json.loads(line) for line in lines if line.strip()]
    for c in chunks:
        w = len(c["embed_text"].split())
        if w > MAX_WORDS:
            print(f"WARNING: {c['id']} has {w} words and may be truncated by the model")

    vectors = []
    for i in range(0, len(chunks), BATCH):
        batch = chunks[i:i + BATCH]
        for c, v in zip(batch, embed([c["embed_text"] for c in batch])):
            vectors.append({"id": c["id"], "values": v, "metadata": c["metadata"]})
        print(f"embedded {len(vectors)}/{len(chunks)}")

    ndjson = "\n".join(json.dumps(v, ensure_ascii=False) for v in vectors) + "\n"
    result = call(
        f"{BASE}/vectorize/v2/indexes/{INDEX}/upsert",
        headers={"Content-Type": "application/x-ndjson"},
        data=ndjson.encode("utf-8"),
    )
    print(f"upsert queued, mutation id: {result.get('mutationId')}")


def query(question, guide=None):
    body = {"vector": embed([question])[0], "topK": 3, "returnMetadata": "all"}
    if guide:
        body["filter"] = {"guide": guide}
    matches = call(f"{BASE}/vectorize/v2/indexes/{INDEX}/query", json=body)["matches"]
    if not matches:
        print("no matches")
    for m in matches:
        print(f"{m['score']:.3f}  {m['id']}\n       {m['metadata']['path']}")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["upsert"]:
        upsert(args[1] if len(args) > 1 else "chunks.jsonl")
    elif args[:1] == ["query"] and len(args) >= 2:
        query(args[1], args[2] if len(args) > 2 else None)
    else:
        sys.exit(__doc__)