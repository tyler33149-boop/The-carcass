#!/usr/bin/env python3
"""Static checks for the live page and its CX modules (the rules are in live/src/CONTRACT.md).

  python3 tools/qa/check_live.py [--page live/carcass-live.html] [--src live/src]

- every inline <script> in the page parses (node: classic scripts with vm.Script, module scripts with --check)
- the cx-css and cx-js slots exist and hold exactly what tools/build_live.py builds from --src right now
- no "<!--" and no "</script" inside the cx-js slot, and a browser ends that slot where build_live.py thinks it ends
- every module file CONTRACT.md names exists (a missing one is a warning while the teams are still working)
- each .js module parses on its own, exports through window.CX, assigns no other window.* name, loads no outside
  URL, and touches localStorage / sessionStorage only inside a try block (a warning)
- each .css module has no "</style", closes its comments and braces, and loads no outside URL
- the page as built stays within its size budget (warn over 1.2 MB, fail over 2 MB)

Prints a PASS / WARN / FAIL table; exit 1 if anything fails. Standard library only, plus node for parsing.
"""
import argparse
import importlib.util
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent.parent
MB = 1024 * 1024
WARN_BYTES, FAIL_BYTES = int(1.2 * MB), 2 * MB
RANK = {"PASS": 0, "WARN": 1, "FAIL": 2}
WS = "\t\n\f\r "


def line_of(text: str, off: int) -> int:
    return text.count("\n", 0, off) + 1


# ---- HTML: find the elements a browser sees, with the text of raw-text elements (script, style, ...) ---------------

RAW = {"script", "style", "xmp", "iframe", "noembed", "noframes", "noscript", "textarea", "title", "plaintext"}
_TAGNAME = re.compile(r"[A-Za-z][^\t\n\f\r />]*")
_ATTRNAME = re.compile(r"[^\t\n\f\r />=]+")
_UNQUOTED = re.compile(r"[^\t\n\f\r >]*")
_LT_GT = re.compile(r"[<>]")


def _close(t: str, i: int) -> int:   # index just past the next ">"
    k = t.find(">", i)
    return len(t) if k < 0 else k + 1


def _end_tag(t: str, i: int, name: str) -> bool:   # "</name" + a delimiter at i (any letter case)
    k = i + 2 + len(name)
    return t.startswith("</", i) and t[i + 2:k].lower() == name and k < len(t) and t[k] in WS + "/>"


def _start_tag(t: str, i: int, name: str) -> bool:   # "<name" + a delimiter at i
    k = i + 1 + len(name)
    return t[i + 1:k].lower() == name and k < len(t) and t[k] in WS + "/>"


def script_end(t: str, i: int) -> tuple[int, int]:
    """Where a <script>'s text ends (and its end tag), the way a browser tokenizes it: the HTML "script data" states,
    including the escaped states that a "<!--" opens, in which "<script>" ... "</script>" does NOT end the element."""
    n, state, floor = len(t), "data", i
    while i < n:
        if state == "data":
            j = t.find("<", i)
            if j < 0:
                return n, n
            if _end_tag(t, j, "script"):
                return j, _close(t, j)
            if t.startswith("<!--", j):
                state, floor, i = "escaped", j + 2, j + 4   # the "--" of "<!--" counts towards a closing "-->"
            else:
                i = j + 1
            continue
        m = _LT_GT.search(t, i)
        if not m:
            return n, n
        j = m.start()
        if t[j] == ">":
            if j - 2 >= floor and t[j - 2:j] == "--":
                state = "data"
            i = j + 1
        elif state == "escaped" and _end_tag(t, j, "script"):
            return j, _close(t, j)
        elif state == "escaped" and _start_tag(t, j, "script"):
            state, i = "double", j + 8
            floor = i
        elif state == "double" and _end_tag(t, j, "script"):
            state, i = "escaped", j + 9
            floor = i
        else:
            i = j + 1
    return n, n


def rawtext_end(t: str, i: int, name: str) -> tuple[int, int]:
    m = re.compile(r"</%s[\t\n\f\r />]" % name, re.I).search(t, i)
    return (len(t), len(t)) if not m else (m.start(), _close(t, m.start()))


