"""Create a Finatic MCP personal access token for a user.

Usage (from backend/ with venv active):
  python -m scripts.create_mcp_pat --user-id 1
  python -m scripts.create_mcp_pat --email user@example.com --name chatgpt-local
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Allow running as `python scripts/create_mcp_pat.py` from backend/
BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from sqlalchemy import func, select

from auth import normalize_email
from db import SessionLocal
from mcp_server.auth import create_pat
from models import User


def main() -> int:
    parser = argparse.ArgumentParser(description="Create Finatic MCP PAT")
    parser.add_argument("--user-id", type=int, default=None)
    parser.add_argument("--email", type=str, default=None)
    parser.add_argument("--name", type=str, default="local-mcp")
    parser.add_argument(
        "--ttl-seconds",
        type=int,
        default=60 * 60 * 24 * 365,
        help="Token lifetime in seconds (default 1 year)",
    )
    args = parser.parse_args()

    if args.user_id is None and not args.email:
        parser.error("Provide --user-id or --email")

    db = SessionLocal()
    try:
        if args.user_id is not None:
            user = db.get(User, args.user_id)
        else:
            user = db.execute(
                select(User).where(func.lower(User.email) == normalize_email(args.email))
            ).scalar_one_or_none()
        if not user:
            print("User not found", file=sys.stderr)
            return 1
        row, raw = create_pat(db, user, name=args.name, ttl_seconds=args.ttl_seconds)
        print(f"Created MCP PAT id={row.id} user_id={user.id} name={row.name}")
        print(f"Prefix: {row.token_prefix}...")
        print("Token (store securely, shown once):")
        print(raw)
        return 0
    finally:
        db.close()


if __name__ == "__main__":
    raise SystemExit(main())
