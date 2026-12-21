---
name: speed
description: Measure and improve how fast Top Top draws and plans. Use when the game stutters, after adding an effect, or when asked about performance.
---

# Speed

Measure before and after, on the same machine. A phone is slower.

1. Start `npx vite --port 5173 --strictPort`, then `python3 tools/bench.py shots /tmp/before`.
2. Change one thing, then `python3 tools/bench.py shots /tmp/after` and
   `python3 tools/bench.py diff /tmp/before /tmp/after`: the pictures should not change.

What has been slow: `shadowBlur` every frame (stamp it: `render/sprites.ts`, `stampBoot`),
`backdrop-filter` over something that moves, animating anything but `transform` and `opacity`,
and drawing the board under a menu (`view.covered`). Bot planning (`bot.ts`) works on plain numbers
in reused arrays: keep objects and string keys out of its loops.