def parse_attrs(t: str, i: int) -> tuple[dict, int]:
    """The attributes of a start tag whose name ends at i, and the index just past its ">"."""
    attrs, n = {}, len(t)
    while i < n:
        while i < n and t[i] in WS + "/":
            i += 1
        if i >= n:
            break
        if t[i] == ">":
            return attrs, i + 1
        m = _ATTRNAME.match(t, i)
        if not m:
            i += 1
            continue
        name, i = m.group(0).lower(), m.end()
        j, val = i, ""
        while j < n and t[j] in WS:
            j += 1
        if j < n and t[j] == "=":
            j += 1
            while j < n and t[j] in WS:
                j += 1
            if j < n and t[j] in "\"'":
                k = t.find(t[j], j + 1)
                k = n if k < 0 else k
                val, i = t[j + 1:k], k + 1
            else:
                m2 = _UNQUOTED.match(t, j)
                val, i = m2.group(0), m2.end()
        attrs.setdefault(name, val)
    return attrs, n


def elements(t: str) -> list[dict]:
    """Raw-text elements (script, style, ...) in document order: tag, attrs, start, cstart/cend (their text), end."""
    out, i, n = [], 0, len(t)
    while True:
        j = t.find("<", i)
        if j < 0:
            return out
        if t.startswith("<!--", j):   # a comment; "<!-->" and "<!--->" close at once
            if t.startswith(">", j + 4):
                i = j + 5
            elif t.startswith("->", j + 4):
                i = j + 6
            else:
                ends = [(k, w) for k, w in ((t.find("-->", j + 4), 3), (t.find("--!>", j + 4), 4)) if k >= 0]
                i = n if not ends else sum(min(ends))
            continue
        if t.startswith(("</", "<!", "<?"), j):   # an end tag, a doctype or a bogus comment
            i = _close(t, j + 1)
            continue
        m = _TAGNAME.match(t, j + 1)
        if not m:
            i = j + 1
            continue
        name = m.group(0).lower()
        attrs, k = parse_attrs(t, m.end())
        if name not in RAW:
            i = k
            continue
        if name == "plaintext":
            cend = end = n
        elif name == "script":
            cend, end = script_end(t, k)
        else:
            cend, end = rawtext_end(t, k, name)
        out.append({"tag": name, "attrs": attrs, "start": j, "cstart": k, "cend": cend, "end": end})
        i = end


# ---- JS and CSS: tell code from comments and strings ------------------------------------------------------------

_WORD = re.compile(r"[A-Za-z0-9_$\u0080-￿]+")
REGEX_AFTER = {"return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"}
CODE, COMMENT, STRING = ord("C"), ord("M"), ord("S")


