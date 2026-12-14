// JA-14.1: every action in one list with a filter, for the keyboard. Ctrl or ⌘ with K opens it.
import { h } from './dom';
import { modeOfShown, sessionsOf, UNTITLED } from './agent';
import type { Actions, UiState } from './types';

export type Command = { label: string; hint: string; run: () => void };

/** What can be done from here, in the order it is offered. */
export function commands(ui: UiState, a: Actions): Command[] {
  const s = ui.state;
  if (!s) return [];
  const mode = modeOfShown(ui);
  const pending = s.pending;
  return [
    { label: 'New conversation', hint: 'Conversation', run: () => a.newConversation() },
    ...sessionsOf(s)
      .filter((x) => x.id !== ui.selected)
      .map((x) => ({ label: x.title || UNTITLED, hint: pending.some((p) => p.session === x.id) ? 'waits for you' : x.running ? 'working' : 'Conversation', run: () => a.select(x.id) })),
    { label: mode === 'plan' ? 'Switch to Act' : 'Switch to Plan', hint: 'Mode', run: () => a.setMode(mode === 'plan' ? 'act' : 'plan') },
    { label: 'The conversation', hint: 'Go to', run: () => a.go('agent') },
    { label: 'Access', hint: 'Go to', run: () => a.go('access') },
    { label: 'Activity', hint: 'Go to', run: () => a.go('activity') },
    { label: 'Settings', hint: 'Go to', run: () => a.go('settings') },
    { label: 'Keep this prompt', hint: 'Prompt', run: () => a.sheet({ kind: 'keep' }) },
    ...s.prompts.map((p) => ({ label: p.name, hint: 'Kept prompt', run: () => { a.go('agent'); a.usePrompt(p); } })),
    ...(ui.selected ? [{ label: 'Stop the turn', hint: 'Conversation', run: () => a.stop() }] : []),
    { label: 'Disconnect', hint: 'Claude Code', run: () => a.disconnect() },
  ];
}

export const matching = (all: Command[], query: string): Command[] => {
  const q = query.trim().toLowerCase();
  return q ? all.filter((c) => `${c.label} ${c.hint}`.toLowerCase().includes(q)) : all;
};

export function paletteView(ui: UiState, a: Actions): HTMLElement {
  const found = matching(commands(ui, a), ui.palette ?? '');
  const run = (c: Command | undefined) => {
    if (!c) return;
    a.palette(null);
    c.run();
  };
  const move = (e: KeyboardEvent, list: HTMLElement) => {
    const items = Array.from(list.querySelectorAll<HTMLElement>('[role="option"]'));
    const at = items.indexOf(list.ownerDocument.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') items[Math.min(items.length - 1, at + 1)]?.focus();
    else if (e.key === 'ArrowUp') (at <= 0 ? list.querySelector<HTMLElement>('input') : items[at - 1])?.focus();
    else return;
    e.preventDefault();
  };
  return h(
    'div',
    { class: 'scrim top', onclick: (e: Event) => (e.target === e.currentTarget ? a.palette(null) : undefined) },
    h(
      'div',
      { class: 'palette', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Every action', onkeydown: (e: Event) => move(e as KeyboardEvent, e.currentTarget as HTMLElement) },
      h('input', { class: 'field', type: 'text', placeholder: 'What do you want to do?', 'aria-label': 'Find an action', 'data-fid': 'palette-input', value: ui.palette ?? '', oninput: (e: Event) => a.palette((e.target as HTMLInputElement).value), onkeydown: (e: Event) => ((e as KeyboardEvent).key === 'Enter' ? run(found[0]) : undefined) }),
      h('div', { class: 'pop-items', role: 'listbox', 'aria-label': 'Actions' }, ...found.map((c, i) => h('button', { type: 'button', role: 'option', class: 'menuitem', 'data-fid': `palette-${i}`, onclick: () => run(c) }, h('span', { class: 'menuitem-label' }, c.label), h('span', { class: 'menuitem-hint' }, c.hint))), found.length ? null : h('p', { class: 'note' }, 'Nothing by that name.')),
    ),
  );
}
