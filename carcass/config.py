"""Platform-wide settings. Override any of these with environment variables."""

import os
from pathlib import Path


def _env(name: str, default: str) -> str:
    return os.environ.get(name, default)


DATA_DIR = Path(_env("CARCASS_DATA_DIR", str(Path.cwd() / "data")))
DB_PATH = DATA_DIR / "carcass.db"

# Off-site database backup to any S3-compatible bucket (Cloudflare R2, AWS S3...).
# Needed on hosts whose disk is wiped on restart, such as Cloudflare Containers.
# For R2 the endpoint is https://<ACCOUNT_ID>.r2.cloudflarestorage.com.
BACKUP_BUCKET = _env("CARCASS_BACKUP_BUCKET", "")
BACKUP_ENDPOINT = _env("CARCASS_BACKUP_ENDPOINT", "") or (
    f"https://{_env('R2_ACCOUNT_ID', '')}.r2.cloudflarestorage.com" if _env("R2_ACCOUNT_ID", "") else ""
)
BACKUP_ACCESS_KEY = _env("CARCASS_BACKUP_ACCESS_KEY", "") or _env("R2_ACCESS_KEY_ID", "")
BACKUP_SECRET_KEY = _env("CARCASS_BACKUP_SECRET_KEY", "") or _env("R2_SECRET_ACCESS_KEY", "")
BACKUP_KEY = _env("CARCASS_BACKUP_KEY", "carcass.db")
# Or no keys at all: on Cloudflare the Worker in front stores the backup in R2 through its own
# bucket binding. The app sends it to this address with this token (the Worker sets both).
BACKUP_URL = _env("CARCASS_BACKUP_URL", "")
BACKUP_TOKEN = _env("CARCASS_BACKUP_TOKEN", "")
BACKUP_EVERY_SECONDS = int(_env("CARCASS_BACKUP_EVERY", "300"))

# The owner's password for workspace 1. Required on any instance others can reach.
OWNER_TOKEN = _env("CARCASS_OWNER_TOKEN", "")
# Local-only escape hatch: with no OWNER_TOKEN, a request that carries no token acts as the
# owner. Only set this on a machine nobody else can reach; the app refuses to start otherwise.
ALLOW_ANONYMOUS_OWNER = _env("CARCASS_ALLOW_ANONYMOUS_OWNER", "0") == "1"
# With no OWNER_TOKEN, a brand-new instance can instead let its first visitor pick the owner's
# password (and paste the AI key) at /setup. The Cloudflare Worker turns this on when no owner
# token secret is set. Setting CARCASS_OWNER_TOKEN later always wins, so it doubles as a reset.
SETUP_MODE = _env("CARCASS_SETUP", "0") == "1"
# Let anyone create their own workspace from the login screen.
OPEN_SIGNUP = _env("CARCASS_OPEN_SIGNUP", "0") == "1"

# Default model for every agent unless a listing says otherwise.
DEFAULT_MODEL = _env("CARCASS_MODEL", "claude-opus-5-5")

# USD per 1M tokens (input, output). Used for the cost ledger, budgets and credit charges.
MODEL_PRICES = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

# ---- safety rails ----------------------------------------------------------
DAILY_SPEND_CAP_USD = float(_env("CARCASS_DAILY_CAP_USD", "10"))  # per workspace
PLATFORM_DAILY_CAP_USD = float(_env("CARCASS_PLATFORM_CAP_USD", "50"))  # all workspaces together
MAX_TOOL_TURNS_PER_RUN = int(_env("CARCASS_MAX_TURNS", "12"))
MAX_DELEGATION_DEPTH = int(_env("CARCASS_MAX_DEPTH", "3"))
MAX_WEB_USES_PER_RUN = int(_env("CARCASS_MAX_WEB_USES", "8"))
PER_RUN_CAP_USD = float(_env("CARCASS_MAX_RUN_COST_USD", "") or _env("CARCASS_RUN_CAP_USD", "1.00"))  # apex agents get 3x
WEB_SEARCH_USD = 0.01  # per search request
MIN_SCHEDULE_HOURS = 1

