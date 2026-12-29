# Live page redesign: plan

Spec: `docs/superpowers/specs/2026-12-29-crew-redesign-design.md`. Each task: failing test, code, `python3
tools/build_live.py`, `uv run pytest -q`, commit. Pure functions are tested in node, as in `tests/test_live_today.py`.

- [ ] 1. `94-steady.js`: `staleWhy(t, hrs)`, `orphan(t, now)`, `retryIn(t)`, `resumeNote(t)`, `requeue(t, why)`; hooks in
      `staleReason`, `runTask` and the start-up sweep. Tests: `tests/test_live_steady.py`.
- [ ] 2. `95-brief.js`: `parse(reply, names)`, `plain(text)`, `jobText(text, brief)`, `parseCheck(reply, n)`,
      `submit(text)`, `after(...)`. Tests: `tests/test_live_brief.py`.
- [ ] 3. `96-lean.js`: `focused(t)`, `rules(ctx)`, `skills(list, prompt)`, `tools(list, t, dept)`. Tests:
      `tests/test_live_focus.py`.
- [ ] 4. Home, Work, menu, Live style. Tests: `tests/test_live_today.py`, `tests/test_live_jobs.py`.
- [ ] 5. Browser run of the whole flow with a stand-in AI, phone and desktop shots, `tools/qa/shoot.js`, full tests.

Watch for: the AI's reply is not valid JSON; no agents hired yet; the usage limit is hit while a brief is written; two
open tabs; frozen database records; a viewer who can't write.
