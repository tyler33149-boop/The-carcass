"""Platform-wide settings. Override any of these with environment variables."""

import os
from pathlib import Path

DATA_DIR = Path(os.environ.get("CARCASS_DATA_DIR", Path.cwd() / "data"))
DB_PATH = DATA_DIR / "carcass.db"

# Default model for every agent unless a listing says otherwise.
DEFAULT_MODEL = os.environ.get("CARCASS_MODEL", "claude-opus-5-5")

# USD per 1M tokens (input, output). Used for the cost ledger and budgets.
MODEL_PRICES = {
    "claude-opus-5-5": (4.00, 20.00),
    "claude-sonnet-5-5": (2.00, 10.00),
    "claude-haiku-5-5": (0.10, 0.50),
}

# Safety rails. The platform refuses to start runs past these.
DAILY_SPEND_CAP_USD = float(os.environ.get("CARCASS_DAILY_CAP_USD", "10"))
MAX_TOOL_TURNS_PER_RUN = int(os.environ.get("CARCASS_MAX_TURNS", "12"))
MAX_DELEGATION_DEPTH = int(os.environ.get("CARCASS_MAX_DEPTH", "3"))
MAX_WEB_USES_PER_RUN = int(os.environ.get("CARCASS_MAX_WEB_USES", "8"))
# A single run stops once it has cost this much (apex agents get 3x).
PER_RUN_CAP_USD = float(os.environ.get("CARCASS_RUN_CAP_USD", "1.00"))
WEB_SEARCH_USD = 0.01  # per search request

# Credits every new workspace starts with in the marketplace (internal currency).
STARTING_CREDITS = int(os.environ.get("CARCASS_STARTING_CREDITS", "100"))

# Set to "1" to keep the worker from calling the model (UI/dev mode).
DRY_RUN = os.environ.get("CARCASS_DRY_RUN", "0") == "1"


def price_for(model: str) -> tuple[float, float]:
    return MODEL_PRICES.get(model, MODEL_PRICES["claude-opus-5-5"])
