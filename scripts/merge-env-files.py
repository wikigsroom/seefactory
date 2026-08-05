#!/usr/bin/env python3
from __future__ import annotations

import argparse
from pathlib import Path


def read_env(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    for raw_line in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if key and (key[0].isalpha() or key[0] == "_") and all(char.isalnum() or char == "_" for char in key):
            values[key] = value
    return values


def main() -> None:
    parser = argparse.ArgumentParser(description="Merge dotenv files with later files taking precedence.")
    parser.add_argument("--output", required=True)
    parser.add_argument("sources", nargs="+")
    args = parser.parse_args()

    merged: dict[str, str] = {}
    for source in args.sources:
        path = Path(source)
        if path.is_file():
            merged.update(read_env(path))
    if not merged:
        raise SystemExit("No environment values were loaded")

    output = Path(args.output)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text("".join(f"{key}={value}\n" for key, value in merged.items()), encoding="utf-8")
    output.chmod(0o600)
    print(f"Merged {len(merged)} environment variables into {output}")


if __name__ == "__main__":
    main()
