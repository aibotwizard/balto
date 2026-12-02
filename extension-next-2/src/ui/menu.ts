// A menu by the rules for one (plan E4b.5): arrow keys, Home and End move, Esc closes and gives the
// focus back to the button that opened it. It is drawn from the view's state, so a redraw keeps it open.
import { gitlabLink, h } from './dom';
import { icon } from './icons';

export type MenuItem = 'sep' | { heading: string } | { label: string; href: string } | { label: string; run: () => void };

export type MenuActions = { open(url: string): void; close(): void };

/** The menu of the button that carries `data-menu-button="<id>"`. */
export function menuView(id: string, items: MenuItem[], a: MenuActions): HTMLElement {
  let n = 0;
  const entries = items.map((item) => {
    if (item === 'sep') return h('div', { class: 'menusep', role: 'separator' });
    if ('heading' in item) return h('div', { class: 'menuhead', role: 'presentation' }, item.heading);
    const fid = `${id}:m${n}`;
    n += 1;
    if ('href' in item) {
      return gitlabLink(
        item.href,
        { class: 'menuitem', role: 'menuitem', tabindex: '-1', 'data-fid': fid },
        (url) => {
          a.close();
          a.open(url);
        },
        h('span', { class: 'grow' }, item.label),
        icon('external', { size: 12 }),
      );
    }
    return h(
      'button',
      {
        type: 'button',
        class: 'menuitem',
        role: 'menuitem',
        tabindex: '-1',
        'data-fid': fid,
        onclick: () => {
          a.close();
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
        else if (e.key === 'Escape' || e.key === 'Tab') {
          const button = Array.from(menu.ownerDocument.querySelectorAll<HTMLElement>('[data-menu-button]')).find((b) => b.dataset.menuButton === id);
          a.close();
          // The button is drawn again by the close: the focus goes to the new one.
          Array.from(menu.ownerDocument.querySelectorAll<HTMLElement>('[data-menu-button]')).find((b) => b.dataset.menuButton === id)?.focus();
          void button;
          if (e.key === 'Tab') return;
        } else return;
        e.preventDefault();
        e.stopPropagation();
      },
    },
    ...entries,
  );
}

/** After a menu opened: the focus goes to its first item. */
export function focusMenu(root: ParentNode, id: string): void {
  Array.from(root.querySelectorAll<HTMLElement>('[data-menu]')).find((m) => m.dataset.menu === id)?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
}
