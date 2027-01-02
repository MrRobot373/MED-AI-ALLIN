#!/usr/bin/env python3
"""Build docs/testing-guide.html: one offline page with the step-by-step guide, the Windows setup, the test plan
and the usability kit, where every step can be ticked and every test marked Pass / Fail / Blocked / N/A.

    python tools/qa/build_testing_guide.py

The Markdown files stay the source: edit them, then run this again. Results are kept in the browser (localStorage),
per test round, and can be exported as CSV (for Excel) and as a JSON backup.
"""

from __future__ import annotations

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs"
OUT = DOCS / "testing-guide.html"

# (id, tab label, file, how its parts become checkable)
SOURCES = [
    ("start", "Start here", "TESTING_GUIDE.md"),
    ("setup", "1 · Setup (Windows)", "SETUP_WINDOWS.md"),
    ("plan", "2 · Test plan", "TEST_PLAN.md"),
    ("round1", "3 · Round 1 fixes", "ROUND1_FIXES.md"),
    ("ux", "4 · Usability & screen reader", "USABILITY_TEST_KIT.md"),
]
FILE_TO_DOC = {f: d for d, _, f in SOURCES}
# tables whose first header cell is one of these become rows with a Pass / Fail / Blocked / N/A control
CHECK_HEADERS = {
    "plan": {"#", "ID", "Action", "Area", "Suite", "What"},
    "ux": {"#"},
    "setup": set(),
    "start": set(),
    "round1": set(),
}
# lists under these headings become checklists (besides "- [ ]" items, which always do)
CHECKLIST_HEADINGS = re.compile(r"screen-reader checklist", re.I)


def slug(text: str) -> str:
    """GitHub-style heading anchor."""
    t = re.sub(r"<[^>]+>", "", text)
    t = t.replace("`", "").lower().strip()
    t = re.sub(r"[^\w\- ]", "", t, flags=re.UNICODE)
    return t.replace(" ", "-")


def plain(md: str) -> str:
    t = re.sub(r"`([^`]*)`", r"\1", md)
    t = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", t)
    t = t.replace("**", "").replace("\\*", "*")
    return re.sub(r"\s+", " ", t).strip()


SHORT_ANCHOR = re.compile(r"^(S\d\d|[A-H]\d{1,2})\b[ .]")
PART_ANCHOR = re.compile(r"Part ([A-H])\b")


