"""The rebuilt worlds of the live page (live/src/45-world.js, CX.world).

Each world lays out the departments, civic buildings and the 59 districts without overlaps, keeps buildings off its
streets and water, joins everything into one path network people can walk, has build lots for the crew's builds and
the rank unlocks, and moves crew builds saved on the old camp's plots onto those lots. The walled camp is unchanged.
"""
import json
import pathlib
import shutil
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODULE = ROOT / "live" / "src" / "45-world.js"
PAGE = ROOT / "live" / "carcass-live.html"
NODE = shutil.which("node")
pytestmark = pytest.mark.skipif(NODE is None, reason="needs node")

SYSTEMS = ["exchange", "forum", "treasury", "townhall", "library", "workshop", "post", "academy", "canteen", "gate", "quantum"]
# the crew's five builds in the live page today, all on the old camp's plots outside the walls
CREW = [("beacon", 0, 112), ("courier", 0, -112), ("archive", -118, 0), ("granary", 118, 0), ("watchtower", -30, 112)]


def world(wid: str) -> dict:
    js = f"""
const window = {{ CX: {{}} }}, location = {{ search: "?world={wid}", href: "http://x/?world={wid}" }}, localStorage = {{ getItem: () => null, setItem() {{}} }};
new Function("window", "location", "localStorage", require("fs").readFileSync({json.dumps(str(MODULE))}, "utf8"))(window, location, localStorage);
const W = window.CX.world;
const ZONES = {{ command: [0, -16], research: [-50, -40], product: [50, -40], marketing: [-50, 42], finance: [50, 42] }};
const OUTER = new Set(); for (let i = 0; i < 59; i++) {{ OUTER.add("d" + i); ZONES["d" + i] = [999, 999]; }}
const SYSTEMS = {{}}; for (const k of {json.dumps(SYSTEMS)}) SYSTEMS[k] = {{ at: [0, 0] }};
const L = W.layout({{ ZONES, SYSTEMS, OUTER }});
const out = {{ on: W.on(), id: W.id() }};
if (L) {{
  const R = L.rects, hit = W._debug.rectHit, overlaps = [], blocked = [], wet = [];
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) if (hit(R[i], R[j], 1)) overlaps.push(R[i].key + " " + R[j].key);
  for (const p of L.paths) {{
    const ends = R.filter(r => [p.pts[0], p.pts[p.pts.length - 1]].some(q => Math.abs(q[0] - r.x) * 2 < r.w + 1 && Math.abs(q[1] - r.z) * 2 < r.d + 1));
    for (const q of p.pts.slice(2, -2)) for (const r of R) if (!ends.includes(r) && Math.abs(q[0] - r.x) * 2 < r.w + p.w && Math.abs(q[1] - r.z) * 2 < r.d + p.w) blocked.push(p.kind + " " + r.key);
  }}
  for (const wt of L.water) for (const r of R) if (wt.pts.some(q => Math.abs(q[0] - r.x) * 2 < r.w + wt.w && Math.abs(q[1] - r.z) * 2 < r.d + wt.w)) wet.push(r.key);
  if (L.lake) for (const r of R) {{
    const cs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => [r.x + a * r.w / 2, r.z + b * r.d / 2]);
    if (!L.islands.some(s => cs.every(c => Math.hypot(c[0] - s.x, c[1] - s.z) < s.r - 1))) wet.push(r.key);
  }}
  const g = W._debug.graph(), seen = new Uint8Array(g.nodes.length), st = [0]; seen[0] = 1;
  while (st.length) {{ const u = st.pop(); for (const [v] of g.adj[u]) if (!seen[v]) {{ seen[v] = 1; st.push(v); }} }}
  let routed = 0, tried = 0;
  for (let k = 0; k < 40; k++) {{ const a = R[(k * 7) % R.length], b = R[(k * 13 + 5) % R.length]; if (Math.hypot(a.x - b.x, a.z - b.z) < 30) continue; tried++; if (W.route(a.x, a.z, b.x, b.z).length) routed++; }}
  const crew = {json.dumps(CREW)}.map(([kind, x, z], i) => W.place({{ id: "b" + i, type: "build", kind, x, z, w: 14, d: 14 }}));
  Object.assign(out, {{ overlaps, blocked, wet, connected: seen.reduce((a, b) => a + b, 0) === g.nodes.length, routed, tried,
    outerPlaced: [...OUTER].every(d => ZONES[d][0] !== 999), lots: L.lots.length,
    crewOnLots: crew.every(b => L.lots.some(l => l.x === b.x && l.z === b.z)), crewLotsDistinct: new Set(crew.map(b => b.x + "," + b.z)).size,
    freeLots: W.freeLots().length, huts: W.huts().length, obstacles: W.obstacles().length, survey: W.survey(),
    noWoodsOnStreets: !W.treeOK(0, 120) || {json.dumps(wid)} === "ring" }});
}}
process.stdout.write(JSON.stringify(out));
"""
    return json.loads(subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout)


@pytest.mark.parametrize("wid", ["garden", "ring", "isles"])
def test_each_world_is_laid_out_cleanly(wid):
    w = world(wid)
    assert w["on"] and w["id"] == wid
    assert w["outerPlaced"], "every district gets a plot"
    assert w["overlaps"] == [], "no two buildings or lots overlap"
    assert w["blocked"] == [], "no street or bridge runs through a building"
    assert w["wet"] == [], "nothing stands in the water"
    assert w["survey"]


@pytest.mark.parametrize("wid", ["garden", "ring", "isles"])
def test_people_can_walk_everywhere(wid):
    w = world(wid)
    assert w["connected"], "one path network: every street, walk and bridge joins up"
    assert w["tried"] > 20 and w["routed"] == w["tried"]


@pytest.mark.parametrize("wid", ["garden", "ring", "isles"])
def test_build_lots_hold_the_crews_builds_and_the_rank_unlocks(wid):
    w = world(wid)
    assert w["lots"] >= 15, "room for the 5 crew builds and at least 10 more unlocks"
    assert w["crewOnLots"] and w["crewLotsDistinct"] == len(CREW)
    assert w["freeLots"] == w["lots"] - len(CREW)


def test_the_walled_camp_is_left_alone():
    w = world("classic")
    assert w == {"on": False, "id": "classic"}


def test_the_page_asks_the_world_module():
    page = PAGE.read_text()
    for hook in ["CX?.world?.layout?.({ ZONES, SYSTEMS, OUTER })", "CX?.world?.huts?.()", "CX?.world?.obstacles?.()",
                 "CX.world.build(this)", "this.tripTo(o,", "CX?.world?.place?.(x)", "CX?.world?.freeLots?.()"]:
        assert hook in page, hook
    assert page.index("CX?.world?.layout?.") < page.index("const DEFAULT_ZONES")
