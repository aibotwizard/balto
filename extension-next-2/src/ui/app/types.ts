// What the side panel and the full view keep while they are open, and what a screen can ask for.
import type { MrView } from '../../engine/model';
import type { TicketItem } from '../../engine/queue';
import type { Message } from '../../engine/service';
import type { Stage } from '../../engine/tree';
import type { GroupRef, ProjectRef } from '../../gitlab/port';
import type { RowActions, SheetName } from '../row';
import type { AgreementDraft, AgreementForm } from './agreement';
import type { ClaudeUi } from './claude';

export type Route = 'home' | 'tree' | 'inbox' | 'days' | 'claude' | 'more' | 'team' | 'projects' | 'agreement' | 'settings' | 'space';
export type Sheet = null | SheetName;

export type SpaceForm = { groups: GroupRef[] | null; groupId: number | null; projects: ProjectRef[] | null; chosen: string[]; name: string; created: string[] | null };

/** The line after Dismiss or Snooze: what was done, and the way back (UX section 12.5). */
export type Undo = { text: string; undo: Message; said: string; handOffKey: string | null };

export type UiState = {
  view: 'panel' | 'full';
  route: Route;
  /** Whose MRs Home is about: what needs me, my own MRs, or the team's (UX section 13.3). */
  tab: 'waiting' | 'mine' | 'team';
  /** UC-34: the stage whose MRs Home lists; null for every stage. */
  stage: Stage | null;
  /** UC-33 A2: the decisions the member said "Later" to, in that order. Kept only while the view is open. */
  later: string[];
  /** The lists shown in full, past the first seven items. */
  more: string[];
  /** The tickets opened to their MRs: "<list>|<ticket>". */
  openTickets: string[];
  /** The MR whose details are open under its row. One at a time. */
  openKey: string | null;
  /** The open "More" menu: the id of its row. */
  menu: string | null;
  sheet: Sheet;
  /** The MR the open sheet is about. */
  sheetKey: string | null;
  showSnoozed: boolean;
  showDismissed: boolean;
  filter: string;
  undo: Undo | null;
  keysHelp: boolean;
  inboxOnlyMine: boolean;
  /** UC-09 A6: the Inbox shows the comments on the member's MRs, and nothing else. Left out, it does not. */
  inboxComments?: boolean;
  /** The Inbox group whose earlier entries are shown. */
  inboxEarlier: string | null;
  busy: string | null;
  error: string | null;
  toast: string | null;
  onTabKey: string | null;
  space: SpaceForm;
  trackForm: { groups: GroupRef[] | null; groupId: number | null; projects: ProjectRef[] | null; chosen: string[] | null };
  agreement: AgreementForm;
  /** A note that stays on the screen until the member leaves it, such as "Version 4 is published". */
  note: string | null;
  /** UC-37: the Claude tab, in Chrome. */
  claude: ClaudeUi;
};

export type AppActions = RowActions & {
  go(route: Route): void;
  tab(tab: UiState['tab']): void;
  /** UC-34: lists one stage, or every stage with null; with a scope, in that scope. */
  stage(stage: Stage | null, scope?: UiState['tab']): void;
  /** UC-33 A2. */
  later(key: string): void;
  showMore(list: string): void;
  /** Opens or closes a ticket of a list. */
  ticket(id: string): void;
  /** UC-31 A4. */
  ticketAct(item: TicketItem, act: 'dismiss' | 'snooze'): void;
  /** Shows an MR where it is listed, with its details open (and a sheet, when a notification asked for one). */
  show(key: string, sheet?: Sheet): void;
  closeSheet(): void;
  section(which: 'snoozed' | 'dismissed', open: boolean): void;
  setFilter(text: string): void;
  undo(): void;
  handOffInstead(): void;
  keys(open: boolean): void;
  inboxOnlyMine(on: boolean): void;
  /** UC-09 A6: the filter "Comments", on or off. */
  inboxComments(on: boolean): void;
  inboxEarlier(id: string | null): void;
  openMr(view: MrView): void;
  openUrl(url: string): void;
  openFull(route: Route): void;
  refresh(): void;
  /** Settings, "Forget everything": asked once more, then done. */
  forget(question: string, said: string): void;
  /** UC-36 A5, VS Code: the host asks for a GitLab access token in its own box, or removes it. */
  gitlabToken(action: 'set' | 'remove', said: string): void;
  loadGroups(form: 'space' | 'track'): void;
  pickGroup(form: 'space' | 'track', groupId: number): void;
  setSpaceForm(change: Partial<SpaceForm>): void;
  setTrack(chosen: string[]): void;
  createSpace(): void;
  /** The working agreement's editor (S6). */
  agreementDraft(change: Partial<AgreementDraft>): void;
  agreementRedraw(): void;
  agreementConfirm(open: boolean): void;
  agreementDiscard(): void;
  agreementPublish(): void;
  agreementHistory(): void;
  /** UC-37, the Claude tab. */
  claudeConnect(code: string): void;
  claudeDisconnect(): void;
  claudeRetry(): void;
  claudeDraft(text: string): void;
  claudeSend(): void;
  claudeStop(): void;
  claudeNew(): void;
  claudeOpen(): void;
  /** UC-37 A8: shows another conversation of the list. */
  claudeSelect(session: string): void;
  /** UC-37 A9: closes one conversation. */
  claudeClose(session: string): void;
};