class Renderer:
    def __init__(self, doc: str):
        self.doc = doc
        self.items: list[dict] = []  # every checkable thing, in page order
        self.keys: set[str] = set()
        self.h2 = ""
        self.h3 = ""
        self.headings: list[tuple[int, str, str, str]] = []  # level, anchor, text, part key

    # ---------- inline ----------
    def link(self, url: str) -> str:
        if url.startswith("http"):
            return url
        path, _, frag = url.partition("#")
        name = Path(path).name if path else ""
        if not path:
            return f"#{self.doc}--{frag}"
        if name in FILE_TO_DOC:
            d = FILE_TO_DOC[name]
            return f"#{d}--{frag}" if frag else f"#{d}"
        return path + (f"#{frag}" if frag else "")  # other docs: relative to docs/

    def inline(self, md: str, autolink: bool = False) -> str:
        codes: list[str] = []

        def keep_code(m):
            codes.append(f"<code>{html.escape(m.group(1))}</code>")
            return f"\x00{len(codes) - 1}\x00"

        t = re.sub(r"`([^`]+)`", keep_code, md)
        t = t.replace("\\*", "\x01")
        links: list[str] = []

        def keep_link(m):
            label, url = m.group(1), m.group(2)
            href = self.link(url)
            ext = ' target="_blank" rel="noreferrer"' if href.startswith("http") else ""
            links.append(f'<a href="{html.escape(href)}"{ext}>{self.inline(label)}</a>')
            return f"\x02{len(links) - 1}\x02"

        t = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", keep_link, t)
        t = html.escape(t, quote=False)
        t = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", t)
        t = re.sub(r"(?<![\w*])\*(?!\s)([^*]+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", t)
        if autolink:  # the step-by-step page links the test IDs it names into the plan
            t = re.sub(r"\b(S\d\d)\b", r'<a href="#plan--\1" class="idlink">\1</a>', t)
            t = re.sub(r"\b(T-[A-Z]+-\d\d)\b", r'<a href="#plan--item-\1" class="idlink">\1</a>', t)
            t = re.sub(r"\b([BDEH]\d{1,2})\b(?![\w-])", r'<a href="#plan--\1" class="idlink">\1</a>', t)
            t = re.sub(r"\bPart ([A-H])\b", r'<a href="#plan--part-\1" class="idlink">Part \1</a>', t)
            t = re.sub(r'href="#plan--([A-Z]\d+)"', lambda m: f'href="#plan--{m.group(1).lower()}"', t)
            t = re.sub(r'href="#plan--part-([A-H])"', lambda m: f'href="#plan--part-{m.group(1).lower()}"', t)
        t = t.replace("\x01", "*")
        t = re.sub(r"\x02(\d+)\x02", lambda m: links[int(m.group(1))], t)
        return re.sub(r"\x00(\d+)\x00", lambda m: codes[int(m.group(1))], t)

    # ---------- items ----------
    def key(self, base: str) -> str:
        base = re.sub(r"[^A-Za-z0-9_.-]+", "-", base).strip("-")[:70] or "item"
        k, n = base, 2
        while k in self.keys:
            k, n = f"{base}~{n}", n + 1
        self.keys.add(k)
        return k

    def add_item(self, key: str, label: str, kind: str, ident: str = "", expected: str = "") -> str:
        self.items.append(
            {
                "key": key, "doc": self.doc, "part": self.h2, "section": self.h3 or self.h2, "id": ident,
                "label": label[:300], "expected": expected[:300], "kind": kind,
            }
        )
        return key

    # ---------- blocks ----------
    def heading(self, level: int, text: str) -> str:
        anchor = f"{self.doc}--{slug(text)}"
        extra = ""
        if level == 2:
            self.h2, self.h3 = plain(text), ""
            m = PART_ANCHOR.search(text)
            if m and self.doc == "plan":
                extra = f'<span id="{self.doc}--part-{m.group(1).lower()}"></span>'
        elif level == 3:
            self.h3 = plain(text)
            m = SHORT_ANCHOR.match(plain(text))
            if m:
                extra = f'<span id="{self.doc}--{m.group(1).lower()}"></span>'
        if level in (2, 3):
            self.headings.append((level, anchor, plain(text), self.h2))
        done = ""
        numbered = re.match(r"\d+\. |\d+\.\d+ ", plain(text)) is not None
        reference_only = re.search(r"where things are|troubleshooting|what you need", text, re.I)
        if self.doc == "setup" and level in (2, 3) and numbered and not reference_only:
            k = self.add_item(self.key("setup-" + slug(text)), "Done: " + plain(text), "check")
            done = f'<label class="secdone" data-key="{k}"><input type="checkbox"> done</label>'
        tag = f"h{level}"
        return f'{extra}<{tag} id="{anchor}">{self.inline(text)}{done}</{tag}>'

    def split_row(self, line: str) -> list[str]:
        s = line.strip()
        if s.startswith("|"):
            s = s[1:]
        if s.endswith("|"):
            s = s[:-1]
        cells, cur, in_code = [], "", False
        for i, ch in enumerate(s):
            if ch == "`":
                in_code = not in_code
            if ch == "|" and not in_code and (i == 0 or s[i - 1] != "\\"):
                cells.append(cur.strip())
                cur = ""
            else:
                cur += ch
        cells.append(cur.strip())
        return [c.replace("\\|", "|") for c in cells]

    def table(self, lines: list[str]) -> str:
        head = self.split_row(lines[0])
        rows = [self.split_row(x) for x in lines[2:]]
        checkable = head and head[0] in CHECK_HEADERS.get(self.doc, set())
        out = ['<div class="tablewrap"><table>', "<thead><tr>"]
        out += [f"<th>{self.inline(h)}</th>" for h in head]
        if checkable:
            out.append('<th class="rescol">Result</th>')
        out.append("</tr></thead><tbody>")
        scen = re.match(r"(S\d\d|E\d|[A-H]\d)", self.h3 or "")
        for r in rows:
            r = r + [""] * (len(head) - len(r))
            attrs = ""
            if checkable:
                first = plain(r[0])
                if head[0] == "ID":
                    ident = first
                elif head[0] == "#":
                    ident = f"{scen.group(1)}-{first}" if scen else f"{slug(self.h3 or self.h2)[:24]}-{first}"
                else:
                    ident = f"{(scen.group(1) + '-') if scen else ''}{first[:40]}"
                k = self.key(ident)
                label = " · ".join(plain(c) for c in r[1:-1]) if len(r) > 2 else plain(r[-1])
                exp_col = next((i for i, h in enumerate(head) if h.lower().startswith(("expected", "must"))), None)
                expected = plain(r[exp_col]) if exp_col is not None else ""
                self.add_item(k, label or first, "test", ident, expected)
                anchor = f' id="{self.doc}--item-{html.escape(ident)}"' if head[0] == "ID" else ""
                attrs = f' class="testrow" data-key="{k}"{anchor}'
            out.append(f"<tr{attrs}>" + "".join(f"<td>{self.inline(c)}</td>" for c in r))
            if checkable:
                out.append('<td class="rescol"></td>')
            out.append("</tr>")
        out.append("</tbody></table></div>")
        return "".join(out)

    def list_block(self, lines: list[str], ordered: bool, autolink: bool) -> str:
        items: list[str] = []
        for ln in lines:
            if re.match(r"^\s*(?:[-*]|\d+\.)\s+", ln):
                items.append(re.sub(r"^\s*(?:[-*]|\d+\.)\s+", "", ln))
            elif items:
                items[-1] += " " + ln.strip()
        start = re.match(r"^\s*(\d+)\.", lines[0])
        tag = "ol" if ordered else "ul"
        st = f' start="{start.group(1)}"' if ordered and start and start.group(1) != "1" else ""
        as_checklist = bool(CHECKLIST_HEADINGS.search(self.h2 + " " + self.h3))
        html_items = []
        is_check = False
        for it in items:
            m = re.match(r"^\[( |x)\]\s+(.*)", it)
            if m or as_checklist:
                is_check = True
                text = m.group(2) if m else it
                k = self.add_item(self.key("chk-" + self.doc + "-" + slug(plain(text))[:50]), plain(text), "check")
                html_items.append(
                    f'<li class="checkitem" data-key="{k}"><label><input type="checkbox">'
                    f"<span>{self.inline(text, autolink)}</span></label></li>"
                )
            else:
                html_items.append(f"<li>{self.inline(it, autolink)}</li>")
        cls = ' class="checklist"' if is_check else ""
        return f"<{tag}{st}{cls}>" + "".join(html_items) + f"</{tag}>"

    def render(self, md: str) -> str:
        lines = md.splitlines()
        out: list[str] = []
        i = 0
        autolink = self.doc == "start"
        while i < len(lines):
            ln = lines[i]
            if ln.startswith("```"):
                lang = ln[3:].strip()
                j = i + 1
                while j < len(lines) and not lines[j].startswith("```"):
                    j += 1
                code = "\n".join(lines[i + 1 : j])
                out.append(
                    f'<div class="code"><button class="copy" type="button">Copy</button>'
                    f'<pre data-lang="{html.escape(lang)}"><code>{html.escape(code)}</code></pre></div>'
                )
                i = j + 1
                continue
            m = re.match(r"^(#{1,4})\s+(.*)", ln)
            if m:
                level = len(m.group(1))
                if level == 1:
                    out.append(f'<h1 id="{self.doc}--top">{self.inline(m.group(2))}</h1>')
                else:
                    out.append(self.heading(level, m.group(2)))
                i += 1
                continue
            if ln.startswith("|"):
                j = i
                while j < len(lines) and lines[j].startswith("|"):
                    j += 1
                block = lines[i:j]
                out.append(self.table(block) if len(block) > 1 and re.match(r"^\|[\s:|-]+\|?$", block[1]) else "")
                i = j
                continue
            if ln.startswith(">"):
                j = i
                while j < len(lines) and lines[j].startswith(">"):
                    j += 1
                inner = "\n".join(re.sub(r"^> ?", "", x) for x in lines[i:j])
                out.append(f"<blockquote>{self.render(inner)}</blockquote>")
                i = j
                continue
            if re.match(r"^\s*(?:[-*]|\d+\.)\s+", ln):
                ordered = bool(re.match(r"^\s*\d+\.", ln))
                j = i + 1
                while j < len(lines) and (
                    re.match(r"^\s*(?:[-*]|\d+\.)\s+", lines[j]) or (lines[j].startswith("  ") and lines[j].strip())
                ):
                    j += 1
                out.append(self.list_block(lines[i:j], ordered, autolink))
                i = j
                continue
            if re.match(r"^-{3,}\s*$", ln):
                out.append("<hr>")
                i += 1
                continue
            if not ln.strip():
                i += 1
                continue
            j = i
            para = []
            while j < len(lines) and lines[j].strip() and not re.match(r"^(#|\||>|```|\s*(?:[-*]|\d+\.)\s|-{3,})", lines[j]):
                para.append(lines[j].strip())
                j += 1
            if not para:  # a line no rule took: show it as it is
                para, j = [ln.strip()], i + 1
            out.append(f"<p>{self.inline(' '.join(para), autolink)}</p>")
            i = j
        return "\n".join(out)


