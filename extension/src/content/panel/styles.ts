// The panel's styles, inside its shadow root. The colours are Balto's own (the same tokens as
// the popup), so the panel reads on a light and on a dark GitLab and never looks like GitLab.
// It sits under GitLab's dialogs and menus and covers none of GitLab's controls: docked in a
// bottom corner, 320 px wide.
export const PANEL_CSS = `
:host { all: initial; position: fixed; bottom: 16px; right: 16px; z-index: 90; }
:host([data-side="left"]) { right: auto; left: 16px; }
.panel { --fg: #1d1f23; --muted: #5c6370; --line: #d8dbe0; --accent: #2f5bd3; --warn: #b45309; --bg: #ffffff; --soft: #f3f5f8;
  box-sizing: border-box; width: 320px; max-width: calc(100vw - 32px); max-height: calc(100vh - 32px); overflow: auto;
  font: 14px/1.45 system-ui, sans-serif; color: var(--fg); background: var(--bg);
  border: 1px solid var(--line); border-radius: 10px; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18); }
@media (prefers-color-scheme: dark) {
  .panel { --fg: #e7e9ec; --muted: #a3a9b4; --line: #3a3f47; --accent: #8fb0ff; --warn: #f0a24a; --bg: #1b1d21; --soft: #25282e; }
}
.panel:has(> .pill) { width: auto; border-radius: 999px; }
* { box-sizing: border-box; }
header { display: flex; align-items: center; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.title { flex: 1; font-weight: 600; }
.mark { color: var(--accent); }
.body { padding: 12px; display: grid; gap: 8px; }
p { margin: 0; }
.holder { font-weight: 600; }
.label { font-weight: 600; }
.muted { color: var(--muted); }
.seen { font-size: 12px; }
.warn { color: var(--warn); }
.box { display: grid; gap: 8px; padding: 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--soft); }
.row { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 6px; }
.list { display: grid; gap: 2px; padding-left: 22px; }
.option { display: flex; align-items: center; gap: 6px; }
.field { display: grid; gap: 4px; }
fieldset { margin: 0; padding: 0; border: 0; display: grid; gap: 2px; }
legend { padding: 0; color: var(--muted); }
button, select, a.primary { font: inherit; color: inherit; min-height: 32px; padding: 4px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; }
select { width: 100%; }
button.primary, a.primary { display: block; width: 100%; text-align: center; text-decoration: none; background: var(--accent); border-color: var(--accent); color: var(--bg); }
button.wide { width: 100%; }
button.link { min-height: 0; padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }
.icon { min-height: 28px; min-width: 28px; padding: 0 6px; border: 0; background: none; color: var(--muted); text-decoration: none; text-align: center; line-height: 28px; border-radius: 6px; }
button:disabled { opacity: 0.55; cursor: default; }
button.pill { display: block; min-height: 36px; padding: 6px 14px; border: 0; border-radius: 999px; background: none; white-space: nowrap; }
button:focus-visible, select:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) { button, a { transition: background-color 120ms; } }
`;
