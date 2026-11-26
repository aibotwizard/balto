// Sends through the company's mail relay by authenticated submission (port 587 or 465).
// Which relay and sender address is open decision 12 in docs/plan.md.
import nodemailer, { type Transporter } from 'nodemailer';
import type { DeliveryResult, EmailSender } from '../../core/ports';

export type SmtpSettings = { host: string; port: number; user: string; password: string; sender: string };

export class SmtpEmailSender implements EmailSender {
  readonly senderAddress: string;
  readonly canSend = true;
  private readonly transport: Transporter;

  constructor(settings: SmtpSettings) {
    this.senderAddress = settings.sender;
    this.transport = nodemailer.createTransport({
      host: settings.host,
      port: settings.port,
      secure: settings.port === 465,
      auth: { user: settings.user, pass: settings.password },
    });
  }

  private async send(to: string, subject: string, text: string): Promise<DeliveryResult> {
    try {
      await this.transport.sendMail({ from: this.senderAddress, to, subject, text });
      return { delivered: true };
    } catch {
      // The reason is not logged with the address: logs must hold no codes or links.
      return { delivered: false, reason: 'relay_refused' };
    }
  }

  sendSignInCode(to: string, code: string, minutes: number) {
    return this.send(to, 'Your sign-in code for Balto', `Your sign-in code for Balto is ${code}\n\nIt works once, for ${minutes} minutes. If you did not ask for it, ignore this email: nobody can sign in without the code.`);
  }
  sendInvitation(to: string, team: string, link: string) {
    return this.send(to, `Join ${team} on Balto`, `You are invited to join ${team} on Balto.\n\nOpen this link: ${link}`);
  }
  sendJoinResult(to: string, team: string, approved: boolean) {
    return this.send(
      to,
      approved ? `You can now sign in to ${team} on Balto` : `Your request to join ${team} was not approved`,
      approved
        ? `An admin approved your request to join ${team}. Sign in with this address.`
        : `An admin of ${team} did not approve your request to join. Ask them if you think this is a mistake.`,
    );
  }
}

/** A sender for an installation with no relay configured yet: every send fails, and says so. */
export class NoRelay implements EmailSender {
  readonly senderAddress = 'not-configured';
  readonly canSend = false;
  private async fail(): Promise<DeliveryResult> {
    return { delivered: false, reason: 'no_relay_configured' };
  }
  sendSignInCode() {
    return this.fail();
  }
  sendInvitation() {
    return this.fail();
  }
  sendJoinResult() {
    return this.fail();
  }
}
