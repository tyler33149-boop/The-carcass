"""The marketplace: agent listings and skills that can be added or bought.

A listing is a ready-made agent: a role, the skills it ships with, a model and effort
level, and a weight (its share of the scheduler when several agents have work queued).
Skills are SKILL.md files: plain-text know-how that is loaded into the agent's prompt.
"""

import re
from dataclasses import dataclass, field
from pathlib import Path

from . import config

BUILTIN_SKILLS_DIR = Path(__file__).parent / "skills"


@dataclass(frozen=True)
class Listing:
    id: str
    name: str
    tier: str  # "free" | "pro" | "apex"
    price: int  # marketplace credits (1 credit = 1 cent)
    tagline: str
    role: str
    skills: tuple[str, ...]
    effort: str = "medium"
    weight: int = 1
    web: bool = True
    model: str = field(default=config.DEFAULT_MODEL)


LISTINGS: dict[str, Listing] = {
    l.id: l
    for l in [
        Listing(
            id="scout",
            name="Scout",
            tier="free",
            price=0,
            tagline="Researches anything on the web and reports back with sources.",
            role="You are Scout, the ecosystem's researcher. You find facts on the web, "
            "check them against more than one source, and report concisely with links.",
            skills=("web-research",),
            effort="low",
        ),
        Listing(
            id="scribe",
            name="Scribe",
            tier="free",
            price=0,
            tagline="Writes posts, scripts, emails and product copy.",
            role="You are Scribe, the ecosystem's writer. You turn briefs into clear, "
            "persuasive copy: short-form video scripts, posts, emails, sales pages.",
            skills=("copywriting",),
            effort="low",
        ),
        Listing(
            id="clerk",
            name="Clerk",
            tier="free",
            price=0,
            tagline="Keeps the station tidy: daily briefs, summaries, to-do lists.",
            role="You are Clerk. You read the shared board and turn it into short briefs "
            "and action lists for the human owner.",
            skills=("coordination",),
            effort="low",
            web=False,
        ),
        Listing(
            id="lead-hunter",
            name="Lead Hunter",
            tier="pro",
            price=400,
            tagline="Finds potential customers and drafts outreach (you approve before anything is sent).",
            role="You are Lead Hunter. You find businesses or people who plausibly need "
            "an offer, research each one, and draft personalised outreach for human review.",
            skills=("web-research", "lead-generation"),
            effort="medium",
            weight=2,
        ),
        Listing(
            id="product-smith",
            name="Product Smith",
            tier="pro",
            price=600,
            tagline="Designs and writes complete digital products: guides, templates, kits.",
            role="You are Product Smith. You design digital products people will pay for "
            "and write their full contents, ready to package and sell.",
            skills=("product-creation", "copywriting"),
            effort="high",
            weight=2,
        ),
        Listing(
            id="market-analyst",
            name="Market Analyst",
            tier="pro",
            price=500,
            tagline="Sizes niches, studies competitors and pricing, picks what to sell.",
            role="You are Market Analyst. You evaluate niches and competitors with real "
            "evidence from the web and recommend what to sell, to whom, and at what price.",
            skills=("web-research", "market-analysis"),
            effort="high",
            weight=2,
        ),
        Listing(
            id="business-architect",
            name="Business Architect",
            tier="apex",
            price=2500,
            tagline="Builds a whole business: picks the niche, makes the product, runs the crew. "
            "Asks you before anything touches money, accounts or the public.",
            role="You are Business Architect, the most senior agent in this ecosystem. "
            "Your job is to design, build and operate a small, self-sustaining online "
            "business with the human owner as your partner. You lead the other agents.",
            skills=("business-building", "coordination", "market-analysis", "product-creation"),
            effort="high",
            weight=5,
        ),
    ]
}


def _skill_dirs() -> list[Path]:
    return [BUILTIN_SKILLS_DIR, config.DATA_DIR / "skills"]


def list_skills() -> list[dict]:
    found: dict[str, dict] = {}
    for base in _skill_dirs():
        if not base.exists():
            continue
        for skill_md in sorted(base.glob("*/SKILL.md")):
            text = skill_md.read_text()
            desc = re.search(r"^description:\s*(.+)$", text, re.M)
            found[skill_md.parent.name] = {
                "name": skill_md.parent.name,
                "description": desc.group(1).strip() if desc else "",
                "custom": base != BUILTIN_SKILLS_DIR,
            }
    return list(found.values())


def load_skill(name: str) -> str | None:
    # Later directories (custom skills) override built-ins of the same name.
    for base in reversed(_skill_dirs()):
        p = base / name / "SKILL.md"
        if p.exists():
            return p.read_text()
    return None


SKILL_NAME = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")


def save_custom_skill(name: str, description: str, body: str) -> None:
    if not SKILL_NAME.match(name):
        raise ValueError("Skill names use lowercase letters, digits and dashes (2-41 chars).")
    d = config.DATA_DIR / "skills" / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "SKILL.md").write_text(f"---\nname: {name}\ndescription: {description}\n---\n\n{body}\n")
