"""Build the standalone station: one index.html that runs with no server.

Drop the output folder (or the zip) onto Cloudflare Pages, Netlify Drop or GitHub Pages, or open
index.html from disk. The crew lives in the browser; agents call Claude with the owner's own key.

    uv run python tools/build_standalone.py            # -> dist/carcass-standalone/ and .zip
"""
import argparse
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "live" / "carcass-live.html"
RUNTIME = ROOT / "carcass" / "static" / "standalone-runtime.js"

HEAD = ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
        '<meta name="theme-color" content="#0a0c10"><title>Carcass</title>'
        '<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="apple-touch-icon.png">'
        '<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">'
        '<style>[hidden]{display:none!important}body{margin:0}</style>'
        '<script>{runtime}</script></head><body>\n')


def build(out: Path) -> Path:
    runtime = RUNTIME.read_text("utf-8")
    assert "</script" not in runtime.lower()
    html = HEAD.replace("{runtime}", runtime) + PAGE.read_text("utf-8") + "\n</body></html>\n"
    out.mkdir(parents=True, exist_ok=True)
    (out / "index.html").write_text(html, "utf-8")
    (out / "manifest.webmanifest").write_text(json.dumps({
        "name": "Carcass", "short_name": "Carcass", "start_url": "./", "display": "standalone",
        "background_color": "#0a0c10", "theme_color": "#0a0c10",
        "icons": [{"src": "apple-touch-icon.png", "sizes": "180x180", "type": "image/png"}]}), "utf-8")
    import sys
    sys.path.insert(0, str(ROOT))
    from carcass import icons
    (out / "apple-touch-icon.png").write_bytes(icons.factory_icon_png(180))
    # Cloudflare Pages: never cache the page, so a new upload shows at once.
    (out / "_headers").write_text("/*\n  Cache-Control: no-cache\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n", "utf-8")
    z = out.with_suffix(".zip")
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for f in sorted(out.iterdir()):
            zf.write(f, f.name)
    return z


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "dist" / "carcass-standalone"))
    z = build(Path(ap.parse_args().out))
    print("built", z.with_suffix(""), "and", z, f"({z.stat().st_size // 1024} KB)")
