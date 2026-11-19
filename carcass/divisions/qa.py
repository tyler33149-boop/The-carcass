"""QA division: an independent heavy model grades every deliverable."""

from __future__ import annotations

import json
from pathlib import Path

from ..config import Settings
from ..llm import LLM
from ..store import Store
from .workers import raw_path

QA_SYSTEM = """You are a strict quality reviewer for a paid document-services shop.
A client paid for this work and will leave a public review. Compare the DELIVERABLE to the
SOURCE and the TASK. Check every acceptance criterion, look for hallucinated or missing content,
formatting problems, and anything embarrassing (model chatter like "Here is...", truncation).
Return JSON: {"score": <1-10>, "passes": [criteria met], "issues": ["specific, actionable problem", ...],
"summary": "<one line for the human reviewer>"}"""

MAX_SOURCE_CHARS = 120_000


def review(s: Settings, store: Store, llm: LLM, job) -> None:
    plan = json.loads(job["plan"])
    source = raw_path(s, job).read_text()[:MAX_SOURCE_CHARS]
    deliverable = Path(job["output_path"]).read_text()
    user = (
        f"TASK:\n{plan['task']}\n\nACCEPTANCE CRITERIA:\n- " + "\n- ".join(plan.get("acceptance", [])) +
        f"\n\nSOURCE:\n<<<\n{source}\n>>>\n\nDELIVERABLE:\n<<<\n{deliverable}\n>>>"
    )
    verdict, cost = llm.chat_json(s.heavy_model, QA_SYSTEM, user)
    store.add_cost(job["id"], cost)
    score = int(verdict.get("score", 0))
    notes = "\n".join(f"- {i}" for i in verdict.get("issues", [])) or "- none"
    summary = verdict.get("summary", "")

    if score >= s.qa_pass_score:
        store.update(job["id"], qa_score=score, qa_notes=f"{summary}\n{notes}", status="review")
        store.log(job["id"], "qa", f"PASSED {score}/10 -> ready for your review", cost)
    elif job["revisions"] < s.max_revisions:
        store.update(job["id"], qa_score=score, qa_notes=notes, status="triaged", revisions=job["revisions"] + 1)
        store.log(job["id"], "qa", f"score {score}/10, sent back for revision {job['revisions'] + 1}", cost)
    else:
        store.update(job["id"], qa_score=score, qa_notes=f"FLAGGED: {summary}\n{notes}", status="review")
        store.log(job["id"], "qa", f"score {score}/10 after max revisions -> flagged for you", cost)
