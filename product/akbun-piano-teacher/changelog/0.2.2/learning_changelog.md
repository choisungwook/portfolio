# 0.2.2 learning changelog

## Why a song went back to measure 1

Every icon toggle stored its state in localStorage and restored it at startup. Repeat was one of them, but its range is not stored: opening a song sets it to measures 1–8. A Repeat left on from an earlier session therefore looped the first eight measures of every song. The play order built from the score was correct. Repeat is now left out of the restored toggles, so it is off on every launch.

The two paths that met in the loop:

```mermaid
flowchart LR
  A[startup restores toggles] --> B{Repeat on?}
  C[open song] --> D[range 1–8]
  B -- yes --> E[loop 1–8]
  D --> E
```

## Keys as the starting view

The camera now starts in the `keys` mode instead of `body`. In that mode the arms group is hidden together with the body and stage, so only the hands remain over the keys.
