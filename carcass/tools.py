"""Ecosystem tools: how agents see each other, share work and ask the human for permission.

Internet access comes from Anthropic's server-side web_search / web_fetch tools (declared in
runtime.py). The tools here run inside this app, against its own database.
"""

import json

from . import change_order, config, db, invoice, eng_sandbox, learning_db, rbac, quote, schedule, shop_floor, takeoff

APPROVAL_KINDS = ["account", "spend", "publish", "contact", "legal", "other"]


def _tool(name: str, description: str, properties: dict) -> dict:
    return {
        "name": name,
        "description": description,
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": properties,
            "required": list(properties),
            "additionalProperties": False,
        },
    }


TOOL_DEFS = [
    _tool(
        "read_board",
        "Read the newest posts on the shared board that every agent and the owner can see. "
        "Use channel 'all' for every channel.",
        {
            "channel": {"type": "string", "description": "Channel name, or 'all'."},
            "limit": {"type": "integer", "description": "How many posts (1-50)."},
        },
    ),
    _tool(
        "post_to_board",
        "Post an update, finding or deliverable to the shared board.",
        {
            "channel": {"type": "string", "description": "e.g. general, research, products, launch"},
            "body": {"type": "string"},
        },
    ),
    _tool(
        "list_agents",
        "List the agents living in this ecosystem, with their roles and skills.",
        {},
    ),
    _tool(
        "delegate_task",
        "Hand a task to another agent. It runs later, on its own, and posts its result to the "
        "board. Give a complete brief: goal, inputs, exact deliverable.",
        {
            "agent_name": {"type": "string"},
            "brief": {"type": "string"},
        },
    ),
    _tool(
        "save_memory",
        "Save a durable fact or decision you will need in future runs.",
        {"note": {"type": "string"}},
    ),
    _tool(
        "request_human_approval",
        "Ask the owner for permission before anything that touches accounts, money, the public, "
        "real people or legal matters. Returns immediately; the owner's decision arrives later "
        "as a new task for you. Do not act as if it was approved.",
        {
            "kind": {"type": "string", "enum": APPROVAL_KINDS},
            "summary": {"type": "string", "description": "One line: what you want to do."},
            "details": {"type": "string", "description": "Exactly what will happen, step by step."},
            "est_cost_usd": {"type": "number", "description": "0 if free."},
        },
    ),
    _tool(
        "roof_takeoff",
        "Material takeoff for a ribbed steel roof (gable or shed): panels cut to length, strapping, "
        "trim, closures, screws and underlayment, each with its formula. Quantities only, no prices. "
        "Use this instead of counting by hand.",
        {
            "length_ft": {"type": "number", "description": "Building length along the ridge (gable) or eaves (shed)."},
            "width_ft": {"type": "number", "description": "Building width the roof spans, wall to wall."},
            "pitch_rise": {"type": "number", "description": "Rise per 12, e.g. 4 for 4/12."},
            "style": {"type": "string", "enum": ["gable", "shed"]},
            "eave_overhang_in": {"type": "number", "description": "Overhang at each eave, inches (12 if not given)."},
            "rake_overhang_in": {"type": "number", "description": "Overhang at each gable end, inches (12 if not given)."},
            "panel_coverage_in": {"type": "number", "description": "Net coverage of one panel, inches (36 if not given)."},
            "purlin_spacing_in": {"type": "number", "description": "Strapping spacing up the slope, inches (24 if not given)."},
        },
    ),
    _tool(
        "quote_build",
        "Price a steel roof job from its takeoff, the owner's price list and the owner's rates: "
        "materials, labour, extras, overhead, contingency, markup and HST. Returns the owner's internal "
        "sheet. Any item with no price is flagged and the quote is marked incomplete. Never send the "
        "result to a customer: the owner reviews and approves every quote.",
        {
            "length_ft": {"type": "number"},
            "width_ft": {"type": "number"},
            "pitch_rise": {"type": "number"},
            "style": {"type": "string", "enum": ["gable", "shed"]},
            "eave_overhang_in": {"type": "number"},
            "rake_overhang_in": {"type": "number"},
            "panel_coverage_in": {"type": "number"},
            "purlin_spacing_in": {"type": "number"},
            "labour_rate_per_hour": {"type": "number", "description": "The owner's rate. Ask if not given."},
            "crew_size": {"type": "integer"},
            "squares_per_crew_day": {"type": "number", "description": "Roofing squares the crew installs in a day."},
            "overhead_pct": {"type": "number"},
            "contingency_pct": {"type": "number"},
            "markup_pct": {"type": "number"},
            "extras": {"type": "string", "description": "Flat costs as 'Dumpster=450; Delivery=80', or ''."},
        },
    ),
    {
        "name": "change_order",
        "description": "Price a change order against a job: added work priced from the owner's price list and "
        "rates with overhead, contingency and markup; removed work credited at cost. Flags missing prices, "
        "material already bought, and work done before signing. If the job exists it logs the CO as a draft. "
        "Never marks a change order approved or signed: only the owner does.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "job_id": {"type": "string"},
                "description": {"type": "string", "description": "What changed and why, in plain words."},
                "items": {"type": "array", "items": {
                    "type": "object",
                    "properties": {
                        "action": {"type": "string", "enum": ["add", "remove"]},
                        "item": {"type": "string"},
                        "qty": {"type": "number"},
                        "unit_price": {"type": "number", "description": "0 to use the owner's price list."},
                        "labour_hours": {"type": "number", "description": "Person-hours added or saved."},
                        "already_bought": {"type": "boolean"},
                    },
                    "required": ["action", "item", "qty", "unit_price", "labour_hours", "already_bought"],
                    "additionalProperties": False}},
                "labour_rate_per_hour": {"type": "number"},
                "crew_size": {"type": "integer"},
                "overhead_pct": {"type": "number"},
                "contingency_pct": {"type": "number"},
                "markup_pct": {"type": "number"},
                "admin_fee": {"type": "number"},
                "credit_markup": {"type": "boolean"},
                "work_already_done": {"type": "boolean"},
            },
            "required": ["job_id", "description", "items", "labour_rate_per_hour", "crew_size", "overhead_pct",
                         "contingency_pct", "markup_pct", "admin_fee", "credit_markup", "work_already_done"],
            "additionalProperties": False,
        },
    },
    {
        "name": "job_schedule",
        "description": "Lay a job's tasks onto working days from a start date: weekends and the owner's holidays "
        "skipped, half-day steps, a buffer for weather. Task lengths come from the owner's production rates "
        "(work out days as quantity / per-crew-day rate). Returns start and finish dates for every task.",
        "strict": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                "tasks": {"type": "array", "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "days": {"type": "number", "description": "Crew-days of work, before buffer."},
                        "after": {"type": "array", "items": {"type": "string"},
                                  "description": "Earlier tasks it waits for. Empty: waits for the task before it."},
                        "starts_on_day_one": {"type": "boolean"},
                    },
                    "required": ["name", "days", "after", "starts_on_day_one"],
                    "additionalProperties": False}},
                "buffer_pct": {"type": "number"},
                "work_saturdays": {"type": "boolean"},
                "holidays": {"type": "array", "items": {"type": "string"}, "description": "YYYY-MM-DD dates off."},
            },
            "required": ["start_date", "tasks", "buffer_pct", "work_saturdays", "holidays"],
            "additionalProperties": False,
        },
    },
    _tool(
        "invoice_preview",
        "Read a job's money: contract total (original quote plus signed change orders), what's been invoiced, "
        "paid and owing, and a preview of the next draw's invoice. Read-only: it issues nothing and records "
        "no payment. Only the owner issues invoices and marks payments.",
        {"job_id": {"type": "string"}},
    ),
]