def js_scan(src: str) -> tuple[bytearray, list]:
    """Label every character of a JS source C (code), M (comment) or S (string, template text, regex literal), and
    list each use of localStorage / sessionStorage in code with whether it sits inside a try { } block.
    A lexer, not a parser: enough to tell comments and strings from code in ordinary module code."""
    n, mask = len(src), bytearray(b"C") * len(src)
    braces, uses, prev, want_try, i = [], [], "", False, 0

    def template_text(i: int) -> tuple[int, bool]:   # from inside a template literal: (index after it, ended at ${ ?)
        while i < n:
            c = src[i]
            if c == "\\":
                i += 2
            elif c == "`":
                return i + 1, False
            elif c == "$" and src.startswith("${", i):
                return i + 2, True
            else:
                i += 1
        return n, False

    while i < n:
        c = src[i]
        if c in " \t\r\n\f\v ﻿  ":
            i += 1
        elif src.startswith("//", i):
            j = src.find("\n", i)
            j = n if j < 0 else j
            mask[i:j] = b"M" * (j - i)
            i = j
        elif src.startswith("/*", i):
            j = src.find("*/", i + 2)
            j = n if j < 0 else j + 2
            mask[i:j] = b"M" * (j - i)
            i = j
        elif c in "'\"":
            j = i + 1
            while j < n and src[j] != c and src[j] != "\n":
                j += 2 if src[j] == "\\" else 1
            j = min(n, j + 1)
            mask[i:j] = b"S" * (j - i)
            i, prev = j, "a"
        elif c == "`" or (c == "}" and braces and braces[-1] == "tpl"):
            if c == "}":
                braces.pop()
            j, sub = template_text(i + 1)
            mask[i:j] = b"S" * (j - i)
            if sub:
                braces.append("tpl")
            i, prev = j, "(" if sub else "a"
        else:
            if c == "/" and (prev == "" or prev in REGEX_AFTER or (len(prev) == 1 and prev in "(,=:[!&|?{};+-*%<>~^}")):
                j, in_class = i + 1, False
                while j < n and src[j] != "\n":
                    ch = src[j]
                    if ch == "\\":
                        j += 2
                        continue
                    if ch == "[":
                        in_class = True
                    elif ch == "]":
                        in_class = False
                    elif ch == "/" and not in_class:
                        break
                    j += 1
                if j < n and src[j] == "/":   # a regex literal (else it was a division after all)
                    j += 1
                    while j < n and (src[j].isalnum() or src[j] in "_$"):
                        j += 1
                    mask[i:j] = b"S" * (j - i)
                    i, prev = j, "a"
                    continue
            m = _WORD.match(src, i)
            if m:
                w = m.group(0)
                if w in ("localStorage", "sessionStorage"):
                    uses.append((i, w, "try" in braces))
                want_try = w == "try"
                prev = w if w in REGEX_AFTER else "a"
                i = m.end()
                continue
            if c == "{":
                braces.append("try" if want_try else "{")
            elif c == "}" and braces:
                braces.pop()
            want_try, prev = False, c
            i += 1
    return mask, uses


def css_scan(src: str) -> tuple[bytearray, bool]:
    """Label CSS characters C / M / S; also say whether a comment is left open (it would swallow later modules)."""
    n, mask, i, open_comment = len(src), bytearray(b"C") * len(src), 0, False
    while i < n:
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            open_comment = j < 0
            j = n if j < 0 else j + 2
            mask[i:j] = b"M" * (j - i)
            i = j
        elif src[i] in "'\"":
            q, j = src[i], i + 1
            while j < n and src[j] != q and src[j] != "\n":
                j += 2 if src[j] == "\\" else 1
            j = min(n, j + 1)
            mask[i:j] = b"S" * (j - i)
            i = j
        else:
            i += 1
    return mask, open_comment


def code_only(src: str, mask: bytearray) -> str:   # comments and strings blanked, offsets and lines kept
    return "".join(c if m == CODE or c == "\n" else " " for c, m in zip(src, mask))


# ---- node: does it parse? ---------------------------------------------------------------------------------------

NODE_CLASSIC = r"""
const fs = require('fs'), vm = require('vm');
const files = JSON.parse(fs.readFileSync(process.argv[1], 'utf8'));
process.stdout.write(JSON.stringify(files.map(f => {
  try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }); return null; }
  catch (e) { const m = /^.*:(\d+)\r?\n/.exec(String(e.stack)); return { message: `${e.name}: ${e.message}`, line: m ? Number(m[1]) : null }; }
})));
"""


