"""Weekly skill evolution: fold field lessons into SKILL.md files, with approval and auto-rollback.

Adapted from the architecture handoff (Module B):
- The model's answer has any ```markdown fence stripped before the frontmatter check, so a good
  rewrite is never thrown away because of the fence.
- Built-in skill files are never edited. An upgraded skill is written to DATA_DIR/skills_evolved,
  which takes priority when skills load, and every previous text is kept in skill_versions and in
  DATA_DIR/skills_history.
- An upgrade is a proposal the owner approves on the Approvals screen, unless CARCASS_AUTO_EVOLVE=1.
  Lessons come from agent output, and agent output can be influenced by web pages, so a person
  should see a new prompt before every agent follows it.
- A live upgrade that loses money over 5 or more runs (while the version before it did not), or
  whose success rate falls 25 points below the previous version's, is rolled back automatically.
"""

import asyncio
import logging
import re
from datetime import datetime, timedelta, timezone

from . import catalog, config, db, learning_db

log = logging.getLogger("carcass.evolution")

EVOLUTION_SKILL = "evolution"
MIN_LESSONS = 5
MIN_RUNS_TO_JUDGE = 5
MAX_SKILL_CHARS = 6000


def strip_markdown_fences(text: str) -> str:
    cleaned = (text or "").strip()
    cleaned = re.sub(r"^```(?:markdown|md)?[ \t]*\n", "", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"\n```[ \t]*$", "", cleaned)
    return cleaned.strip()


def valid_skill_text(skill_name: str, text: str) -> bool:
    if not (100 < len(text) <= MAX_SKILL_CHARS) or not text.startswith("---"):
        return False
    end = text.find("\n---", 3)
    if end < 0:
        return False
    return re.search(rf"^name:\s*{re.escape(skill_name)}\s*$", text[:end], re.M) is not None


def _override_path(skill_name: str):
    return config.EVOLVED_SKILLS_DIR / skill_name / "SKILL.md"


def _write_override(skill_name: str, content: str) -> None:
    p = _override_path(skill_name)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(content.strip() + "\n", encoding="utf-8")


def _clear_override(skill_name: str) -> None:
    p = _override_path(skill_name)
    if p.exists():
        p.unlink()


def _ensure_baseline(skill_name: str, current: str) -> None:
    """The first time a skill evolves, keep its current text as the version to roll back to."""
    if not db.row("SELECT 1 FROM skill_versions WHERE skill_name = ? AND status != 'proposed'", (skill_name,)):
        db.execute("INSERT INTO skill_versions (skill_name, version_tag, content, status, is_active, created_at) "
                   "VALUES (?, 'baseline', ?, 'baseline', 1, ?)", (skill_name, current, db.now()))


def activate(version_id: int) -> dict:
    v = db.row("SELECT * FROM skill_versions WHERE id = ?", (version_id,))
    if not v:
        raise ValueError("No such skill version.")
    with db.tx() as c:
        c.execute("UPDATE skill_versions SET is_active = 0, status = CASE WHEN status = 'active' THEN 'retired' "
                  "ELSE status END WHERE skill_name = ? AND is_active = 1", (v["skill_name"],))
        c.execute("UPDATE skill_versions SET is_active = 1, status = CASE WHEN status = 'baseline' THEN 'baseline' "
                  "ELSE 'active' END WHERE id = ?", (version_id,))
    if v["status"] == "baseline":
        _clear_override(v["skill_name"])  # back to the shipped file, so later releases still apply
    else:
        _write_override(v["skill_name"], v["content"])
    return v


def rollback_if_degraded(skill_name: str) -> bool:
    live = learning_db.active_version(skill_name)
    if not live or live["status"] == "baseline" or live["runs_count"] < MIN_RUNS_TO_JUDGE:
        return False
    prev = db.row("SELECT * FROM skill_versions WHERE skill_name = ? AND id < ? AND status IN ('baseline','retired') "
                  "ORDER BY id DESC LIMIT 1", (skill_name, live["id"]))
    if not prev:
        return False
    lost_money = live["total_profit"] < 0 <= prev["total_profit"]
    rate = lambda v: v["ok_count"] / v["runs_count"] if v["runs_count"] else None  # noqa: E731
    worse = (prev["runs_count"] >= MIN_RUNS_TO_JUDGE and rate(prev) is not None
             and rate(live) < rate(prev) - 0.25)
    if not (lost_money or worse):
        return False
    activate(prev["id"])
    db.execute("UPDATE skill_versions SET status = 'rolled_back' WHERE id = ?", (live["id"],))
    why = f"lost ${-live['total_profit']:.2f}" if lost_money else \
        f"succeeded {rate(live):.0%} of runs against {rate(prev):.0%} before"
    owner = db.owner_workspace()
    db.post(owner["id"], "system", f"Skill '{skill_name}' rolled back to its previous version: the upgrade {why} "
            f"over {live['runs_count']} runs.", "status")
    return True


def _requester(ws_id: int) -> dict | None:
    """Skill approvals are filed under the apex agent (or any agent) so they appear in Approvals."""
    return db.row("SELECT * FROM agents WHERE workspace_id = ? ORDER BY (tier = 'apex') DESC, id LIMIT 1", (ws_id,))