# Given only to agents with the cad-physics skill, and only when the server enables the sandbox.
ENGINEERING_TOOL = _tool(
    "engineering_calc",
    "Run a Python script in the engineering sandbox (numpy, scipy, sympy, pint for units, ezdxf for 2D "
    "drawings, cadquery for 3D when installed) to compute loads, heat, centre of gravity or geometry and to "
    "write files such as <job>.dxf, <job>.step and <job>_bom.csv in the working folder. Print every result "
    "with units. Returns the printed output, any errors and the files made.",
    {
        "job_id": {"type": "string", "description": "The build's job id, e.g. CAB-711. Files are kept per job."},
        "purpose": {"type": "string", "description": "One line: what this run checks or makes."},
        "python_code": {"type": "string", "description": "A complete Python script."},
    },
)

# Given to agents with the shop-logistics or cad-physics skill.
SHOP_TOOL = _tool(
    "shop_floor",
    "The shop floor digital twin. action 'floor': zones, work orders and stock. 'locate': one job's station, "
    "stage, reserved parts sorted by grid steps and the pick route. 'reserve_bom': reserve parts for a job from "
    "a BOM, either bom_csv_file (a CSV made by engineering_calc for that job) or bom_lines ('sku,qty' one per "
    "line). 'check_in': set a job's stage and completion_pct (1-100, or 0 to leave it). 'picked': mark the SKUs "
    "in bom_lines (one per line) as collected for the job. Use '' or 0 for fields an action doesn't need.",
    {
        "action": {"type": "string", "enum": ["floor", "locate", "reserve_bom", "check_in", "picked"]},
        "job_id": {"type": "string"},
        "stage": {"type": "string"},
        "completion_pct": {"type": "integer"},
        "bom_csv_file": {"type": "string"},
        "bom_lines": {"type": "string"},
    },
)


