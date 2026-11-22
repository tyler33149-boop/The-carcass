"""Learning memory, skill versions and spend circuit breakers.

Adapted from the architecture handoff (Module A) to this server's shared SQLite connection:
- Lessons are de-duplicated per workspace, skill, niche and wording. A repeated lesson
  strengthens the existing one (impact score up to 10) instead of adding a copy to every prompt.
- Daily spend is read from the money ledger, the one source of truth, through the
  daily_spend_ledger view. Model (API) spend has a hard platform-wide daily cap that runs check
  inside every turn, and ad spend has a per-workspace daily cap and is refused unless the
  business is in profit by at least the amount asked for.
- skill_versions records every version of a skill with its runs, successes and attributed
  profit, which the evolution worker uses to roll back a version that does worse.
"""

import re
from datetime import datetime, timezone

from . import config, db

SCHEMA = """
CREATE TABLE IF NOT EXISTS agent_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workspace_id INTEGER NOT NULL,
    skill_name TEXT NOT NULL,
    niche TEXT NOT NULL DEFAULT 'general',
    lesson TEXT NOT NULL,
    impact_score REAL NOT NULL DEFAULT 1.0,
    profit_delta REAL NOT NULL DEFAULT 0.0,
    uses_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE (workspace_id, skill_name, niche, lesson)
);
CREATE INDEX IF NOT EXISTS idx_lessons_skill_score
    ON agent_lessons (workspace_id, skill_name, impact_score DESC, profit_delta DESC);
CREATE TABLE IF NOT EXISTS skill_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    skill_name TEXT NOT NULL,
    version_tag TEXT NOT NULL,
    content TEXT NOT NULL,
    runs_count INTEGER NOT NULL DEFAULT 0,
    ok_count INTEGER NOT NULL DEFAULT 0,
    total_profit REAL NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL DEFAULT 'proposed',
    is_active INTEGER NOT NULL DEFAULT 0,
    approval_id INTEGER,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skill_versions ON skill_versions (skill_name, id);
CREATE VIEW IF NOT EXISTS daily_spend_ledger AS
    SELECT workspace_id,
           substr(created_at, 1, 10) AS spend_date,
           SUM(CASE WHEN kind = 'model_cost' THEN amount_usd ELSE 0 END) AS api_spend_usd,
           SUM(CASE WHEN kind = 'ad_spend' THEN amount_usd ELSE 0 END) AS ad_spend_usd,
           SUM(CASE WHEN kind = 'revenue' THEN amount_usd ELSE 0 END) AS gross_revenue_usd
    FROM ledger GROUP BY workspace_id, substr(created_at, 1, 10);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""

MAX_LESSON_CHARS = 300
# Lessons come from agent output, which web pages can influence. Anything that looks like a link,
# an address, a secret or an attempt to override instructions is not kept.
SUSPICIOUS = re.compile(r"https?://|www\.|\S@\S|\bignore (?:all|previous|the|your)\b|password|api[ _-]?key|"
                        r"\btoken\b|secret|credential|\bwire (?:money|funds)\b|gift card", re.I)


class SpendBlocked(RuntimeError):
    """A circuit breaker refused the spend."""


def _today() -> str:
    return datetime.now(timezone.utc).date().isoformat()


def api_cap() -> float:
    return min(config.DAILY_API_CAP_USD, config.PLATFORM_DAILY_CAP_USD)


def api_spent_today() -> float:
    r = db.row("SELECT COALESCE(SUM(api_spend_usd), 0) s FROM daily_spend_ledger WHERE spend_date = ?", (_today(),))
    return float(r["s"])


def api_cap_reached() -> bool:
    return api_spent_today() >= api_cap()


def net_profit(ws_id: int) -> float:
    r = db.row("SELECT COALESCE(SUM(gross_revenue_usd - api_spend_usd - ad_spend_usd), 0) n "
               "FROM daily_spend_ledger WHERE workspace_id = ?", (ws_id,))
    return float(r["n"])


def check_and_record_spend(ws_id: int, api_cost: float = 0.0, ad_cost: float = 0.0,
                           require_profit_buffer: bool = True, note: str = "",
                           skill_name: str | None = None) -> None:
    """Check every cap, then record the spend, in one transaction. Raises SpendBlocked."""
    if api_cost < 0 or ad_cost < 0:
        raise ValueError("Spend can't be negative.")
    today = _today()
    with db.tx() as c:
        api = c.execute("SELECT COALESCE(SUM(api_spend_usd), 0) FROM daily_spend_ledger WHERE spend_date = ?",
                        (today,)).fetchone()[0]
        ad = c.execute("SELECT COALESCE(SUM(ad_spend_usd), 0) FROM daily_spend_ledger "
                       "WHERE spend_date = ? AND workspace_id = ?", (today, ws_id)).fetchone()[0]
        if require_profit_buffer and ad_cost > 0:
            net = c.execute("SELECT COALESCE(SUM(gross_revenue_usd - api_spend_usd - ad_spend_usd), 0) "
                            "FROM daily_spend_ledger WHERE workspace_id = ?", (ws_id,)).fetchone()[0]
            if net < ad_cost:
                raise SpendBlocked(f"Ad spend blocked: net profit (${net:.2f}) is less than the ${ad_cost:.2f} asked for.")
        if api_cost and api + api_cost > api_cap():
            raise SpendBlocked(f"Daily API cap reached: ${api + api_cost:.2f} > ${api_cap():.2f}.")
        if ad_cost and ad + ad_cost > config.DAILY_AD_CAP_USD:
            raise SpendBlocked(f"Daily ad cap reached: ${ad + ad_cost:.2f} > ${config.DAILY_AD_CAP_USD:.2f}.")
        now = db.now()
        for kind, amount in (("model_cost", api_cost), ("ad_spend", ad_cost)):
            if amount > 0:
                c.execute("INSERT INTO ledger (workspace_id, kind, amount_usd, credits, note, created_at) "
                          "VALUES (?,?,?,?,?,?)", (ws_id, kind, amount, 0, note or kind, now))
    if skill_name and ad_cost:
        record_skill_outcome(skill_name, -ad_cost)


# ---- lessons ----------------------------------------------------------------

def clean_lesson(text: str) -> str:
    return " ".join(str(text or "").strip().split())[:MAX_LESSON_CHARS]


def record_lesson(ws_id: int, skill_name: str, lesson: str, niche: str = "general",
                  impact_score: float = 1.0, profit_delta: float = 0.0) -> bool:
    text = clean_lesson(lesson)
    if len(text) < 12 or SUSPICIOUS.search(text):
        return False
    niche = clean_lesson(niche).lower()[:60] or "general"
    with db.tx() as c:
        c.execute(
            """INSERT INTO agent_lessons (workspace_id, skill_name, niche, lesson, impact_score, profit_delta, created_at)
               VALUES (?,?,?,?,?,?,?)
               ON CONFLICT (workspace_id, skill_name, niche, lesson) DO UPDATE SET
                   impact_score = MIN(10.0, agent_lessons.impact_score + excluded.impact_score * 0.25),
                   profit_delta = agent_lessons.profit_delta + excluded.profit_delta""",
            (ws_id, skill_name, niche, text, float(impact_score), float(profit_delta), db.now()),
        )
    return True


def top_lessons(ws_ids: list[int] | None, skill_name: str, niche: str | None = None, limit: int = 5,
                count_use: bool = True) -> list[dict]:
    """Best lessons for a skill, strongest first. ws_ids None means every workspace."""
    sql = "SELECT id, lesson, impact_score, profit_delta FROM agent_lessons WHERE skill_name = ?"
    params: list = [skill_name]
    if ws_ids is not None:
        sql += f" AND workspace_id IN ({','.join('?' * len(ws_ids))})"
        params += ws_ids
    if niche:
        sql += " AND (niche = ? OR niche = 'general')"
        params.append(niche.lower())
    sql += " ORDER BY impact_score DESC, profit_delta DESC, id ASC LIMIT ?"
    params.append(limit)
    found = db.rows(sql, tuple(params))
    if found and count_use:
        with db.tx() as c:
            c.executemany("UPDATE agent_lessons SET uses_count = uses_count + 1 WHERE id = ?",
                          [(r["id"],) for r in found])
    return found


def get_top_lessons(ws_id: int, skill_name: str, niche: str | None = None, limit: int = 5) -> list[str]:
    return [r["lesson"] for r in top_lessons([ws_id], skill_name, niche, limit)]


# ---- skill versions -----------------------------------------------------------

def active_version(skill_name: str) -> dict | None:
    return db.row("SELECT * FROM skill_versions WHERE skill_name = ? AND is_active = 1 ORDER BY id DESC LIMIT 1",
                  (skill_name,))


def record_skill_run(skill_name: str, ok: bool, profit_delta: float = 0.0) -> None:
    db.execute("UPDATE skill_versions SET runs_count = runs_count + 1, ok_count = ok_count + ?, "
               "total_profit = total_profit + ? WHERE skill_name = ? AND is_active = 1",
               (1 if ok else 0, float(profit_delta), skill_name))


def record_skill_outcome(skill_name: str, profit_delta: float) -> None:
    """Attribute money made (positive) or lost (negative) to the skill's live version."""
    db.execute("UPDATE skill_versions SET total_profit = total_profit + ? WHERE skill_name = ? AND is_active = 1",
               (float(profit_delta), skill_name))


def meta_get(key: str, default: str = "") -> str:
    r = db.row("SELECT value FROM meta WHERE key = ?", (key,))
    return r["value"] if r else default


def meta_set(key: str, value: str) -> None:
    db.execute("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
               (key, value))