def build() -> str:
    docs_html, nav, all_items = [], [], []
    for doc, label, fname in SOURCES:
        r = Renderer(doc)
        body = r.render((DOCS / fname).read_text(encoding="utf-8"))
        all_items += r.items
        docs_html.append(f'<article class="doc" id="doc-{doc}" data-doc="{doc}" hidden>{body}</article>')
        sub = "".join(
            f'<a class="nav{lvl}" href="#{a}" data-part="{html.escape(part)}">{html.escape(t)}'
            + ('<span class="prog"></span>' if lvl == 2 else "")
            + "</a>"
            for lvl, a, t, part in r.headings
        )
        nav.append(
            f'<div class="navdoc" data-doc="{doc}"><a class="navtitle" href="#{doc}">{html.escape(label)}'
            f'<span class="prog"></span></a><div class="navsub">{sub}</div></div>'
        )
    data = json.dumps(all_items, ensure_ascii=False).replace("</", "<\\/")
    tabs = "".join(f'<a class="tab" href="#{d}" data-doc="{d}">{html.escape(lbl)}</a>' for d, lbl, _ in SOURCES)
    tabs += '<a class="tab" href="#results" data-doc="results">Results</a><a class="tab" href="#bugs" data-doc="bugs">Bug reports</a>'
    return (
        TEMPLATE.replace("%%TABS%%", tabs)
        .replace("%%NAV%%", "".join(nav))
        .replace("%%DOCS%%", "\n".join(docs_html))
        .replace("%%ITEMS%%", data)
    )


TEMPLATE = Path(__file__).with_name("testing_guide_template.html").read_text(encoding="utf-8")


def main() -> int:
    OUT.write_text(build(), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
