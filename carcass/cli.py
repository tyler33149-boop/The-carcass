from __future__ import annotations

import argparse
import json
import shutil
import sys
from pathlib import Path

from .config import Settings


def main(argv: list[str] | None = None) -> None:
    p = argparse.ArgumentParser(prog="carcass", description="AI job pipeline on OpenRouter")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run", help="run forever: watch inbox, process, notify")
    sub.add_parser("once", help="run every division one time and exit (for cron / GitHub Actions)")
    sub.add_parser("status", help="show the job board")
    sub.add_parser("check", help="verify API key and that configured models exist")

    a = sub.add_parser("add", help="copy a file into the inbox with instructions")
    a.add_argument("file")
    a.add_argument("--task", help="what the client wants")
    a.add_argument("--client")
    a.add_argument("--price", type=float, default=0)

    r = sub.add_parser("show", help="print a job's deliverable and QA notes")
    r.add_argument("id", type=int)
    ap = sub.add_parser("approve", help="approve a job -> copied to data/done/")
    ap.add_argument("id", type=int)
    rj = sub.add_parser("reject", help="send a job back with your feedback")
    rj.add_argument("id", type=int)
    rj.add_argument("feedback")
    rt = sub.add_parser("retry", help="restart a failed job from scratch")
    rt.add_argument("id", type=int)

    k = sub.add_parser("ask", help="ask the manager a question")
    k.add_argument("question", nargs="+")
    pt = sub.add_parser("pitch", help="draft a proposal for a job post (file path or '-' for stdin)")
    pt.add_argument("post")
    pt.add_argument("--price")
    sub.add_parser("gigs", help="draft marketplace gig listings for your services")

    args = p.parse_args(argv)
    s = Settings()

    if args.cmd == "add":
        s.ensure_dirs()
        src = Path(args.file)
        dest = s.inbox / src.name
        shutil.copy(src, dest)
        meta = {k: v for k, v in {"task": args.task, "client": args.client, "price_usd": args.price}.items() if v}
        if meta:
            dest.with_name(dest.name + ".job.json").write_text(json.dumps(meta, indent=2))
        print(f"queued {dest}")
        return

    if not s.api_key:
        sys.exit("OPENROUTER_API_KEY is not set. Copy .env.example to .env and fill it in.")

    from .manager import Manager

    m = Manager(s)
    if args.cmd == "run":
        m.run_forever()
    elif args.cmd == "once":
        m.tick()
        print(m.summary())
    elif args.cmd == "status":
        m.write_report()
        print((s.data_dir / "REPORT.md").read_text())
    elif args.cmd == "check":
        ids = m.llm.list_models()
        ok = True
        for tier in ("light_model", "mid_model", "heavy_model", "audio_model"):
            model = getattr(s, tier)
            found = model in ids
            ok &= found
            print(f"{tier:12} {model:45} {'OK' if found else 'NOT FOUND on OpenRouter'}")
        r = m.llm.chat(s.light_model, "Reply with the word ready.", "ping", 10)
        print(f"API call OK ({r.model}): {r.text.strip()!r}")
        sys.exit(0 if ok else 1)
    elif args.cmd == "show":
        job = m.store.get(args.id)
        print(f"#{job['id']} {job['source']} [{job['status']}] QA {job['qa_score']}\n{job['qa_notes']}\n")
        if job["output_path"]:
            print(Path(job["output_path"]).read_text())
    elif args.cmd == "approve":
        print(f"approved -> {m.approve(args.id)}")
    elif args.cmd == "reject":
        m.reject(args.id, args.feedback)
        print("sent back for revision; it will be redone on the next pass")
    elif args.cmd == "retry":
        m.retry(args.id)
        print("queued for retry")
    elif args.cmd == "ask":
        print(m.ask(" ".join(args.question)))
    elif args.cmd == "pitch":
        from .divisions import sales
        post = sys.stdin.read() if args.post == "-" else Path(args.post).read_text()
        print(sales.pitch(s, m.llm, post, args.price))
    elif args.cmd == "gigs":
        from .divisions import sales
        out = s.data_dir / "GIGS.md"
        out.write_text(sales.gigs(s, m.llm))
        print(f"wrote {out}")


if __name__ == "__main__":
    main()