def propose(skill_name: str, content: str, lessons: list[dict]) -> dict:
    owner = db.owner_workspace()
    tag = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    vid = db.execute("INSERT INTO skill_versions (skill_name, version_tag, content, status, created_at) "
                     "VALUES (?, ?, ?, 'proposed', ?)", (skill_name, tag, content, db.now()))
    if config.AUTO_EVOLVE:
        activate(vid)
        db.post(owner["id"], "system", f"Skill '{skill_name}' upgraded from {len(lessons)} field lessons.", "status")
        return {"version_id": vid, "activated": True}
    agent = _requester(owner["id"])
    if not agent:
        return {"version_id": vid, "activated": False, "approval_id": None}
    folded = "\n".join(f"- {l['lesson']}" for l in lessons[:8])
    aid = db.execute(
        """INSERT INTO approvals (workspace_id, agent_id, task_id, kind, summary, details, est_cost_usd, created_at)
           VALUES (?,?,?,?,?,?,?,?)""",
        (owner["id"], agent["id"], None, "skill", f"Upgrade the '{skill_name}' skill (version {tag})",
         f"Lessons folded in:\n{folded}\n\n--- Proposed SKILL.md ---\n{content}", 0.0, db.now()))
    db.execute("UPDATE skill_versions SET approval_id = ? WHERE id = ?", (aid, vid))
    db.post(owner["id"], "system", f"Approval #{aid}: an upgrade to the '{skill_name}' skill is ready for review.",
            "approvals")
    return {"version_id": vid, "activated": False, "approval_id": aid}


def apply_decision(approval: dict, decision: str) -> str:
    v = db.row("SELECT * FROM skill_versions WHERE approval_id = ?", (approval["id"],))
    if not v or v["status"] != "proposed":
        return "That skill upgrade is no longer pending."
    if decision == "approved":
        current = catalog.load_skill(v["skill_name"]) or ""
        _ensure_baseline(v["skill_name"], current)
        activate(v["id"])
        return f"Skill '{v['skill_name']}' upgraded."
    db.execute("UPDATE skill_versions SET status = 'rejected' WHERE id = ?", (v["id"],))
    return f"Skill '{v['skill_name']}' upgrade discarded."


def _lesson_scope() -> list[int] | None:
    return None if config.LEARN_FROM_ALL else [db.owner_workspace()["id"]]


async def evolve_all_skills(client) -> list[str]:
    """One evolution pass. Returns what happened, one line per skill touched."""
    from .runtime import usage_cost  # imported here: runtime imports this module's neighbours

    evolution_prompt = catalog.load_skill(EVOLUTION_SKILL)
    owner = db.owner_workspace()
    done: list[str] = []
    if not evolution_prompt or client is None:
        return done
    local = getattr(client, "provider", "anthropic") != "anthropic"
    model = config.LOCAL_MODEL if local else config.DEFAULT_MODEL
    for skill in catalog.list_skills():
        name = skill["name"]
        if name == EVOLUTION_SKILL:
            continue
        if rollback_if_degraded(name):
            done.append(f"{name}: rolled back")
            continue
        if db.row("SELECT 1 FROM skill_versions WHERE skill_name = ? AND status = 'proposed'", (name,)):
            continue  # one proposal at a time
        lessons = learning_db.top_lessons(_lesson_scope(), name, limit=20, count_use=False)
        if len(lessons) < MIN_LESSONS:
            continue
        if learning_db.api_cap_reached():
            done.append("stopped: daily API cap reached")
            break
        current = catalog.load_skill(name) or ""
        config.SKILLS_HISTORY_DIR.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        (config.SKILLS_HISTORY_DIR / f"{name}_SKILL_{stamp}.md").write_text(current, encoding="utf-8")
        block = "\n".join(f"- [Score: {l['impact_score']:.1f} | Profit: ${l['profit_delta']:.2f}] {l['lesson']}"
                          for l in lessons)
        prompt = (f"Target Skill: {name}\n\n### Current SKILL.md\n```markdown\n{current}\n```\n\n"
                  f"### Recent Field Lessons\n{block}\n\nProduce the upgraded SKILL.md now.")
        kwargs = {"model": model, "max_tokens": 8000, "system": evolution_prompt,
                  "messages": [{"role": "user", "content": prompt}]}
        if not local:
            kwargs["output_config"] = {"effort": "medium"}
        try:
            resp = await client.beta.messages.create(**kwargs)
        except Exception as e:  # noqa: BLE001 - one failed skill must not stop the pass
            log.warning("evolution of %s failed: %s", name, e)
            done.append(f"{name}: model call failed")
            continue
        db.log_money(owner["id"], "model_cost", usage_cost(model, resp.usage, free=local), f"Skill evolution: {name}")
        text = strip_markdown_fences("".join(getattr(b, "text", "") for b in resp.content
                                             if getattr(b, "type", "") == "text"))
        if not valid_skill_text(name, text):
            done.append(f"{name}: rewrite rejected (bad frontmatter or length)")
            continue
        _ensure_baseline(name, current)
        result = propose(name, text, lessons)
        done.append(f"{name}: {'upgraded' if result['activated'] else 'proposed for approval'}")
    learning_db.meta_set("evolution_last_run", datetime.now(timezone.utc).isoformat())
    return done


def evolution_due() -> bool:
    last = learning_db.meta_get("evolution_last_run")
    if not last:
        return True
    try:
        return datetime.now(timezone.utc) - datetime.fromisoformat(last) >= timedelta(days=config.EVOLVE_EVERY_DAYS)
    except ValueError:
        return True


async def evolution_loop(client, check_every_seconds: float = 3600) -> None:
    while True:
        try:
            if not config.DRY_RUN and client is not None and evolution_due():
                for line in await evolve_all_skills(client):
                    log.info("evolution: %s", line)
        except Exception:  # keep the loop alive
            log.exception("evolution pass failed")
        await asyncio.sleep(check_every_seconds)
