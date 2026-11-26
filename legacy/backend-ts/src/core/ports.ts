// The interfaces the core depends on. db/ and gateways/ implement them.
// Nothing here knows Firestore, SMTP or HTTP.

export type Doc = Record<string, unknown>;
export type Stored<T> = T & { id: string };
export type FilterOp = '==' | '<' | '<=' | '>' | '>=' | 'array-contains';
export type Filter = [field: string, op: FilterOp, value: string | number | boolean | null];
export type QueryOptions = { orderBy?: [field: string, direction: 'asc' | 'desc']; limit?: number };

export class AlreadyExists extends Error {
  constructor(collection: string, id: string) {
    super(`${collection}/${id} already exists`);
  }
}

export interface Reader {
  get<T extends Doc>(collection: string, id: string): Promise<Stored<T> | null>;
  query<T extends Doc>(collection: string, filters: Filter[], options?: QueryOptions): Promise<Stored<T>[]>;
}

/** Inside a transaction every read must come before the first write (a Firestore rule). */
export interface Tx extends Reader {
  create(collection: string, id: string, data: Doc): void;
  set(collection: string, id: string, data: Doc): void;
  update(collection: string, id: string, patch: Doc): void;
  delete(collection: string, id: string): void;
}

export interface Store extends Reader {
  /** Fails with AlreadyExists when the document exists. */
  create(collection: string, id: string, data: Doc): Promise<void>;
  set(collection: string, id: string, data: Doc): Promise<void>;
  update(collection: string, id: string, patch: Doc): Promise<void>;
  delete(collection: string, id: string): Promise<void>;
  transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T>;
}

export type DeliveryResult = { delivered: boolean; reason?: string };

/** Sign-in and invitations only, never review notifications (constitution article 3). */
export interface EmailSender {
  readonly senderAddress: string;
  /** False when no relay is configured: nothing can be sent, so no sign-in code is offered. */
  readonly canSend: boolean;
  /** UC-02 A8. The code is in the mail's text only: never in its subject, never in a log. */
  sendSignInCode(to: string, code: string, minutes: number): Promise<DeliveryResult>;
  sendInvitation(to: string, team: string, link: string): Promise<DeliveryResult>;
  sendJoinResult(to: string, team: string, approved: boolean): Promise<DeliveryResult>;
}

/** What a notification says, as data: the channel decides how it looks. Never a diff, a comment or a description. */
export type NotificationMessage = {
  id: string;
  step: string;
  urgent: boolean;
  title: string;
  body: string;
  /** The screen the notification opens. */
  link: string;
};

/** Implemented by Web Push and by chat. Called by the dispatcher only (constitution, rule 4 of AGENTS.md). */
export interface NotificationChannel {
  readonly name: string;
  send(to: string, message: NotificationMessage): Promise<DeliveryResult>;
}

/** Who a person is, as the identity provider vouches for it. */
export type VerifiedIdentity = {
  email: string;
  emailVerified: boolean;
  /** When the person signed in with the provider. */
  signedInAt: Date;
  /** Microsoft is named because its work addresses are trusted by another rule (UC-02 A7). */
  provider: 'microsoft' | 'other';
};
/** What the web app needs to open Firebase's sign-in. None of it is a secret. */
export type IdentityWebConfig = { apiKey: string; authDomain: string; projectId: string };

/** The identity provider: Firebase Authentication, or a stand-in on a local run. Called only through this port. */
export interface IdentityVerifier {
  readonly kind: 'firebase' | 'dev';
  readonly webConfig: IdentityWebConfig | null;
  /**
   * The company's Microsoft Entra tenant, when "Continue with Microsoft" is set up (UC-02 A7), else null.
   * The app registered there is single-tenant, so Microsoft signs in nobody from outside that directory.
   */
  readonly microsoftTenant: string | null;
  /** The identity a proof stands for, or null when the provider does not confirm it. */
  verify(proof: string): Promise<VerifiedIdentity | null>;
}

export type Config = {
  /** Balto's own address, used in invite links and notifications. */
  baseUrl: string;
  /** Secret mixed into every stored hash. */
  pepper: string;
  version: string;
  /** True only in the emulator and the local dev server. Opens /api/dev/*. */
  devMode: boolean;
  /** True where no Firestore trigger runs: the intake then processes an observation itself. */
  processInline: boolean;
  /**
   * The limits per network address (UC-02 E9). On wherever Balto is deployed. Off only in the dev
   * server and the emulator, where every end-to-end test comes from the same 127.0.0.1.
   */
  networkLimits: boolean;
};

export type Deps = {
  store: Store;
  email: EmailSender;
  identity: IdentityVerifier;
  /** The channels notifications leave through. None yet: a notification then waits in the app. */
  channels?: NotificationChannel[];
  now: () => Date;
  config: Config;
};

/** A refusal the HTTP layer turns into an answer with the reason. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: { field?: string; retryAfterSeconds?: number } = {},
  ) {
    super(message);
  }
}
