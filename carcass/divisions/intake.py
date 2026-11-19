"""Intake division: picks up files from the inbox and triages them (light model)."""

from __future__ import annotations

import json
from pathlib import Path

from ..config import Settings
from ..llm import AUDIO_FORMATS, LLM
from ..store import Store, load_meta

TEXT_EXT = {".txt", ".md", ".csv", ".json", ".html"}

DEFAULT_TASKS = {
    "transcription": "Produce a clean, accurate verbatim transcript with speaker labels (Speaker 1, Speaker 2, ...) "
                     "and a timestamp roughly every minute. Mark unclear words as [inaudible].",
    "pdf": "Convert this PDF into clean, well-structured Markdown, preserving headings, lists and tables.",
    "text": "Proofread and clean up this text: fix grammar, spelling and formatting without changing meaning.",
}


def kind_for(path: Path) -> str | None:
    ext = path.suffix.lower()
    if ext in AUDIO_FORMATS:
        return "transcription"
    if ext == ".pdf":
        return "pdf"
    if ext in TEXT_EXT:
        return "text"
    return None


def scan(s: Settings, store: Store) -> list[int]:
    """Register new inbox files as jobs. A file may have a sidecar `<name>.json`
    with {"task": "...", "client": "...", "price_usd": 5}."""
    new = []
    for f in sorted(s.inbox.iterdir()):
        if f.name.startswith(".") or f.name.endswith(".job.json") or not f.is_file():
            continue
        if store.has_source(f.name):
            continue
        kind = kind_for(f)
        if kind is None:
            store.log(None, "intake", f"skipped unsupported file {f.name}")
            continue
        meta = load_meta(f.with_name(f.name + ".job.json"))
        meta.setdefault("kind", kind)
        job_id = store.add_job(f.name, meta)
        store.log(job_id, "intake", f"registered {f.name} as {kind}")
        new.append(job_id)
    return new


TRIAGE_SYSTEM = """You are the intake/triage desk of a small AI document-services shop.
Given a job's file type and the client's instructions, write a short, concrete work plan
for the worker model and list acceptance criteria the QA reviewer must check.
Return JSON: {"task": "<the client's request, restated precisely>",
"plan": "<step-by-step instructions for the worker>",
"output_format": "md|txt|csv|json",
"acceptance": ["criterion", ...],
"risk": "low|medium|high", "risk_reason": "<why, e.g. illegible, legal/medical content, unclear ask>"}"""


def triage(s: Settings, store: Store, llm: LLM, job) -> None:
    task = job["task"] or DEFAULT_TASKS[job["kind"]]
    user = f"File: {job['source']}\nType: {job['kind']}\nClient instructions: {task}"
    plan, cost = llm.chat_json(s.light_model, TRIAGE_SYSTEM, user)
    plan.setdefault("task", task)
    plan.setdefault("output_format", "md")
    store.add_cost(job["id"], cost)
    store.update(job["id"], task=task, plan=json.dumps(plan), status="triaged")
    store.log(job["id"], "intake", f"triaged (risk={plan.get('risk', '?')})", cost)
