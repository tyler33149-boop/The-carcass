"""End-to-end pipeline test with OpenRouter mocked out."""

import json

from carcass.config import Settings
from carcass.manager import Manager


def fake_chat_factory(scores):
    scores = iter(scores)

    def fake_complete(self, body):
        system = body["messages"][0]["content"]
        if "intake/triage" in system:
            text = json.dumps({"task": "proofread", "plan": "fix typos", "output_format": "md",
                               "acceptance": ["no typos"], "risk": "low"})
        elif "quality reviewer" in system:
            text = json.dumps({"score": next(scores), "issues": ["typo left"], "summary": "ok"})
        else:
            text = "Clean text."
        return {"choices": [{"message": {"content": text}}], "usage": {"cost": 0.01}, "model": body["model"]}

    return fake_complete


def make(tmp_path, monkeypatch, scores):
    monkeypatch.setattr("carcass.llm.LLM._complete", fake_chat_factory(scores))
    s = Settings(api_key="x", data_dir=tmp_path, ntfy_topic="")
    m = Manager(s)
    (s.inbox / "doc.txt").write_text("Teh quick brwn fox.")
    (s.inbox / "doc.txt.job.json").write_text(json.dumps({"price_usd": 5, "client": "a"}))
    return s, m


def test_happy_path(tmp_path, monkeypatch):
    s, m = make(tmp_path, monkeypatch, [9])
    assert m.tick() == 1
    job = m.store.get(1)
    assert job["status"] == "review" and job["qa_score"] == 9 and job["price_usd"] == 5
    dest = m.approve(1)
    assert open(dest).read().strip() == "Clean text."
    assert "approved revenue $5.00" in m.summary()
    assert (s.data_dir / "REPORT.md").exists()


def test_revision_then_flag(tmp_path, monkeypatch):
    s, m = make(tmp_path, monkeypatch, [3, 4, 5])
    m.tick()  # draft -> qa fail -> back to triaged
    m.tick()  # revision 1 -> qa fail
    m.tick()  # revision 2 -> qa fail -> flagged for human
    job = m.store.get(1)
    assert job["status"] == "review" and job["revisions"] == 2
    assert job["qa_notes"].startswith("FLAGGED")


def test_budget_cap_pauses(tmp_path, monkeypatch):
    s, m = make(tmp_path, monkeypatch, [9])
    m.s.daily_budget_usd = 0.0
    m.tick()
    assert m.paused_for_budget
    assert m.store.get(1)["status"] == "new"
