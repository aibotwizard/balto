// The extension's client of Balto's public API. The token goes only into the Authorization
// header; it is never logged and never part of an answer to anyone (AGENTS.md rule 20). Every
// call goes to the server the token belongs to, as the token store holds them (ROADMAP R13).
import type { components } from '../../api/api.js';
import { EXTENSION_VERSION } from '../../config.js';
import type { Credentials } from '../token/token_store.js';

type Schemas = components['schemas'];
export type Me = Schemas['Me'];
export type ObservationBatch = Schemas['ObservationBatch'];
export type ObservationResult = Schemas['ObservationResult'];
export type AddressesInput = Schemas['AddressesInput'];
export type AddressesResult = Schemas['AddressesResult'];
export type FreshLook = Schemas['FreshLook'];
export type ReaderReport = Schemas['ReaderReport'];
export type StillTheSame = Schemas['StillTheSame'];
export type PanelView = Schemas['PanelView'];
export type PanelAction = Schemas['PanelAction'];
export type PlanInput = Schemas['PublicReviewPlanInput'];

/** How a call ended, in the terms the popup needs. */
export type CallResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: 'token_refused' }
  | { ok: false; kind: 'slowed_down'; retryAfterSeconds: number }
  | { ok: false; kind: 'unreachable' }
  | { ok: false; kind: 'refused'; error: string; message: string };

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  status: number;
  json(): Promise<unknown>;
}>;

export interface BaltoClient {
  me(auth: Credentials): Promise<CallResult<Me>>;
  postObservations(auth: Credentials, batch: ObservationBatch): Promise<CallResult<ObservationResult>>;
  putAddresses(auth: Credentials, input: AddressesInput): Promise<CallResult<AddressesResult>>;
  freshLooks(auth: Credentials): Promise<CallResult<Schemas['FreshLooks']>>;
  readerReport(auth: Credentials, report: ReaderReport): Promise<CallResult<Schemas['Ok']>>;
  /** UC-25: what the panel on an MR's GitLab page shows. */
  panel(auth: Credentials, mergeRequestUrl: string): Promise<CallResult<PanelView>>;
  putReviewPlan(auth: Credentials, input: PlanInput): Promise<CallResult<Schemas['PublicReviewPlanSaved']>>;
  panelAction(auth: Credentials, mergeRequestId: string, action: PanelAction): Promise<CallResult<PanelView>>;
}

export function createBaltoClient(fetchFn: Fetch): BaltoClient {
  async function call<T>(auth: Credentials, method: string, path: string, body?: unknown): Promise<CallResult<T>> {
    let response: Awaited<ReturnType<Fetch>>;
    try {
      response = await fetchFn(`${auth.server}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${auth.token}`,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch {
      return { ok: false, kind: 'unreachable' };
    }
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (response.status >= 200 && response.status < 300) return { ok: true, value: payload as T };
    const refusal = (payload ?? {}) as Partial<Schemas['Refusal']>;
    if (response.status === 401) return { ok: false, kind: 'token_refused' };
    if (response.status === 429) return { ok: false, kind: 'slowed_down', retryAfterSeconds: refusal.retryAfterSeconds ?? 60 };
    if (response.status >= 500) return { ok: false, kind: 'unreachable' };
    return { ok: false, kind: 'refused', error: refusal.error ?? 'refused', message: refusal.message ?? 'Balto refused the request.' };
  }
  return {
    me: (auth) => call<Me>(auth, 'GET', '/api/v1/me'),
    postObservations: (auth, batch) =>
      call<ObservationResult>(auth, 'POST', '/api/v1/observations', { ...batch, extensionVersion: EXTENSION_VERSION }),
    putAddresses: (auth, input) => call<AddressesResult>(auth, 'PUT', '/api/v1/team/addresses', input),
    freshLooks: (auth) => call<Schemas['FreshLooks']>(auth, 'GET', '/api/v1/fresh-looks'),
    readerReport: (auth, report) => call<Schemas['Ok']>(auth, 'POST', '/api/v1/reader-reports', report),
    panel: (auth, mergeRequestUrl) => call<PanelView>(auth, 'GET', `/api/v1/panel?url=${encodeURIComponent(mergeRequestUrl)}`),
    putReviewPlan: (auth, input) => call<Schemas['PublicReviewPlanSaved']>(auth, 'PUT', '/api/v1/review-plans', input),
    panelAction: (auth, mergeRequestId, action) => call<PanelView>(auth, 'POST', `/api/v1/merge-requests/${encodeURIComponent(mergeRequestId)}/actions`, action),
  };
}
