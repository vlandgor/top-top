---
name: screens
description: See Top Top screens as pictures, make UI mockups from the real game, and check that no text is cut off. Use for any change to a menu or HUD, or when asked for mockups or previews.
---

# Screens

- `python3 tools/shot.py list` names every screen; `python3 tools/shot.py menu-play pause` puts
  them on one sheet, `/tmp/shots.png`: cheaper to look at than separate pictures.
  Options: `lang=uk`, `size=640x360`, `out=`, `css=`, and `"js:<code>"` for any other state.
- **Mockups** come before implementing a new layout: write the change as a CSS file and pass it with
  `css=`, or change the page in a `js:` state. Then wait for approval.
- **Audit** after a layout or text change: start `npx vite --port 5173 --strictPort`, then
  `python3 tools/audit-screens.py x en,uk` and `... x fr,es,de` side by side (about 5 minutes; no
  output means nothing is cut, but only if it exits 0). Don't edit files while it runs: hot reload
  causes false errors. Stop the server after.
- A new screen gets a line in `STATES` in `tools/audit-screens.py`; both tools use it.
