---
name: strings
description: Add, change, look up or remove any text in Top Top, in its five languages. Use instead of opening src/i18n files.
---

# Strings

    npm run -s strings get back menu.          # keys, or a prefix ending in "."
    npm run -s strings set after=back <<'EOF'
    {"menu.rest": {"en": "Rest", "uk": "Відпочинок", "fr": "Repos", "es": "Descanso", "de": "Pause"}}
    EOF
    npm run -s strings rm menu.rest

- Every key needs all five languages (the type check enforces it). Plurals are `x.one` / `x.other`,
  and Ukrainian also needs `x.few` / `x.many`: give those with `null` for the others. Read with `tn()`.
- Level names and tips are in each file's `names` and `hints`: edit those by hand.
- German and French run long: run the audit in the `screens` skill after adding a label.
