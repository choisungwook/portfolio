# akbun-taskq wiki

Read this before changing the product. architecture.md (115 KB) and features.md (52 KB) are too long to read whole: list the sections with `grep -n '^##' <file>`, then read only the ones your change touches.

- [architecture.md](./architecture.md): process layout, schema, runner, worker gating, providers, masking, API
- [development.md](./development.md): run, test, verify, caveats
- [features.md](./features.md): UI areas and their `data-area` names

How to use the product is in [../workspace/manual.md](../workspace/manual.md). Decisions and their reasons are in [../knowledge/decisions/](../knowledge/decisions/index.md).