def _engineering(agent: dict, task: dict, args: dict) -> tuple[str, bool]:
    if not config.ENGINEERING_ENABLED:
        return "The engineering sandbox is off on this server (the owner turns it on with CARCASS_ENGINEERING=1).", True
    ws = db.get_workspace(agent["workspace_id"])
    if not ws or not ws["is_owner"]:
        return "The engineering sandbox only runs in the owner's workspace.", True
    job_id = (args.get("job_id") or "").strip()
    if task.get("requested_by"):
        seat = rbac.get_user(task["requested_by"])
        try:
            rbac.authorize_action(seat, "run_agents", agent.get("department"), 0.0, f"engineering:{job_id}")
        except (PermissionError, TypeError) as e:
            return f"Not allowed for the person who asked for this task: {e}", True
    if learning_db.api_cap_reached():
        return "Stopped: the platform's daily budget is used up.", True
    try:
        r = eng_sandbox.run_engineering_script(args.get("python_code") or "", ws["id"], job_id)
    except ValueError as e:
        return str(e), True
    files = "\n".join(f"- {f}  (download: /api/artifacts/{job_id}/{f})" for f in r["artifacts"]) or "(none)"
    text = (f"{'Succeeded' if r['success'] else 'FAILED'}: {args.get('purpose') or 'engineering run'}\n\n"
            f"Output:\n{r['stdout'] or '(nothing printed)'}\n\nErrors:\n{r['stderr'] or '(none)'}\n\n"
            f"Files for {job_id}:\n{files}")
    return text, not r["success"]


def _shop(agent: dict, args: dict) -> tuple[str, bool]:
    ws_id, action, job = agent["workspace_id"], args.get("action"), (args.get("job_id") or "").strip()
    try:
        if action == "floor":
            st = shop_floor.floor_state(ws_id)
            if not st["zones"]:
                return "The shop floor is empty. The owner can map zones on the Shop floor screen.", False
            orders = "\n".join(f"- {w['job_id']} ({w['cabinet_name']}) at {w['current_zone_id']}: {w['stage']}, "
                               f"{w['completion_pct']}%" for w in st["work_orders"]) or "(none)"
            stock = "\n".join(f"- {i['part_sku']} x{i['qty_on_hand']} in {i['zone_id']}/{i['bin_code']}"
                              + (f" reserved for {i['reserved_for_job']}" if i["reserved_for_job"] else "")
                              for i in st["inventory"][:60]) or "(none)"
            return (f"Grid {st['grid']['cols']} x {st['grid']['rows']}, {len(st['zones'])} zones.\n"
                    f"Work orders:\n{orders}\n\nStock:\n{stock}"), False
        if action == "locate":
            r = shop_floor.locate_job_and_pick_list(ws_id, job)
            if "error" in r:
                return r["error"], True
            r["route"] = {"stops": r["route"]["stops"], "steps": r["route"]["steps"]}
            return json.dumps(r, indent=1), False
        if action == "reserve_bom":
            if args.get("bom_csv_file"):
                path = eng_sandbox.artifact_path(ws_id, job, args["bom_csv_file"])
                if not path:
                    return f"No file {args['bom_csv_file']!r} for job {job}.", True
                bom = shop_floor.parse_bom_csv(path.read_text(encoding="utf-8", errors="replace"))
            else:
                bom = shop_floor.parse_bom_csv("sku,qty\n" + (args.get("bom_lines") or ""))
            if not bom:
                return "The BOM had no sku and qty lines.", True
            return json.dumps(shop_floor.reserve_from_bom(ws_id, job, bom), indent=1), False
        if action == "check_in":
            pct = args.get("completion_pct") or 0
            if not args.get("stage") and pct <= 0:
                return "Give the stage, the completion percentage, or both.", True
            w = shop_floor.check_in(ws_id, job, by=agent["name"], stage=args.get("stage") or None,
                                    completion_pct=pct if pct > 0 else None)
            return f"{w['job_id']}: {w['stage']}, {w['completion_pct']}% at {w['current_zone_id']}.", False
        if action == "picked":
            skus = [line.split(",")[0].strip() for line in (args.get("bom_lines") or "").splitlines() if line.strip()]
            n = shop_floor.mark_picked_for_job(ws_id, job, skus)
            return f"Marked {n} bin(s) as picked for {job}.", False
        return f"Unknown action {action!r}.", True
    except ValueError as e:
        return str(e), True