class Node:
    def __init__(self):
        self.exe = shutil.which("node")
        self.tmp = tempfile.TemporaryDirectory(prefix="check-live-")
        self.count = 0
        self.why = None if self.exe else "node is not on PATH"

    def _file(self, text: str, ext: str) -> str:
        self.count += 1
        p = pathlib.Path(self.tmp.name) / f"s{self.count}{ext}"
        p.write_text(text, encoding="utf-8")
        return str(p)

    def classic(self, sources: list[str]) -> list:
        """For each source: None if it compiles as a classic script, else {message, line}; or a string if node can't run."""
        if not self.exe:
            return [self.why] * len(sources)
        manifest = self._file(json.dumps([self._file(s, ".js") for s in sources]), ".json")
        try:
            r = subprocess.run([self.exe, "--input-type=commonjs", "-e", NODE_CLASSIC, manifest], capture_output=True, text=True, timeout=180, cwd=self.tmp.name)
            out = json.loads(r.stdout)
            if not isinstance(out, list) or len(out) != len(sources):   # never let a check go missing silently
                raise ValueError(f"unexpected answer: {r.stdout[:200]!r} {r.stderr[:200]!r}")
            return out
        except subprocess.TimeoutExpired:
            return ["node timed out"] * len(sources)
        except (ValueError, OSError) as e:
            return [f"node failed: {e}"] * len(sources)

    def module(self, source: str):
        if not self.exe:
            return self.why
        f = self._file(source, ".mjs")
        try:
            r = subprocess.run([self.exe, "--check", f], capture_output=True, text=True, timeout=120, cwd=self.tmp.name)
        except subprocess.TimeoutExpired:
            return "node timed out"
        if r.returncode == 0:
            return None
        m = re.match(r"^.*:(\d+)\r?\n", r.stderr)
        err = next((ln for ln in r.stderr.splitlines() if re.match(r"^\w*Error\b", ln)), r.stderr.strip().splitlines()[-1] if r.stderr.strip() else "error")
        return {"message": err, "line": int(m.group(1)) if m else None}


# ---- the checks ---------------------------------------------------------------------------------------------------

JS_TYPES = {"", "text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript", "application/x-javascript",
            "application/x-ecmascript", "text/x-javascript", "text/x-ecmascript", "text/jscript", "text/livescript"} | {f"text/javascript1.{k}" for k in range(6)}
JSON_TYPES = {"application/json", "application/ld+json", "importmap", "speculationrules"}
MARKER = re.compile(r"^/\* (\d\d-[\w.-]+\.(?:js|css)) \*/$", re.M)
URL = re.compile(r"https?://[^\s'\"`<>)\\]+", re.I)
XML_NS = re.compile(r"https?://www\.w3\.org/(2000/svg|1999/xlink|1999/xhtml|1998/Math/MathML|XML/1998/namespace|2000/xmlns)\b", re.I)
FIRST_LINE = re.compile(r"const\s+CX\s*=\s*window\s*\.\s*CX\s*=\s*window\s*\.\s*CX\s*\|\|\s*\{\s*\}")
EXPORTS = re.compile(r"(?<![\w$])CX\s*(?:\.\s*[A-Za-z_$][\w$]*|\[[^\]\n]*\])\s*(?:=(?![=>])|\|\|=|\?\?=|&&=)|\bObject\s*\.\s*assign\s*\(\s*(?:window\s*\.\s*)?CX\b")
ASSIGN = r"\s*(?:=(?![=>])|\+=|-=|\*\*?=|/=|%=|<<=|>>>?=|&&?=|\|\|?=|\^=|\?\?=)"
WIN_DOT = re.compile(r"(?<![\w$.])(window|globalThis)\s*\.\s*([A-Za-z_$][\w$]*)" + ASSIGN)
WIN_KEY = re.compile(r"(?<![\w$.])(window|globalThis)\s*\[\s*(['\"`])([^'\"`\n]*)\2\s*\]" + ASSIGN)
WIN_COMPUTED = re.compile(r"(?<![\w$.])(window|globalThis)\s*\[\s*([^\]'\"`\n]+)\]" + ASSIGN)
WIN_DEFINE = re.compile(r"\bObject\s*\.\s*(assign|defineProperty|defineProperties)\s*\(\s*(window|globalThis)\b")


class Table:
    def __init__(self):
        self.rows = []

    def add(self, status: str, check: str, *details: str):
        self.rows.append((status, check, [d for d in details if d] or [""]))

    def worst(self, issues: list) -> str:
        return max((s for s, _ in issues), key=RANK.get, default="PASS")

    def print(self, head: str) -> int:
        print(head)
        print(f"{'STATUS':<7} {'CHECK':<36} DETAIL")
        for status, check, details in self.rows:
            print(f"{status:<7} {check:<36} {details[0]}")
            for d in details[1:]:
                print(f"{'':<7} {'':<36} {d}")
        n = {k: sum(1 for r in self.rows if r[0] == k) for k in RANK}
        result = "FAIL" if n["FAIL"] else "WARN" if n["WARN"] else "PASS"
        print(f"RESULT  {result}: {n['FAIL']} failed, {n['WARN']} warnings, {n['PASS']} passed")
        return 1 if n["FAIL"] else 0


