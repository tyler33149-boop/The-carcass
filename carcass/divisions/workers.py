"""Worker division: does the actual job (mid model; heavy model on revisions)."""

from __future__ import annotations

import base64
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from pypdf import PdfReader

from ..config import Settings
from ..llm import LLM, audio_part
from ..store import Store

MAX_AUDIO_MB = 15  # bigger files get split with ffmpeg (if installed)
CHUNK_SECONDS = 600


# ---------- extraction ----------

def transcribe(s: Settings, llm: LLM, path: Path, job_id: int, store: Store) -> str:
    chunks = [path]
    tmp = None
    if path.stat().st_size > MAX_AUDIO_MB * 1024 * 1024:
        if not shutil.which("ffmpeg"):
            raise RuntimeError(f"{path.name} is over {MAX_AUDIO_MB}MB; install ffmpeg so it can be split")
        tmp = Path(tempfile.mkdtemp())
        subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "segment", "-segment_time",
             str(CHUNK_SECONDS), "-ac", "1", "-b:a", "64k", str(tmp / "part%03d.mp3")],
            check=True,
        )
        chunks = sorted(tmp.glob("part*.mp3"))
    parts = []
    for i, c in enumerate(chunks):
        offset = i * CHUNK_SECONDS // 60
        prompt = [
            {"type": "text", "text": (
                "Transcribe this audio verbatim. Label speakers as Speaker 1, Speaker 2, etc. "
                f"Insert a [MM:SS] timestamp about every minute, starting from {offset:02d}:00. "
                "Write [inaudible] where you cannot make out words. Output only the transcript.")},
            audio_part(c),
        ]
        r = llm.chat(s.audio_model, "You are a professional transcriptionist.", prompt, max_tokens=16000)
        store.add_cost(job_id, r.cost)
        store.log(job_id, "workers", f"transcribed chunk {i + 1}/{len(chunks)}", r.cost)
        parts.append(r.text.strip())
    if tmp:
        shutil.rmtree(tmp, ignore_errors=True)
    return "\n\n".join(parts)


def read_pdf(s: Settings, llm: LLM, path: Path, job_id: int, store: Store) -> str:
    reader = PdfReader(str(path))
    pages = [f"--- page {i + 1} ---\n{p.extract_text() or ''}" for i, p in enumerate(reader.pages)]
    text = "\n".join(pages)
    if len(text.replace("--- page", "").strip()) > 50 * len(reader.pages):
        return text
    # Scanned PDF: let a vision-capable model read the file directly.
    data = base64.b64encode(path.read_bytes()).decode()
    prompt = [
        {"type": "text", "text": "This PDF is scanned. Extract all text faithfully, page by page, "
                                 "marking each page as '--- page N ---'. Reproduce tables as Markdown tables."},
        {"type": "file", "file": {"filename": path.name, "file_data": f"data:application/pdf;base64,{data}"}},
    ]
    r = llm.chat(s.audio_model, "You are an OCR engine.", prompt, max_tokens=16000)
    store.add_cost(job_id, r.cost)
    store.log(job_id, "workers", "OCR'd scanned PDF", r.cost)
    return r.text


def extract(s: Settings, llm: LLM, job, store: Store) -> str:
    path = s.inbox / job["source"]
    if job["kind"] == "transcription":
        return transcribe(s, llm, path, job["id"], store)
    if job["kind"] == "pdf":
        return read_pdf(s, llm, path, job["id"], store)
    return path.read_text(errors="replace")


# ---------- doing the work ----------

WORKER_SYSTEM = """You are a meticulous freelance document specialist. Follow the plan exactly.
Deliver ONLY the finished deliverable - no preamble, no commentary, no "here is your file".
Never invent content that is not supported by the source material."""


def raw_path(s: Settings, job) -> Path:
    return s.outbox / f"job{job['id']:04d}.source.txt"


def work(s: Settings, store: Store, llm: LLM, job) -> None:
    plan = json.loads(job["plan"])
    rp = raw_path(s, job)
    if not rp.exists():
        rp.write_text(extract(s, llm, job, store))
    source = rp.read_text()

    revising = job["revisions"] > 0 and job["output_path"]
    model = s.heavy_model if revising else s.mid_model
    user = (
        f"CLIENT TASK:\n{plan['task']}\n\nPLAN:\n{plan.get('plan', '')}\n\n"
        f"ACCEPTANCE CRITERIA:\n- " + "\n- ".join(plan.get("acceptance", [])) +
        f"\n\nOUTPUT FORMAT: {plan.get('output_format', 'md')}\n\nSOURCE MATERIAL:\n<<<\n{source}\n>>>"
    )
    if revising:
        prev = Path(job["output_path"]).read_text()
        user += (f"\n\nYOUR PREVIOUS DRAFT:\n<<<\n{prev}\n>>>\n\n"
                 f"QA REVIEWER FEEDBACK (fix all of it):\n{job['qa_notes']}")

    # For transcription with the default task, the transcript itself is the deliverable;
    # the worker pass cleans it up (speaker labels, formatting) against the plan.
    r = llm.chat(model, WORKER_SYSTEM, user, max_tokens=16000)
    store.add_cost(job["id"], r.cost)
    ext = plan.get("output_format", "md").strip(".") or "md"
    out = s.outbox / f"job{job['id']:04d}.{ext}"
    out.write_text(r.text.strip() + "\n")
    store.update(job["id"], output_path=str(out), status="qa")
    store.log(job["id"], "workers", f"{'revised' if revising else 'drafted'} with {r.model}", r.cost)
