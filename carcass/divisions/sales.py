"""Sales division: drafts gig listings and proposals for YOU to post.

It does not log into or auto-submit to freelance platforms: Fiverr, Upwork, etc.
ban automated bidding/accounts, and getting banned kills the income stream.
"""

from __future__ import annotations

from ..config import Settings
from ..llm import LLM

PITCH_SYSTEM = """You write short, human, specific freelance proposals (under 150 words).
Lead with the client's actual need, state turnaround and price, offer a free sample of the first
page/minute, and end with one clarifying question. No buzzwords, no "I hope this finds you well".
Be honest: the work is AI-assisted and human-reviewed if the client asks about process."""

GIGS_SYSTEM = """You write freelance marketplace gig listings for AI-assisted, human-reviewed
document services. For each service give: title (max 80 chars), 3 pricing tiers with clear limits
(e.g. per audio minute / per page), turnaround, a 120-word description, 5 search tags, and
3 FAQ entries. Price the entry tier at $3-$5. Output Markdown."""

SERVICES = ("audio/video transcription with timestamps", "PDF to editable Word/Markdown conversion",
            "PDF/scan table extraction to Excel/CSV", "document summarization", "proofreading and formatting")


def pitch(s: Settings, llm: LLM, job_post: str, price: str | None = None) -> str:
    user = f"Job post:\n{job_post}\n\nMy price: {price or 'propose a fair price in the $3-$25 range'}"
    return llm.chat(s.mid_model, PITCH_SYSTEM, user, max_tokens=800).text


def gigs(s: Settings, llm: LLM) -> str:
    return llm.chat(s.mid_model, GIGS_SYSTEM, "Services:\n- " + "\n- ".join(SERVICES), max_tokens=6000).text
