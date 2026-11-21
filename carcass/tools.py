"""Ecosystem tools: how agents see each other, share work and ask the human for permission.

Internet access comes from Anthropic's server-side web_search / web_fetch tools (declared in
runtime.py). The tools here run inside this app, against its own database.
"""

import json

from . import config, db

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
]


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

        return f"Unknown tool {name!r}.", True
    except (KeyError, ValueError, TypeError) as e:
        return f"Bad input for {name}: {e}", True
