"""Selling credits with Stripe Checkout. Disabled until STRIPE_SECRET_KEY is set."""

import stripe

from . import config, db


def enabled() -> bool:
    # Taking card payments needs the internet, so it is off in offline mode by definition.
    return bool(not config.OFFLINE and config.STRIPE_SECRET_KEY and config.STRIPE_WEBHOOK_SECRET)


def _client() -> stripe.StripeClient:
    return stripe.StripeClient(config.STRIPE_SECRET_KEY)


def create_checkout(ws_id: int, pack_id: str) -> str:
    """Start a Stripe Checkout for a credit pack. Returns the URL to send the buyer to."""
    cents, credits = config.CREDIT_PACKS[pack_id]
    session = _client().v1.checkout.sessions.create(params={
        "mode": "payment",
        "line_items": [{
            "quantity": 1,
            "price_data": {
                "currency": "usd",
                "unit_amount": cents,
                "product_data": {"name": f"Carcass credits: {pack_id} ({credits:,} credits)"},
            },
        }],
        "client_reference_id": str(ws_id),
        "metadata": {"workspace_id": str(ws_id), "pack": pack_id, "credits": str(credits)},
        "success_url": f"{config.PUBLIC_URL}/?paid=1",
        "cancel_url": f"{config.PUBLIC_URL}/?paid=0",
    })
    return session.url


def verify_event(payload: bytes, signature: str):
    """Check the webhook really came from Stripe. Raises on a bad signature."""
    return _client().construct_event(payload, signature, config.STRIPE_WEBHOOK_SECRET)


def apply_paid_session(session: dict) -> bool:
    """Credit the workspace for a completed checkout. Safe to call twice for the same session."""
    if session.get("payment_status") != "paid":
        return False
    meta = session.get("metadata") or {}
    pack = meta.get("pack")
    if pack not in config.CREDIT_PACKS:
        return False
    ws_id = int(meta["workspace_id"])
    cents, credits = config.CREDIT_PACKS[pack]  # trust our price table, not the metadata
    if not db.get_workspace(ws_id):
        return False
    with db.tx() as c:
        if c.execute("SELECT 1 FROM payments WHERE stripe_session_id = ?", (session["id"],)).fetchone():
            return False
        c.execute(
            "INSERT INTO payments (stripe_session_id, workspace_id, credits, amount_usd, created_at) VALUES (?,?,?,?,?)",
            (session["id"], ws_id, credits, cents / 100, db.now()),
        )
        c.execute("UPDATE workspaces SET credits = credits + ? WHERE id = ?", (credits, ws_id))
    db.log_money(ws_id, "credit_purchase", cents / 100, f"Stripe: {pack} pack", credits=credits)
    owner = db.owner_workspace()
    if owner["id"] != ws_id:
        db.log_money(owner["id"], "revenue", cents / 100, f"Credit sale ({pack}) to workspace {ws_id}")
    return True
