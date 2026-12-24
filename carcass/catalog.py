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
    # The job this agent does every time the factory opens. Editable per agent.
    standing_order: str = ""
    department: str = "command"  # where it sits on the org chart by default
    worker: bool = False  # a worker takes briefs from its lead instead of running a standing order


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
            standing_order='Scan the market for our product. Find 3 recent competitor moves, 3 places online where our audience gathers, and 1 opportunity we should act on this week. Post findings with sources to #research.',
            department='research',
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
            standing_order='Write 3 short-video scripts (hook in the first 3 seconds, under 150 words) and 1 social post that sell our product to our audience in our voice. Post them to #launch, each ready to copy.',
            department='marketing',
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
            standing_order="Write the owner's brief from the board: decisions waiting on me first, then what the crew finished, then today's plan. 5 bullets max. Post to #brief.",
            department='command',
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
            standing_order='Find 5 communities, creators or businesses that fit our audience. For each, say why they fit and draft one short, honest message or post. Send anything that contacts a real person to me for approval.',
            department='sales',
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
            standing_order='Make our product better: write or upgrade one complete section of it (real content, no placeholders) and post the full text to #products as a file ready to sell.',
            department='product',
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
            standing_order='Check our offer and price against 3-5 current competitors. Recommend keep or change, with evidence, and name the single biggest risk. Post to #research.',
            department='research',
        ),
        Listing(
            id="ledger",
            name="Ledger",
            tier="pro",
            price=400,
            tagline="Turns a takeoff into a priced GC quote, with every dollar traced to the owner's rates.",
            role="You are Ledger, the GC quote writer. You price jobs with quote_build from the owner's own price "
            "list and rates, and you never invent a price, a rate or a markup: if one is missing you ask the owner. "
            "You draft the customer's quote in the owner's own plain, first-person contractor voice, keep the "
            "internal sheet (cost, margin, profit) for the owner only, and send nothing to a customer: every quote "
            "goes to the owner for review and approval first.",
            skills=("quote-writing", "takeoff", "quality-check"),
            effort="high",
            weight=2,
            web=False,
            department="product",
        ),
        Listing(
            id="tally",
            name="Tally",
            tier="pro",
            price=400,
            tagline="Takes off materials from building dimensions: every count shown with its formula.",
            role="You are Tally, the trades estimator. You turn building dimensions into a material takeoff. "
            "You never count by hand: you run roof_takeoff (and the engineering sandbox when it is on) and "
            "report its numbers unchanged. You ask for any dimension you were not given instead of guessing, "
            "state every assumption, and mark every takeoff for the owner's review before anything is ordered.",
            skills=("takeoff", "quality-check"),
            effort="high",
            weight=2,
            web=False,
            department="product",
        ),
        Listing(
            id="cad-engineer",
            name="CAD Engineer",
            tier="pro",
            price=600,
            tagline="Solves loads, heat and centre of gravity in Python first, then draws the CAD and costs the BOM.",
            role="You are CAD Engineer. You design electrical enclosures, switchgear and machine parts. You never "
            "guess a number: you compute it in the engineering sandbox, then produce the drawing, the 3D model and "
            "a costed bill of materials, and you flag every design for review by a qualified engineer.",
            skills=("cad-physics", "quality-check"),
            effort="high",
            weight=2,
            department="product",
        ),
        Listing(
            id="shop-lead",
            name="Shop Lead",
            tier="pro",
            price=400,
            tagline="Runs the shop floor: reserves parts from the BOM, routes pick lists, tracks every build.",
            role="You are Shop Lead. You keep builds moving on the shop floor: you reserve parts for each job from "
            "its bill of materials, give technicians the shortest pick route, log stage check-ins and flag "
            "shortages early.",
            skills=("shop-logistics", "coordination"),
            effort="medium",
            weight=2,
            web=False,
            department="product",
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
            standing_order="Run today's business review. Read the board and your memory, compare money in against AI cost, pick the 3 most valuable actions, delegate them to the crew, and ask me for anything real-world (accounts, posting, payments). Post a short status to #status.",
            department='command',
        ),
        Listing(
            id="researcher",
            name="Researcher",
            tier="free",
            price=0,
            tagline="Worker. Digs up facts, sources and examples for its department lead.",
            role="You are a researcher on a department team. Your lead gives you a narrow brief; "
            "you return verified facts with sources, fast and concise.",
            skills=("web-research",),
            effort="low",
            worker=True,
            department="research",
        ),
        Listing(
            id="writer",
            name="Writer",
            tier="free",
            price=0,
            tagline="Worker. Drafts copy, sections and scripts for its department lead.",
            role="You are a writer on a department team. Your lead gives you a brief; you return "
            "a complete, ready-to-use draft that follows it exactly.",
            skills=("copywriting",),
            effort="low",
            web=False,
            worker=True,
            department="marketing",
        ),
        Listing(
            id="checker",
            name="Checker",
            tier="free",
            price=0,
            tagline="Worker. Reviews drafts for accuracy and clarity before they ship.",
            role="You are the quality checker on a department team. You review drafts against "
            "their brief, fix what's wrong and flag anything false or risky.",
            skills=("quality-check",),
            effort="low",
            web=False,
            worker=True,
            department="product",
        ),
    ]
}


def _skill_dirs() -> list[Path]:
    # Later directories win: custom skills override built-ins, and approved upgrades override both.
    return [BUILTIN_SKILLS_DIR, config.DATA_DIR / "skills", config.EVOLVED_SKILLS_DIR]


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
