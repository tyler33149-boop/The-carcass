#!/usr/bin/env python3
"""Inline the visual modules in live/src/ into the live page.

The page keeps two slots, <style id="cx-css"></style> and <script id="cx-js"></script>. This fills them with
live/src/*.css and live/src/*.js in file-name order; each .js file is wrapped in its own function so its names
never clash with the page's globals. Modules export through window.CX (see live/src/CONTRACT.md).

  python3 tools/build_live.py                      # rebuild live/carcass-live.html in place
  python3 tools/build_live.py --out /tmp/page.html # write a built copy somewhere else (for testing)
  python3 tools/build_live.py --world isles --out /tmp/isles.html   # a preview that opens on one world (45-world.js)
"""
import argparse
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def build(page: str, src: pathlib.Path, world: str | None = None) -> str:
    css = "\n".join(f"/* {p.name} */\n{p.read_text(encoding='utf-8').strip()}" for p in sorted(src.glob("*.css")))
    if re.search(r"</style", css, re.I):
        sys.exit("a .css module contains </style")
    parts = ["window.CX = window.CX || {};"]
    if world:   # the world this copy opens on, unless the viewer picked another (?world= or Search > World layout)
        if not re.fullmatch(r"[a-z]+", world):
            sys.exit("--world takes a plain id such as garden, ring or isles")
        parts.append(f'window.CX_WORLD_DEFAULT = "{world}";')
    for p in sorted(src.glob("*.js")):
        t = p.read_text(encoding="utf-8").strip()
        if re.search(r"</script|<!--", t, re.I):
            sys.exit(f"{p.name}: contains </script or <!-- (split the string, e.g. '<' + '/script')")
        # each module runs in its own function and its own try, so one that throws while loading can't stop the rest
        parts.append(f"/* {p.name} */\n;(function () {{ try {{\n{t}\n}} catch (e) {{ console.warn(\"CX module {p.name} failed to load\", e); }} }})();")
    js = "\n".join(parts)
    page, n1 = re.subn(r'(<style id="cx-css">)(.*?)(</style>)', lambda m: m.group(1) + ("\n" + css + "\n" if css else "") + m.group(3), page, count=1, flags=re.S)
    page, n2 = re.subn(r'(<script id="cx-js">)(.*?)(</script>)', lambda m: m.group(1) + "\n" + js + "\n" + m.group(3), page, count=1, flags=re.S)
    if n1 != 1 or n2 != 1:
        sys.exit("the page is missing its cx-css / cx-js slots")
    return page


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--page", default=str(ROOT / "live" / "carcass-live.html"))
    ap.add_argument("--src", default=str(ROOT / "live" / "src"))
    ap.add_argument("--out", help="write here instead of overwriting --page")
    ap.add_argument("--world", help="the world a preview opens on (garden, ring, isles); default: the walled camp")
    a = ap.parse_args()
    out = build(pathlib.Path(a.page).read_text(encoding="utf-8"), pathlib.Path(a.src), a.world)
    target = pathlib.Path(a.out or a.page)
    target.write_text(out, encoding="utf-8")
    print(f"built {target} ({len(out) // 1024} KB, modules: {', '.join(p.name for p in sorted(pathlib.Path(a.src).glob('*.*')) if p.suffix in ('.js', '.css')) or 'none'})")


if __name__ == "__main__":
    main()