def module_at(slot_text: str, off: int):
    """The /* NN-name.js */ marker of the module whose built text holds this slot offset, or None. A module runs to the
    next marker; the last one runs to the first "</script" after it (where build_live.py ends the slot)."""
    marks = list(MARKER.finditer(slot_text))
    for k, m in enumerate(marks):
        if k + 1 < len(marks):
            end = marks[k + 1].start()
        else:
            end = slot_text.lower().find("</script", m.end())
            end = len(slot_text) if end < 0 else end
        if m.start() <= off < end:
            return m
    return None


def where_in_page(page: str, el: dict, script_line: int) -> str:
    """A line of a script's text -> 'page line N' plus the module it belongs to, if the script is the cx-js slot."""
    pline = line_of(page, el["cstart"]) + script_line - 1
    if el["attrs"].get("id") == "cx-js":
        text = page[el["cstart"]:el["cend"]]
        off = sum(len(x) + 1 for x in text.split("\n")[:script_line - 1])
        m = module_at(text, off)
        if m:
            return f"page line {pline} = {m.group(1)} line {pline - line_of(page, el['cstart'] + m.start()) - 1} (as built)"
    return f"page line {pline}"


def check_scripts(T: Table, page: str, els: list, node: Node):
    classic, modules, k = [], [], 0
    for e in (e for e in els if e["tag"] == "script"):
        typ, text = e["attrs"].get("type", "").strip().lower(), page[e["cstart"]:e["cend"]]
        where = f"page line {line_of(page, e['cstart'])}, {len(text):,} chars"
        if "src" in e["attrs"]:
            if text.strip():
                T.add("WARN", f"script src={e['attrs']['src'][:20]}", f"has a src and inline text; browsers ignore the text ({where})")
            continue
        k += 1
        name = f"inline script {k}" + (f" (#{e['attrs']['id']})" if e["attrs"].get("id") else "")
        if typ in JSON_TYPES:
            try:
                json.loads(text)
                T.add("PASS", f"{name} parses", f"{where}, {typ}")
            except ValueError as err:
                T.add("FAIL", f"{name} parses", f"{where}, {typ}: invalid JSON: {err}")
        elif typ == "module":
            modules.append((name, e, where, text))
        elif typ in JS_TYPES:
            classic.append((name, e, where, text))
        else:
            T.add("PASS", f"{name} skipped", f"{where}, type={typ} is not run by browsers")
    results = node.classic([x[3] for x in classic]) if classic else []
    for (name, e, where, _), res in zip(classic, results):
        script_report(T, page, name, e, where, "classic", res)
    for name, e, where, text in modules:
        script_report(T, page, name, e, where, "module", node.module(text))


def script_report(T: Table, page: str, name: str, e: dict, where: str, kind: str, res):
    if res is None:
        T.add("PASS", f"{name} parses", f"{where}, {kind}")
    elif isinstance(res, str):
        T.add("WARN", f"{name} parses", f"NOT VERIFIED: {res} ({where})")
    else:
        at = where_in_page(page, e, res["line"]) if res.get("line") else "line unknown"
        T.add("FAIL", f"{name} parses", f"{res['message']} at {at}", f"({where}, {kind})")


