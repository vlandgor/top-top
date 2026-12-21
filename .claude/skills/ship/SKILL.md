---
name: ship
description: Check, commit, push and deploy Top Top to the Top Top Dev app. Use when Vlad wants a change on the phone, or when a build or deploy failed.
---

# Ship

1. Update the design file in `docs/design/` that the change touches.
2. `npm run ship "What changed, for the player"` with a 10-minute timeout. It runs the checks,
   commits everything, pushes the branch and waits for the deploy. It refuses on `main`.
3. If `docs/design/` changed: `npm run docs`, then save `dist/game-design.md` to the Project as
   `claude/game-design.md` with `project_write` and `local_path`.

Say it is live only after the script prints `Live in Top Top Dev`. The app picks it up when it is
closed and opened again.

- **Deploy failure**: the failing lines are printed. A failed test blocks the deploy.
- **Merge to main**, only when Vlad asks: `git fetch --depth=50 origin main`, merge the branch, push.
  That also builds the Android apps; a new APK is only needed when `android/` or a plugin changed.