class ToolContext:
    def __init__(self, agent: dict, task: dict):
        self.agent = agent
        self.task = task


def run_tool(ctx: ToolContext, name: str, args: dict) -> tuple[str, bool]:
    """Execute one ecosystem tool. Returns (result_text, is_error)."""
    agent, task = ctx.agent, ctx.task
    try:
        if name == "read_board":
            channel = args.get("channel") or "all"
            limit = max(1, min(int(args.get("limit") or 20), 50))
            posts = db.board(agent["workspace_id"], limit, None if channel == "all" else channel)
            if not posts:
                return "The board is empty.", False
            return "\n".join(
                f"[{p['created_at']}] #{p['channel']} {p['author']}: {p['body']}"
                for p in reversed(posts)
            ), False

        if name == "post_to_board":
            db.post(agent["workspace_id"], agent["name"], args["body"], args.get("channel") or "general")
            return "Posted.", False

        if name == "list_agents":
            return json.dumps(
                [
                    {"name": a["name"], "tier": a["tier"], "skills": a["skills"],
                     "status": a["status"], "role": a["role"][:160]}
                    for a in db.list_agents(agent["workspace_id"])
                ],
                indent=1,
            ), False

        if name == "delegate_task":
            target = db.get_agent_by_name(agent["workspace_id"], args["agent_name"])
            if not target:
                return f"No agent named {args['agent_name']!r}. Use list_agents.", True
            if target["id"] == agent["id"]:
                return "You cannot delegate to yourself.", True
            depth = task["depth"] + 1
            if depth > config.MAX_DELEGATION_DEPTH:
                return (
                    f"Delegation chain too deep (max {config.MAX_DELEGATION_DEPTH}). "
                    "Do the work yourself or post it to the board for the owner."
                ), True
            try:
                tid = db.add_task(
                    target["id"],
                    f"Brief from {agent['name']}:\n{args['brief']}",
                    source=f"agent:{agent['name']}",
                    depth=depth,
                )
            except db.QueueFull as e:
                return f"Could not delegate: {e} Post the brief to the board instead.", True
            return f"Queued as task #{tid} for {target['name']}. Its result will appear on the board.", False

        if name == "save_memory":
            db.remember(agent["id"], args["note"])
            return "Saved.", False

        if name == "request_human_approval":
            kind = args["kind"] if args["kind"] in APPROVAL_KINDS else "other"
            aid = db.execute(
                """INSERT INTO approvals (workspace_id, agent_id, task_id, kind, summary, details, est_cost_usd, created_at)
                   VALUES (?,?,?,?,?,?,?,?)""",
                (agent["workspace_id"], agent["id"], task["id"], kind, args["summary"], args["details"],
                 float(args.get("est_cost_usd") or 0), db.now()),
            )
            db.post(agent["workspace_id"], agent["name"], f"Requested approval #{aid} ({kind}): {args['summary']}", "approvals")
            return (
                f"Approval #{aid} is pending with the owner. Carry on with other work; "
                "you'll get the decision as a new task."
            ), False

        if name == "roof_takeoff":
            spec = takeoff.RoofSpec(**{k: args[k] for k in (
                "length_ft", "width_ft", "pitch_rise", "style", "eave_overhang_in",
                "rake_overhang_in", "panel_coverage_in", "purlin_spacing_in")})
            return takeoff.to_text(takeoff.steel_roof(spec)), False

        if name == "quote_build":
            spec = takeoff.RoofSpec(**{k: args[k] for k in (
                "length_ft", "width_ft", "pitch_rise", "style", "eave_overhang_in",
                "rake_overhang_in", "panel_coverage_in", "purlin_spacing_in")})
            roof = takeoff.steel_roof(spec)
            extras = {}
            for part in (args.get("extras") or "").split(";"):
                if "=" in part:
                    k, v = part.split("=", 1)
                    extras[k.strip()] = v.strip().replace("$", "").replace(",", "")
            rates = quote.Rates(
                labour_rate_per_hour=args["labour_rate_per_hour"], crew_size=args["crew_size"],
                overhead_pct=args["overhead_pct"], contingency_pct=args["contingency_pct"],
                markup_pct=args["markup_pct"], extras=extras)
            prices = quote.load_price_list(agent["workspace_id"])
            q = quote.build_quote(roof, prices, rates, quote.roof_labour(roof, args["squares_per_crew_day"]))
            text = takeoff.to_text(roof) + "\n\n" + quote.to_internal_text(q)
            if not prices:
                text += ("\n\nThere is no price list yet. Ask the owner to fill in the prices on the console's "
                         "Quotes tab (/console):\n" + quote.price_list_template(roof))
            return text, False

        if name == "change_order":
            items = [change_order.ChangeItem(
                i["action"], i["item"], i["qty"],
                unit_price=(i["unit_price"] or None), labour_hours=i["labour_hours"],
                already_bought=i["already_bought"]) for i in args["items"]]
            rates = quote.Rates(
                labour_rate_per_hour=args["labour_rate_per_hour"], crew_size=args["crew_size"],
                overhead_pct=args["overhead_pct"], contingency_pct=args["contingency_pct"],
                markup_pct=args["markup_pct"])
            c = change_order.price_change(items, quote.load_price_list(agent["workspace_id"]), rates,
                                          admin_fee=args["admin_fee"], credit_markup=args["credit_markup"],
                                          work_already_done=args["work_already_done"])
            text = change_order.to_internal_text(c)
            if c["complete"] and change_order.load_job(agent["workspace_id"], args["job_id"]):
                logged = change_order.add_change_order(agent["workspace_id"], args["job_id"], args["description"], c)
                text += f"\nLogged as {logged['number']} (draft) on job {args['job_id']}."
            return text, False

        if name == "job_schedule":
            from datetime import date as _date
            tasks = [schedule.Task(t["name"], t["days"],
                                   after=[] if t["starts_on_day_one"] else (t["after"] or None))
                     for t in args["tasks"]]
            sched = schedule.build_schedule(
                tasks, _date.fromisoformat(args["start_date"]), buffer_pct=args["buffer_pct"],
                work_saturdays=args["work_saturdays"],
                holidays=[_date.fromisoformat(h) for h in args["holidays"]])
            return schedule.to_text(sched), False

        if name == "invoice_preview":
            st = invoice.statement(agent["workspace_id"], args["job_id"])
            try:
                nxt = invoice.to_text(invoice.make_invoice(agent["workspace_id"], args["job_id"], save=False), st)
            except ValueError as e:
                nxt = f"No next draw: {e}"
            return (f"Contract ${st['contract_total']:,} | invoiced ${st['invoiced']:,} | paid ${st['paid']:,} | "
                    f"owing ${st['owing_now']:,} | left to invoice ${st['left_to_invoice']:,}\n\n"
                    f"PREVIEW of the next invoice (not issued):\n{nxt}"), False

        if name == "engineering_calc":
            return _engineering(agent, task, args)

        if name == "shop_floor":
            return _shop(agent, args)

        return f"Unknown tool {name!r}.", True
    except (KeyError, ValueError, TypeError) as e:
        return f"Bad input for {name}: {e}", True
