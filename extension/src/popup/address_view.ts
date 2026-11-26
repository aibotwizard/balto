// The address part of the popup (X2, UC-01). It shows what the page says it is, asks Chrome for
// access during the member's click, and hands the address to the background to save.
import type { AddressAnswer } from '../background/service.js';
import type { Status } from '../background/status.js';
import type { Detected } from '../content/detect/detect.js';

/** What the popup found out about the current tab when it opened. */
export type PageInfo = { kind: 'detected'; detected: Detected } | { kind: 'neither' } | { kind: 'restricted' };

export type AddressActions = {
  /** Chrome's own question for exactly `base + "/*"`. Must run inside the click. */
  requestAccess(base: string): Promise<boolean>;
  setAddress(kind: 'gitlab' | 'jira', base: string, acceptUnprotected: boolean): Promise<AddressAnswer>;
};

const NAME = { gitlab: 'GitLab', jira: 'Jira' } as const;
const OFF = 'Balto is off for this address. Click Allow to be asked again, or open Chrome\'s settings for this extension and choose Site access.';

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(doc: Document, label: string, onClick: () => void, className = 'primary'): HTMLButtonElement {
  const b = el(doc, 'button', label, className);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** "Allow Balto on <address>?" for an address the team set and this browser has not allowed (UC-01 A2, E3). */
function allowBlock(doc: Document, kind: 'gitlab' | 'jira', base: string, actions: AddressActions, onAllowed: () => void): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  section.append(el(doc, 'p', `Allow Balto on ${base}?`, 'lead'), el(doc, 'p', `Your team set this as its ${NAME[kind]} address.`, 'muted'));
  const note = el(doc, 'p', '', 'error');
  note.setAttribute('role', 'alert');
  section.append(button(doc, 'Allow', () => {
    void actions.requestAccess(base).then((granted) => {
      if (granted) onAllowed();
      else note.textContent = OFF;
    });
  }), note);
  return section;
}

/** UC-01 steps 1 to 6: "Take from current page", the confirmation, Chrome's question, then saving. */
function takeBlock(doc: Document, status: Status, detected: Detected, actions: AddressActions, onSaved: (status: Status) => void): HTMLElement {
  const section = el(doc, 'section', undefined, 'block');
  const name = NAME[detected.kind];
  const note = el(doc, 'p', '', 'error');
  note.setAttribute('role', 'alert');

  const save = (acceptUnprotected: boolean) => {
    // Chrome grants access only inside the click, so the question comes first.
    void actions.requestAccess(detected.base).then(async (granted) => {
      if (!granted) {
        note.textContent = OFF;
        return;
      }
      const answer = await actions.setAddress(detected.kind, detected.base, acceptUnprotected);
      if (!answer.ok) {
        note.textContent = answer.message;
        if (answer.needs === 'accept_unprotected') section.append(button(doc, 'Use it anyway', () => save(true), 'secondary'));
        return;
      }
      if (answer.outcome === 'proposed') {
        section.replaceChildren(el(doc, 'p', 'Sent to your admins.', 'lead'), el(doc, 'p', 'Balto reads nothing until one of them confirms.', 'muted'));
        return;
      }
      onSaved(answer.status);
    });
  };

  const confirm = () => {
    section.replaceChildren(
      el(doc, 'p', `Use this as your team's ${name}?`, 'lead'),
      el(doc, 'p', detected.base, 'address'),
    );
    if (detected.version) section.append(el(doc, 'p', `This page says it is ${name} ${detected.version}.`, 'muted'));
    if (detected.base.startsWith('http://')) section.append(el(doc, 'p', 'This address is not protected. Tokens and MR titles would travel unprotected.', 'error'));
    section.append(
      el(doc, 'p', `Everyone in ${status.connection?.teamName ?? 'your team'} will be asked to allow Balto on this address. Chrome asks you next.`, 'muted'),
      button(doc, 'Use this address', () => save(detected.base.startsWith('http://'))),
      button(doc, 'Cancel', () => section.replaceChildren(...initial()), 'link'),
      note,
    );
  };

  const initial = () => [
    el(doc, 'p', `Your team has not set its ${name} address yet.`, 'lead'),
    button(doc, 'Take from current page', confirm),
  ];
  section.append(...initial());
  return section;
}

/**
 * The blocks about addresses for the current page. Empty when there is nothing to do.
 * `access` says whether this browser may already read the team's addresses.
 */
export function addressBlocks(
  doc: Document,
  status: Status,
  page: PageInfo | null,
  access: { gitlab: boolean | null; jira: boolean | null },
  actions: AddressActions,
  rerender: (status: Status, access?: { gitlab: boolean | null; jira: boolean | null }) => void,
): HTMLElement[] {
  const c = status.connection;
  if (!c) return [];
  const blocks: HTMLElement[] = [];
  const detected = page?.kind === 'detected' ? page.detected : null;

  for (const kind of ['gitlab', 'jira'] as const) {
    const teamAddress = kind === 'gitlab' ? c.gitlabUrl : c.jiraUrl;
    if (teamAddress && access[kind] === false) {
      blocks.push(allowBlock(doc, kind, teamAddress, actions, () => rerender(status, { ...access, [kind]: true })));
    } else if (!teamAddress && detected?.kind === kind) {
      blocks.push(takeBlock(doc, status, detected, actions, (next) => rerender(next, { ...access, [kind]: true })));
    }
  }

  if (!c.gitlabUrl && detected?.kind !== 'gitlab') {
    const section = el(doc, 'section', undefined, 'block');
    section.append(el(doc, 'p', 'Your team has not set its GitLab address yet.', 'lead'));
    section.append(el(doc, 'p', page?.kind === 'restricted'
      ? 'Chrome does not let extensions read this page. Open a page of your GitLab, then open Balto again.'
      : 'This page is not GitLab. Open a page of your GitLab, then open Balto again.', 'muted'));
    blocks.push(section);
  }

  if (detected?.kind === 'gitlab' && c.gitlabUrl && detected.base.toLowerCase() !== c.gitlabUrl.toLowerCase()) {
    blocks.push(el(doc, 'p', 'This page: nothing is read here.', 'muted block'));
  }
  return blocks;
}
