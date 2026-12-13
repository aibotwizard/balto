// A menu by the rules for one: arrow keys, Home and End move, Esc closes and gives the focus back to
// the button that opened it. It is drawn from the view's state, so a redraw keeps it open.
import { h } from './dom';

export type MenuItem = 'sep' | { label: string; run: () => void; danger?: boolean };

export function menuView(id: string, items: MenuItem[], close: () => void): HTMLElement {
  let n = 0;
  const entries = items.map((item) => {
    if (item === 'sep') return h('div', { class: 'menusep', role: 'separator' });
    const fid = `${id}:m${n}`;
    n += 1;
    return h(
      'button',
      {
        type: 'button',
        class: `menuitem${item.danger ? ' danger' : ''}`,
        role: 'menuitem',
        tabindex: '-1',
        'data-fid': fid,
        onclick: () => {
          close();
          item.run();
        },
      },
      item.label,
    );
  });
  return h(
    'div',
    {
      class: 'menu',
      role: 'menu',
      'data-menu': id,
      onkeydown: (event: Event) => {
        const e = event as KeyboardEvent;
        const menu = e.currentTarget as HTMLElement;
        const all = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
        const at = all.indexOf(menu.ownerDocument.activeElement as HTMLElement);
        const go = (index: number) => all[(index + all.length) % all.length]?.focus();
        if (e.key === 'ArrowDown') go(at + 1);
        else if (e.key === 'ArrowUp') go(at - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(all.length - 1);
        else if (e.key === 'Escape') {
          close();
          Array.from(menu.ownerDocument.querySelectorAll<HTMLElement>('[data-menu-button]')).find((b) => b.dataset.menuButton === id)?.focus();
        } else return;
        e.preventDefault();
        e.stopPropagation();
      },
    },
    ...entries,
  );
}

export function focusMenu(root: ParentNode, id: string): void {
  Array.from(root.querySelectorAll<HTMLElement>('[data-menu]')).find((m) => m.dataset.menu === id)?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
}
