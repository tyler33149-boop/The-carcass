"""Build the share kit: carcass.js, the whole station as one script another artifact can load.

Someone else's Claude publishes a three-line page that loads carcass.js, copying the file from the
kit artifact server side (Artifact `files` with {artifact, path}), so nobody has to download or
paste the 1 MB page. carcass.js writes the station into the page while it loads, exactly as if the
page itself were the station, and the new artifact's own runtime (db, AI, connectors) does the rest.

    uv run python tools/build_kit.py        # -> dist/kit/carcass.js
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
OUT = ROOT / "dist" / "kit"

# The three lines another Claude writes as its index.html.
SHELL = ('<title>Carcass</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n'
         '<script src="carcass.js"></script>\n')


def build() -> Path:
    html = PAGE.read_text("utf-8")
    js = ("/* Carcass station, packed for sharing. Copyright (c) 2026 tyler33149-boop. All rights reserved.\n"
          "   Loaded by a page whose index.html is just: <script src=\"carcass.js\"></script>. It writes the\n"
          "   station into that page while it loads, so it runs exactly as the original artifact does. */\n"
          "document.write(" + json.dumps(html, ensure_ascii=True).replace("</", "<\\/") + ");\n")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "carcass.js").write_text(js, "utf-8")
    (OUT / "shell.html").write_text(SHELL, "utf-8")
    return OUT / "carcass.js"


if __name__ == "__main__":
    p = build()
    print("built", p, f"({p.stat().st_size // 1024} KB)")
