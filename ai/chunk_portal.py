#!/usr/bin/env python3
"""Chunk the Plexus HTML topic pages into chunks.jsonl (step 3).

Usage:  python chunk_portal.py [repo_root]
Needs:  pip install beautifulsoup4
"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup, Comment, Tag

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
OUT = Path("chunks.jsonl")

SOURCES = {  # folder -> "guide" value used to filter retrieval
    "clinician-guide": "clinician",
    "supervisor-guide": "supervisor",
    "release-notes-v01": "release-notes",
    "release-notes-v02": "release-notes",
}
EXCLUDE = set()  # nothing excluded: topic-editor-features.html is the real "Key Features" topic
MAX_WORDS = 400  # pages longer than this are split on headings
MIN_WORDS = 40   # thinner chunks are flagged for review
NAV_MAX_PROSE = 30  # a page of links plus up to this many words of intro is still navigation
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
BLOCKS = list(HEADINGS | {"p", "ul", "ol", "table", "pre", "div"})


def clean(s):
    return re.sub(r"\s+", " ", s).strip()


def words(s):
    return len(s.split())


def table_text(t):
    if "infoBox" in (t.get("class") or []):  # note/warning call-out box
        cell = t.select_one(".infoBoxText")
        img = t.find("img")
        label = (img.get("alt") if img else None) or "Note"
        return f"{label}: {clean(cell.get_text())}" if cell else ""
    rows = t.find_all("tr")
    headers = [clean(th.get_text()) for th in rows[0].find_all("th")] if rows else []
    lines = []
    for r in rows:
        cells = [clean(c.get_text()) for c in r.find_all("td")]
        if not cells:
            continue
        if len(headers) == len(cells):  # "Issue ID: PGX-31; Issue Description: ..."
            lines.append("; ".join(f"{h}: {c}" for h, c in zip(headers, cells)))
        else:
            lines.append(" | ".join(cells))
    return "\n".join(lines)


def list_text(el):
    ordered = el.name == "ol"
    items = el.find_all("li", recursive=False)
    return "\n".join(
        (f"{n}. " if ordered else "- ") + clean(li.get_text())
        for n, li in enumerate(items, 1)
    )


def render(sections):
    parts = []
    for heading, paras in sections:
        if heading:
            parts.append(f"## {heading}")
        parts.extend(paras)
    return "\n\n".join(parts)


def pack(sections):
    """One chunk per page; only split (on headings) if the page is long."""
    if words(render(sections)) <= MAX_WORDS:
        return [sections]
    groups, cur, n = [], [], 0
    for s in sections:
        w = words(render([s]))
        if cur and n + w > MAX_WORDS:
            groups.append(cur)
            cur, n = [], 0
        cur.append(s)
        n += w
    return groups + [cur]


def load_soup(path):
    return BeautifulSoup(path.read_text(encoding="utf-8"), "html.parser")


def nav_children(path):
    """Navigation page (a list of links to other topics, plus at most a short intro)?
    Returns (title, [child filenames], intro word count) or None."""
    soup = load_soup(path)
    title_el = soup.select_one("#pnlTitle")
    body = soup.select_one("#pnlTopicContentContainer")
    if not (title_el and body):
        return None
    for junk in body.select(".footer, script, style"):
        junk.decompose()
    links = body.select("li a[href]")
    files = [Path(a["href"].split("#")[0]).name for a in links
             if a["href"].split("#")[0].endswith(".html")]
    if not files:
        return None
    for a in links:
        a.decompose()
    prose = words(clean(body.get_text()))
    if prose > NAV_MAX_PROSE:  # real content too: keep it as a chunk
        return None
    return clean(title_el.get_text()), files, prose


def breadcrumb(name, parents, titles):
    chain = []
    while name in parents and len(chain) < 5:
        name = parents[name]
        chain.append(titles[name])
    return list(reversed(chain))


def parse_page(path, guide, folder, crumbs=()):
    soup = load_soup(path)
    title_el = soup.select_one("#pnlTitle")  # tag varies (h1/strong), id is stable
    body = soup.select_one("#pnlTopicContentContainer")
    if not (title_el and body):
        print(f"SKIP (no title/body): {path}")
        return []
    project = soup.select_one(".ArticleEditor_projectName")
    label = clean(project.get_text()) if project else guide
    title = clean(title_el.get_text())
    trail = " > ".join([*crumbs, title])  # e.g. "Electronic Health Record > Enter and review patient orders"

    for junk in body.select(".footer, script, style"):
        junk.decompose()
    for c in body.find_all(string=lambda s: isinstance(s, Comment)):
        c.extract()
    for br in body.find_all("br"):
        br.replace_with(" ")

    sections = [[None, []]]  # [heading, [paragraphs]]

    def add(kind, text):
        if not text:
            return
        if kind == "h":
            sections.append([text, []])
        else:
            sections[-1][1].append(text)

    def walk(node):
        for child in node.children:
            if not isinstance(child, Tag):
                add("p", clean(str(child)))
                continue
            n = child.name
            if n in HEADINGS:
                add("h", clean(child.get_text()))
            elif n == "table":
                add("p", table_text(child))
            elif n in ("ul", "ol"):
                add("p", list_text(child))
            elif n in ("p", "pre") or not child.find(BLOCKS):
                add("p", clean(child.get_text()))
            else:
                walk(child)

    walk(body)

    stem = path.stem
    if guide == "release-notes":
        ptype = "release-notes"
    elif stem.endswith("-task"):
        ptype = "task"
    elif stem.endswith("-concept"):
        ptype = "concept"
    else:
        ptype = "overview"

    groups = pack(sections)
    records = []
    for i, g in enumerate(groups, 1):
        content = render(g)
        if not content:
            print(f"SKIP (empty): {path}")
            continue
        suffix = f"-{i}" if len(groups) > 1 else ""
        assert len(content.encode()) < 8000, f"{path}: chunk too big for metadata"
        records.append({
            "id": f"{guide}-{stem}{suffix}"[:64],  # Vectorize ids max 64 bytes
            "embed_text": f"{label} - {trail}\n\n{content}",
            "metadata": {
                "guide": guide,
                "type": ptype,
                "title": title,
                "path": trail,
                "url": f"/{folder}/HTML/{path.name}",
                "content": content,
            },
        })
    return records


def main():
    records, navs = [], []
    for folder, guide in SOURCES.items():
        files = [p for p in sorted((ROOT / folder / "HTML").glob("*.html"))
                 if p.name not in EXCLUDE]
        found, parents, titles = [], {}, {}  # child file -> nav page file; nav page file -> title
        for p in files:
            nav = nav_children(p)
            if nav:
                titles[p.name] = nav[0]
                navs.append(f"{folder}/{p.name} ({nav[2]} words of intro dropped)")
                found.append((p.name, nav[1]))
        # a topic linked from several nav pages gets the most specific parent
        # (the one with the fewest children), not e.g. a broad "Getting started"
        for name, kids in sorted(found, key=lambda f: len(f[1])):
            for child in kids:
                parents.setdefault(child, name)
        for p in files:
            if p.name not in titles:  # nav pages become breadcrumbs, not chunks
                records += parse_page(p, guide, folder, breadcrumb(p.name, parents, titles))

    ids = [r["id"] for r in records]
    assert len(ids) == len(set(ids)), "duplicate chunk ids"
    with OUT.open("w", encoding="utf-8") as f:
        for r in records:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")

    print(f"{len(records)} chunks -> {OUT}")
    print(f"{len(navs)} navigation pages used as breadcrumbs, not indexed:")
    for n in navs:
        print(f"  {n}")
    for g in sorted({r["metadata"]["guide"] for r in records}):
        print(f"  {g}: {sum(r['metadata']['guide'] == g for r in records)}")
    print(f"\nThin chunks (<{MIN_WORDS} words) to review:")
    for r in records:
        w = words(r["metadata"]["content"])
        if w < MIN_WORDS:
            print(f"  {r['id']} ({w} words)")


if __name__ == "__main__":
    main()