def check_slots(T: Table, page: str, els: list):
    css = re.search(r'(<style id="cx-css">)(.*?)(</style>)', page, re.S)   # exactly as build_live.py finds them
    js = re.search(r'(<script id="cx-js">)(.*?)(</script>)', page, re.S)
    if css:
        n = len(MARKER.findall(css.group(2)))
        T.add("PASS", "cx-css slot", f"present at page line {line_of(page, css.start())}, {n} module{'s' * (n != 1)}")
    else:
        T.add("FAIL", "cx-css slot", 'missing: the page needs <style id="cx-css"></style> for tools/build_live.py')
    el = next((e for e in els if e["tag"] == "script" and e["attrs"].get("id") == "cx-js"), None)
    if not js or not el:
        T.add("FAIL", "cx-js slot", 'missing: the page needs <script id="cx-js"></script> for tools/build_live.py')
        return
    text, issues = page[el["cstart"]:el["cend"]], []
    for m in re.finditer(r"<!--|</script", text, re.I):
        mod = module_at(text, m.start())
        issues.append(("FAIL", f'"{m.group(0)}" at page line {line_of(page, el["cstart"] + m.start())}' + (f" (in {mod.group(1)})" if mod else "")))
    if el["cend"] != js.start(3):
        issues.append(("FAIL", f"a browser ends the slot at page line {line_of(page, el['cend'])}, build_live.py at line {line_of(page, js.start(3))} "
                               '(a "<!--" puts the browser in the script\'s escaped state)'))
    after = page[el["end"]:el["end"] + 200].lstrip()
    if after and not after.startswith("<"):
        issues.append(("FAIL", f"text follows the slot's end tag at page line {line_of(page, el['end'])}: was it cut short by a \"</script\"?"))
    n = len(MARKER.findall(text))
    ok = f'present at page line {line_of(page, el["start"])}, {n} module{"s" * (n != 1)}, no "<!--" or "</script"'
    T.add(T.worst(issues), "cx-js slot", *([m for _, m in issues] or [ok]))


def module_chunks(src: pathlib.Path) -> tuple[dict, dict]:
    """What build_live.py puts in the slots for each module file (name -> exact text)."""
    js, css = {}, {}
    for p in sorted(src.glob("*.css")):
        try:
            css[p.name] = f"/* {p.name} */\n{p.read_text(encoding='utf-8').strip()}"
        except (OSError, UnicodeError):
            css[p.name] = None
    for p in sorted(src.glob("*.js")):
        try:
            js[p.name] = f"/* {p.name} */\n;(function () {{\n{p.read_text(encoding='utf-8').strip()}\n}})();"
        except (OSError, UnicodeError):
            js[p.name] = None
    return js, css


def check_rebuild(T: Table, page: str, src: pathlib.Path):
    """Rebuild the page in memory with tools/build_live.py's build() and compare. Returns the rebuilt page or None."""
    try:
        sys.dont_write_bytecode = True   # leave no __pycache__ behind in tools/
        spec = importlib.util.spec_from_file_location("build_live", ROOT / "tools" / "build_live.py")
        build_live = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(build_live)
        rebuilt = build_live.build(page, src)
    except SystemExit as e:
        T.add("FAIL", "slots match live/src", f"tools/build_live.py refuses to build: {e.code}")
        return None
    except Exception as e:  # noqa: BLE001 - whatever breaks the build is the finding
        T.add("FAIL", "slots match live/src", f"tools/build_live.py could not build: {type(e).__name__}: {e}")
        return None
    js, css = module_chunks(src)
    if rebuilt == page:
        T.add("PASS", "slots match live/src", f"the page holds exactly the current modules ({len(js)} js, {len(css)} css)")
        return rebuilt
    details = []
    for slot_re, chunks in ((r'<script id="cx-js">(.*?)</script>', js), (r'<style id="cx-css">(.*?)</style>', css)):
        m = re.search(slot_re, page, re.S)
        slot = m.group(1) if m else ""
        for name, chunk in chunks.items():
            if chunk and chunk in slot:
                continue
            details.append(f"{name}: {'changed since the page was built' if f'/* {name} */' in slot else 'not in the page yet'}")
        details += [f"{name}: in the page but no longer in {src}" for name in MARKER.findall(slot) if name not in chunks]
    T.add("FAIL", "slots match live/src", "the page is out of date with the modules; rebuild it with python3 tools/build_live.py",
          *(details or ["the slots differ from a fresh build (module order or the text around them)"]))
    return rebuilt