# ---- credits (the marketplace currency) ------------------------------------
CREDIT_USD = 0.01  # 1 credit = 1 cent
# Model usage is charged to non-owner workspaces at cost x MARKUP. The difference is your margin.
MARKUP = float(_env("CARCASS_MARKUP", "1.5"))
STARTING_CREDITS = int(_env("CARCASS_STARTING_CREDITS", "5000"))  # owner workspace
SIGNUP_CREDITS = int(_env("CARCASS_SIGNUP_CREDITS", "50"))  # free trial for new users
# Sign-up gates: free credits are real money out of your API budget, so cap how fast they leak.
SIGNUP_CODE = _env("CARCASS_SIGNUP_CODE", "")  # if set, sign-up requires this invite code
SIGNUPS_PER_IP_HOUR = int(_env("CARCASS_SIGNUPS_PER_IP_HOUR", "3"))
SIGNUPS_PER_DAY = int(_env("CARCASS_SIGNUPS_PER_DAY", "20"))  # across the whole platform
# Most queued/running tasks one workspace may hold, so one customer cannot flood the workers.
QUEUE_LIMIT = int(_env("CARCASS_QUEUE_LIMIT", "25"))

# ---- payments (Stripe) -----------------------------------------------------
STRIPE_SECRET_KEY = _env("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = _env("STRIPE_WEBHOOK_SECRET", "")
# Render sets RENDER_EXTERNAL_URL itself, so there's nothing to fill in there.
PUBLIC_URL = (_env("CARCASS_PUBLIC_URL", "") or _env("RENDER_EXTERNAL_URL", "") or "http://localhost:8787").rstrip("/")
# id -> (price in cents, credits). Bigger packs carry a bonus.
CREDIT_PACKS = {
    "starter": (500, 500),
    "builder": (2000, 2200),
    "operator": (5000, 6000),
}

# On first start, give the owner a ready crew (free): Scout, Scribe, Clerk, Market Analyst,
# Product Smith and Business Architect ("Atlas"). Set to "0" to start empty.
BOOTSTRAP_CREW = _env("CARCASS_BOOTSTRAP", "1") == "1"
# Departments: id -> (name, colour). Each has a lead; workers report to the lead; leads report to Atlas.
DEPARTMENTS = {
    "command": ("Command", "#ff7a1a"),
    "research": ("Research", "#4aa8ff"),
    "product": ("Product", "#3ecf8e"),
    "marketing": ("Marketing", "#c084fc"),
    "sales": ("Sales", "#f5c542"),
}
# The starter org chart: (listing, name, department, reports to). Leads come before their workers.
CREW = [
    ("business-architect", "Atlas", "command", None),
    ("clerk", "Clerk", "command", "Atlas"),
    ("market-analyst", "Market Analyst", "research", "Atlas"),
    ("scout", "Scout", "research", "Market Analyst"),
    ("researcher", "Vega", "research", "Market Analyst"),
    ("product-smith", "Product Smith", "product", "Atlas"),
    ("writer", "Forge", "product", "Product Smith"),
    ("checker", "Gauge", "product", "Product Smith"),
    ("scribe", "Scribe", "marketing", "Atlas"),
    ("writer", "Spark", "marketing", "Scribe"),
    ("checker", "Echo", "marketing", "Scribe"),
]

# The business every agent works for. Each workspace edits its own copy in Setup.
PROFILE_FIELDS = {
    "business_name": ("Business name", "AI Agent Starter Kit"),
    "product": ("What we sell", "A downloadable kit: setup guide, 10 ready-made agent skill files, "
                "5 workflow recipes, an AI cost cheat sheet and a prompt pack."),
    "audience": ("Who buys it", "People who watch AI-agent videos and want their own working setup "
                 "without learning to code."),
    "price": ("Price", "$19 (launch price $9)"),
    "offer": ("The promise", "Your own AI agent crew running in an afternoon."),
    "payment_link": ("Where people buy (link)", ""),
    "channels": ("Where we find buyers", "TikTok, Instagram Reels, YouTube Shorts, Reddit, a free sample on GitHub"),
    "voice": ("How we sound", "Plain, confident, specific. No hype, no income claims."),
    "goal": ("This week's goal", "First sale within 7 days, then 10 sales a week."),
    "notes": ("Anything else the crew should know", ""),
    "niche": ("Your niche, in a word or two (the crew's lessons are grouped by it)", "general"),
}

# Set to "1" to keep the worker from calling the model (UI/dev mode).
DRY_RUN = _env("CARCASS_DRY_RUN", "0") == "1"

# ---- where the agents' thinking comes from ---------------------------------
# "anthropic" (Claude; needs ANTHROPIC_API_KEY), or "openai" for ANY OpenAI-compatible API:
# OpenAI, Google Gemini, OpenRouter, Groq, Mistral, DeepSeek, xAI, Cloudflare Workers AI, or a
# model server on your own machine (Ollama, LM Studio, llama.cpp, vLLM). "local" means the same.
# Point it with CARCASS_AI_BASE_URL, CARCASS_AI_MODEL and CARCASS_AI_API_KEY.
# OFFLINE=1 defaults to local, refuses any model endpoint that is not this machine, drops the web
# tools and switches payments off.
OFFLINE = _env("CARCASS_OFFLINE", "0") == "1"
PROVIDER_NAME = _env("CARCASS_PROVIDER", "local" if OFFLINE else "anthropic").strip().lower()
PROVIDER = "local" if PROVIDER_NAME in ("openai", "openai-compatible", "compatible", "local") else PROVIDER_NAME
LOCAL_BASE_URL = _env("CARCASS_AI_BASE_URL", "") or _env("CARCASS_LOCAL_BASE_URL", "http://127.0.0.1:11434/v1")
LOCAL_MODEL = _env("CARCASS_AI_MODEL", "") or _env("CARCASS_LOCAL_MODEL", "llama3.1:8b")
LOCAL_API_KEY = _env("CARCASS_AI_API_KEY", "") or _env("CARCASS_LOCAL_API_KEY", "local")  # local servers ignore it
# What a paid OpenAI-compatible API charges, in USD per million tokens: "input,output", e.g.
# "0.15,0.60". When set, its spend counts toward the daily caps and customers' credits like
# Claude's does. Unset, its calls are treated as free (right for a model on your own machine).
_ai_price = [p for p in _env("CARCASS_AI_PRICE", "").replace(" ", "").split(",") if p]
AI_PRICE = (float(_ai_price[0]), float(_ai_price[1])) if len(_ai_price) == 2 else None
LOCAL_TIMEOUT = float(_env("CARCASS_LOCAL_TIMEOUT", "300"))  # local models are slow; be patient


def price_for(model: str) -> tuple[float, float]:
    return MODEL_PRICES.get(model, MODEL_PRICES["claude-opus-5-5"])


def usage_credits(cost_usd: float) -> int:
    """Credits to charge a (non-owner) workspace for a model cost, rounded up to whole credits."""
    import math

    return math.ceil(cost_usd * MARKUP / CREDIT_USD) if cost_usd > 0 else 0


# ---- the phone console (/console) -------------------------------------------
# The model that answers in the console. It mostly looks things up and hands work out, so it
# doesn't need the biggest one; a subscription plan's ceiling still applies.
CONSOLE_MODEL = _env("CARCASS_CONSOLE_MODEL", "claude-sonnet-5-5")
# Shows your Vembit bots on the console's Trading tab. The console only ever sends GET requests;
# give it a key without the trade scope.
VEMBIT_KEY = _env("CARCASS_VEMBIT_KEY", "")

# ---- learning, skill evolution, seats and industrial modules ----------------
# Model spend for the whole platform, checked inside every run (the platform cap above is only
# checked before a run starts). Defaults to the platform cap, so nothing changes unless you set it.
DAILY_API_CAP_USD = float(_env("CARCASS_DAILY_API_CAP_USD", str(PLATFORM_DAILY_CAP_USD)))
# Ad spend per workspace per day; it is also refused while the business is not in profit.
DAILY_AD_CAP_USD = float(_env("CARCASS_DAILY_AD_CAP_USD", "100"))
# Every workspace learns from its own runs. Skill upgrades, which every workspace gets, learn from
# the owner's runs only unless this is on, so one customer's work never shapes another's prompts.
LEARN_FROM_ALL = _env("CARCASS_LEARN_FROM_ALL", "0") == "1"
# Weekly skill upgrades wait for the owner's approval unless this is on.
AUTO_EVOLVE = _env("CARCASS_AUTO_EVOLVE", "0") == "1"
EVOLVE_EVERY_DAYS = float(_env("CARCASS_EVOLVE_EVERY_DAYS", "7"))
EVOLVED_SKILLS_DIR = DATA_DIR / "skills_evolved"
SKILLS_HISTORY_DIR = DATA_DIR / "skills_history"
# The engineering sandbox runs Python the AI writes. Off unless you turn it on, and then only for
# the owner's workspace. It limits time, memory and file size, but it is not a security boundary:
# enable it only on a server you control.
ENGINEERING_ENABLED = _env("CARCASS_ENGINEERING", "0") == "1"
ENGINEERING_TIMEOUT = int(_env("CARCASS_ENGINEERING_TIMEOUT", "30"))
ARTIFACTS_DIR = DATA_DIR / "artifacts"


# ---- manual sales by Interac e-Transfer, with a download gate ----------------
ETRANSFER_EMAIL = _env("CARCASS_ETRANSFER_EMAIL", "")  # where buyers send e-Transfers; sales are off until set
SHOP_NAME = _env("CARCASS_SHOP_NAME", "Carcass")
DOWNLOAD_LIMIT = int(_env("CARCASS_DOWNLOAD_LIMIT", "5"))   # downloads per paid order
DOWNLOAD_DAYS = int(_env("CARCASS_DOWNLOAD_DAYS", "14"))    # days a paid order's link works
MAX_PRODUCT_MB = int(_env("CARCASS_MAX_PRODUCT_MB", "500"))
ORDERS_PER_IP_HOUR = int(_env("CARCASS_ORDERS_PER_IP_HOUR", "5"))
ORDERS_PER_DAY = int(_env("CARCASS_ORDERS_PER_DAY", "200"))


# ---- subscriptions sold on CheckoutPage, with a shut-off ---------------------------
# A paying subscriber gets a Carcass workspace. Its access follows the subscription: when a
# payment fails or the subscription ends, the workspace is cut off until it is paid again.
# CheckoutPage is only asked, never trusted: webhooks just trigger a fresh read from its API.
CHECKOUTPAGE_API_KEY = _env("CARCASS_CHECKOUTPAGE_KEY", "")
CHECKOUTPAGE_API = _env("CARCASS_CHECKOUTPAGE_API", "https://api.checkoutpage.com/v1").rstrip("/")
CHECKOUTPAGE_WEBHOOK_SECRET = _env("CARCASS_CHECKOUTPAGE_WEBHOOK_SECRET", "")  # optional extra check
CHECKOUTPAGE_SYNC_MINUTES = float(_env("CARCASS_CHECKOUTPAGE_SYNC_MINUTES", "15"))
# Hours a subscriber keeps access after a failed payment. 0 cuts the cord straight away.
SUB_GRACE_HOURS = float(_env("CARCASS_SUB_GRACE_HOURS", "0"))
SUB_OK_STATUSES = ("active", "trialing")
# A trial gets this share of the plan's monthly credits, once.
SUB_TRIAL_SHARE = float(_env("CARCASS_SUB_TRIAL_SHARE", "0.25"))


def _pairs(text: str) -> dict[str, str]:
    return dict(p.split("=", 1) for p in text.replace(" ", "").split(",") if "=" in p)


# Each plan's highest model (the station's quick / default / complex brains) and monthly credits.
# Plans are matched to CheckoutPage prices by label ("Base", "Mid-tier", "Lux") or amount, or set
# exact price ids with CARCASS_SUB_PRICE_TIERS="price_id=base,price_id=mid,price_id=lux".
_sub_credits = _pairs(_env("CARCASS_SUB_CREDITS", "base=1400,mid=2400,lux=5000"))
SUB_TIERS = {
    "base": {"name": "Base", "labels": ("base", "basic"), "amount": 2788, "ceiling": "quick",
             "credits": int(_sub_credits.get("base", 1400))},
    "mid": {"name": "Mid-tier", "labels": ("mid", "mid-tier", "midtier", "pro"), "amount": 4833, "ceiling": "default",
            "credits": int(_sub_credits.get("mid", 2400))},
    "lux": {"name": "Lux", "labels": ("lux", "luxury", "premium"), "amount": 9967, "ceiling": "complex",
            "credits": int(_sub_credits.get("lux", 5000))},
}
SUB_PRICE_TIERS = _pairs(_env("CARCASS_SUB_PRICE_TIERS", ""))

# Crash Test, the practice app for customers at /practice (practice.py). It stays closed, and its plan stays off the list,
# until there are licensed prices: a CoinGecko key on the Analyst plan or higher (the smaller one has two years of history).
# The plan is matched by name or by its exact price id only, never by amount: $19 a month is too common a price.
COINGECKO_KEY = _env("CARCASS_COINGECKO_KEY", "")
COINGECKO_API = _env("CARCASS_COINGECKO_API", "https://pro-api.coingecko.com/api/v3").rstrip("/")
PRACTICE = "practice"
if COINGECKO_KEY:
    SUB_TIERS[PRACTICE] = {"name": "Crash Test", "labels": ("crash test", "practice", "practice app"), "amount": None,
                           "ceiling": "quick", "credits": 0}
BRAIN_MODELS = {"quick": "claude-haiku-5-5", "default": "claude-sonnet-5-5", "complex": "claude-opus-5-5"}
BRAIN_RANK = {"quick": 0, "default": 1, "complex": 2}


def model_rank(model: str) -> int:
    m = (model or "").lower()
    return 0 if "haiku" in m else 1 if "sonnet" in m else 2


def plan_model(plan: str, model: str) -> str:
    """The model a workspace on this plan may use: the asked-for one, or its plan's ceiling."""
    tier = SUB_TIERS.get(plan or "")
    if not tier:
        return model
    ceiling = tier["ceiling"]
    return model if model_rank(model) <= BRAIN_RANK[ceiling] else BRAIN_MODELS[ceiling]


def plan_brain(plan: str, brain: str) -> str:
    """The station brain (quick / default / complex) a workspace on this plan may use."""
    tier = SUB_TIERS.get(plan or "")
    if not tier or BRAIN_RANK.get(brain, 1) <= BRAIN_RANK[tier["ceiling"]]:
        return brain
    return tier["ceiling"]


# ---- connecting other AIs (mcp_server.py) -----------------------------------------
# Web pages on other sites may not call /mcp from a browser unless their origin is listed here
# (comma-separated, e.g. "https://my-dashboard.example"). AI apps that connect from their own
# servers (Claude, ChatGPT, Gemini CLI, Cursor) send no origin and aren't affected.
MCP_ALLOWED_ORIGINS = _env("CARCASS_MCP_ALLOWED_ORIGINS", "")
