"""akbun-launcher provider: lists Git repositories under one folder.

Prints a JSON array of items, one per directory that contains `.git`, so
each repository opens in VS Code from the launcher.
"""

import json
import sys
from pathlib import Path


def repositories(root: Path) -> list[Path]:
  """Return the direct children of root that are Git repositories."""
  return sorted(p for p in root.iterdir() if (p / ".git").exists())


def item(repo: Path) -> dict[str, str]:
  """Return the launcher item that opens repo in VS Code."""
  return {"name": repo.name, "sub": str(repo), "open": "vscode://file/" + repo.as_posix().lstrip("/")}


def main() -> None:
  """Print the items for the folder given as the first argument, or ~/git."""
  root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "git"
  print(json.dumps([item(r) for r in repositories(root)]))


if __name__ == "__main__":
  main()
