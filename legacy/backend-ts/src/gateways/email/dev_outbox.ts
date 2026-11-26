// Keeps mail in memory instead of sending it. Used by the dev server, the emulator and tests.
// The Functions emulator runs the API in several processes, so there the mail is also kept in a
// file on the developer's machine that all of them read. Nothing here ever runs in production.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { DeliveryResult, EmailSender } from '../../core/ports';

export type DevMail = { to: string; kind: 'invitation' | 'join_result' | 'sign_in_code'; link?: string; approved?: boolean; code?: string };

export class DevOutbox implements EmailSender {
  readonly senderAddress = 'balto@localhost';
  readonly canSend = true;
  readonly mails: DevMail[] = [];
  /** Tests set this to see what happens when the relay is down. */
  failing = false;

  /** `sharedFile`: where the processes of the Functions emulator keep their mail together. */
  constructor(private readonly sharedFile?: string) {}

  private shared(): DevMail[] {
    if (!this.sharedFile || !existsSync(this.sharedFile)) return [];
    try {
      return JSON.parse(readFileSync(this.sharedFile, 'utf8')) as DevMail[];
    } catch {
      return []; // another process was writing: the next look reads it
    }
  }

  private keep(mail: DevMail): DeliveryResult {
    if (this.failing) return { delivered: false, reason: 'relay_down' };
    this.mails.push(mail);
    if (this.mails.length > 200) this.mails.shift();
    if (this.sharedFile) writeFileSync(this.sharedFile, JSON.stringify([...this.shared(), mail].slice(-200)));
    return { delivered: true };
  }
  async sendSignInCode(to: string, code: string) {
    return this.keep({ to, kind: 'sign_in_code', code });
  }
  async sendInvitation(to: string, _team: string, link: string) {
    return this.keep({ to, kind: 'invitation', link });
  }
  async sendJoinResult(to: string, _team: string, approved: boolean) {
    return this.keep({ to, kind: 'join_result', approved });
  }
  latestFor(to: string): DevMail | undefined {
    const mails = this.sharedFile ? this.shared() : this.mails;
    return [...mails].reverse().find((m) => m.to === to.toLowerCase());
  }
}