def check_contract_files(T: Table, src: pathlib.Path, contract: pathlib.Path):
    try:
        named = sorted(set(re.findall(r"\b(\d\d-[a-z0-9-]+\.(?:js|css))\b", contract.read_text(encoding="utf-8"))))
    except OSError as e:
        T.add("WARN", "module files (CONTRACT.md)", f"can't read {contract}: {e}")
        return
    have = {p.name for p in src.glob("*") if p.suffix in (".js", ".css")}
    missing, extra = [n for n in named if n not in have], sorted(have - set(named))
    if missing:
        T.add("WARN", "module files (CONTRACT.md)", f"{len(named) - len(missing)} of {len(named)} present; missing: {', '.join(missing)}")
    else:
        T.add("PASS", "module files (CONTRACT.md)", f"all {len(named)} present")
    if extra:
        T.add("WARN", "modules not in CONTRACT.md", f"{', '.join(extra)} (built into the page all the same)")


def url_issues(text: str, mask: bytearray) -> list:
    out = []
    for m in URL.finditer(text):
        if XML_NS.match(m.group(0)):
            continue   # XML namespace names (createElementNS), not something that loads
        ln = line_of(text, m.start())
        if mask[m.start()] == COMMENT:
            out.append(("WARN", f"outside URL in a comment at line {ln}: {m.group(0)[:80]}"))
        else:
            out.append(("FAIL", f"outside URL at line {ln}: {m.group(0)[:80]} (everything must be procedural)"))
    return out


def check_js_module(name: str, text: str, parse) -> list:
    issues = []
    if not text.strip():
        return [("WARN", "empty file")]
    for m in re.finditer(r"</script|<!--", text, re.I):
        split = '"<" + "/script"' if m.group(0).lower() == "</script" else '"<" + "!--"'
        issues.append(("FAIL", f'"{m.group(0)}" at line {line_of(text, m.start())} (the build refuses it; split the string, e.g. {split})'))
    if isinstance(parse, str):
        issues.append(("WARN", f"parse NOT VERIFIED: {parse}"))
    elif parse:
        lead = text[:len(text) - len(text.lstrip())].count("\n")   # build_live.py strips the file, then wraps it in one line
        ln = parse["line"] - 1 + lead if parse.get("line") else None
        issues.append(("FAIL", f"{parse['message']} at line {ln if ln else '?'}"))
    mask, uses = js_scan(text)
    code = code_only(text, mask)
    if not re.search(r"(?<![\w$.])window\s*\.\s*CX\b", code):
        issues.append(("FAIL", "never touches window.CX (modules export only through window.CX)"))
    elif not FIRST_LINE.match(code.lstrip()):
        issues.append(("WARN", "does not start with: const CX = window.CX = window.CX || {};"))
    if not EXPORTS.search(code):
        issues.append(("WARN", "assigns nothing into CX"))
    for rx in (WIN_DOT, WIN_KEY):
        for m in rx.finditer(text):
            key = m.group(2) if rx is WIN_DOT else m.group(3)
            if mask[m.start()] == CODE and key != "CX":
                issues.append(("FAIL", f"assigns {m.group(1)}.{key} at line {line_of(text, m.start())} (export through window.CX only)"))
    for m in WIN_COMPUTED.finditer(text):
        if mask[m.start()] == CODE:
            issues.append(("FAIL", f"assigns {m.group(1)}[{m.group(2).strip()}] at line {line_of(text, m.start())} (export through window.CX only)"))
    for m in WIN_DEFINE.finditer(text):
        if mask[m.start()] == CODE:
            issues.append(("FAIL", f"Object.{m.group(1)}({m.group(2)}, ...) at line {line_of(text, m.start())} (export through window.CX only)"))
    issues += url_issues(text, mask)
    for off, word, guarded in uses:
        if not guarded:
            issues.append(("WARN", f"{word} outside a try block at line {line_of(text, off)} (it throws in sandboxed frames)"))
    return issues


