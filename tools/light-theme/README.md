# Light mode

The POS has a **LIGHT MODE / DARK MODE** button in the sidebar, above LOG OUT.
Each device remembers its own choice in `localStorage` (key `dw-theme`), and dark stays the default.

## How it works
- **`<style id="dw-light-theme">` in `index.html`.** This is generated from the app's own CSS. Every rule is scoped to `html[data-theme="light"]`, so dark mode is untouched.
- **`<script id="dw-theme-runtime">` in `<head>`.** It applies the saved theme before the page paints. It also recolors inline styles and styles set from JavaScript (cards, badges, charts), and restores them exactly when you switch back.
- **The `DW-THEME-MAP` block inside that script.** It holds the color rules and is used by both the generator and the runtime.

## After changing CSS in index.html
Regenerate the light stylesheet so new styles get light colors too:
```
cd tools/light-theme
npm install      # first time only
npm run build
```
Hand-tuned fixes go in `overrides.css`. Every selector there must start with `html[data-theme="light"]`.
Don't edit the generated block in `index.html` by hand, because the next build overwrites it.

This folder is only used for development. Nothing here is loaded by the POS.
