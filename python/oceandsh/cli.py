"""JSON stdin/request CLI entry point for OceanDSH."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys
from typing import Any

from .core.provenance import json_safe
from .engine import dispatch_action


def _read_request(args: argparse.Namespace) -> dict[str, Any]:
    if args.request:
        return json.loads(Path(args.request).read_text(encoding="utf-8"))
    if args.action:
        params = json.loads(args.params) if args.params else {}
        return {"action": args.action, **params}
    raw = sys.stdin.read().strip()
    if not raw:
        raise ValueError("No JSON request provided via --request, --action, or stdin.")
    return json.loads(raw)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="oceandsh", description="OceanDSH scientific engine CLI")
    parser.add_argument("--request", help="Path to a JSON request file.")
    parser.add_argument("--action", help="Action name when invoking directly.")
    parser.add_argument("--params", help="JSON object string of parameters.")
    parser.add_argument("--cwd", help="Working directory for relative paths and artifacts.")
    args = parser.parse_args(argv)

    try:
        req = _read_request(args)
        action = str(req.pop("action", "") or "").strip()
        cwd = req.pop("cwd", None) or args.cwd or None
        result = dispatch_action(action, req, cwd=cwd)
        sys.stdout.write(json.dumps(json_safe(result), ensure_ascii=True, default=str, allow_nan=False) + "\n")
        return 0
    except Exception as exc:  # noqa: BLE001
        err_payload = {
            "status": "error",
            "error": {
                "type": type(exc).__name__,
                "message": str(exc),
            },
        }
        sys.stdout.write(json.dumps(err_payload, ensure_ascii=True) + "\n")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