def check_css_module(name: str, text: str) -> list:
    issues = []
    if not text.strip():
        return [("WARN", "empty file")]
    for m in re.finditer(r"</style", text, re.I):
        issues.append(("FAIL", f'"</style" at line {line_of(text, m.start())} (the build refuses it)'))
    mask, open_comment = css_scan(text)
    if open_comment:
        issues.append(("FAIL", "a /* comment is never closed: it would swallow every CSS module after it"))
    depth, low = 0, 0
    for c, m in zip(text, mask):
        if m == CODE and c in "{}":
            depth += 1 if c == "{" else -1
            low = min(low, depth)
    if depth or low < 0:
        issues.append(("FAIL", f"unbalanced braces ({'an extra }' if low < 0 else f'{depth} left open'}): later CSS modules would break"))
    return issues + url_issues(text, mask)


def check_modules(T: Table, src: pathlib.Path, node: Node):
    files = sorted(p for p in src.glob("*") if p.suffix in (".js", ".css"))
    texts = {}
    for p in files:
        try:
            texts[p.name] = p.read_text(encoding="utf-8")
        except UnicodeError:
            T.add("FAIL", p.name, "not valid UTF-8")
        except OSError as e:
            T.add("FAIL", p.name, f"can't read it: {e}")
    js = [n for n in texts if n.endswith(".js")]
    parsed = dict(zip(js, node.classic([f";(function () {{\n{texts[n].strip()}\n}})();" for n in js]) if js else []))
    for name, text in texts.items():
        issues = check_js_module(name, text, parsed.get(name)) if name.endswith(".js") else check_css_module(name, text)
        status = max((s for s, _ in issues), key=RANK.get, default="PASS")
        what = "parses, exports through window.CX, no outside URLs, storage guarded" if name.endswith(".js") else "no </style, balanced, no outside URLs"
        by_line = lambda x: (-RANK[x[0]], int(m.group(1)) if (m := re.search(r"at line (\d+)", x[1])) else 0)   # worst first, then by line
        T.add(status, name, *([msg for _, msg in sorted(issues, key=by_line)] or [f"{len(text):,} chars: {what}"]))


def check_size(T: Table, page_path: pathlib.Path, rebuilt):
    size = page_path.stat().st_size
    built = len(rebuilt.encode("utf-8")) if rebuilt is not None else size
    budget = f"(warn over {WARN_BYTES / MB:.1f} MB, fail over {FAIL_BYTES / MB:.1f} MB)"
    what = f"{built:,} bytes ({built / MB:.2f} MB) as built from the modules" + (f"; the file itself is {size:,}" if built != size else "")
    T.add("FAIL" if built > FAIL_BYTES else "WARN" if built > WARN_BYTES else "PASS", "page size", f"{what} {budget}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--page", default=str(ROOT / "live" / "carcass-live.html"), help="the live page (default: live/carcass-live.html)")
    ap.add_argument("--src", default=str(ROOT / "live" / "src"), help="the CX module folder (default: live/src)")
    a = ap.parse_args()
    page_path, src = pathlib.Path(a.page), pathlib.Path(a.src)
    T = Table()
    head = f"check_live.py  page {page_path}  src {src}"
    try:
        page = page_path.read_text(encoding="utf-8")   # read exactly as tools/build_live.py reads it
    except (OSError, UnicodeError) as e:
        T.add("FAIL", "page", f"can't read {page_path}: {e}")
        return T.print(head)
    node = Node()
    els = elements(page)
    check_scripts(T, page, els, node)
    check_slots(T, page, els)
    if src.is_dir():
        rebuilt = check_rebuild(T, page, src)
        contract = src / "CONTRACT.md"   # a copy of the modules elsewhere is still held to the repo's contract
        check_contract_files(T, src, contract if contract.exists() else ROOT / "live" / "src" / "CONTRACT.md")
        check_modules(T, src, node)
    else:
        rebuilt = None
        T.add("FAIL", "module folder", f"{src} is not a folder")
    check_size(T, page_path, rebuilt)
    return T.print(head)


if __name__ == "__main__":
    sys.exit(main())
