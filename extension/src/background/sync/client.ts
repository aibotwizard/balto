// The extension's client of Balto's public API. The token goes only into the Authorization
// header; it is never logged and never part of an answer to anyone (AGENTS.md rule 20).
import type { components } from '../../api/api.js';
import { BALTO_URL, EXTENSION_VERSION } from '../../config.js';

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
  me(token: string): Promise<CallResult<Me>>;
  postObservations(token: string, batch: ObservationBatch): Promise<CallResult<ObservationResult>>;
  putAddresses(token: string, input: AddressesInput): Promise<CallResult<AddressesResult>>;
  freshLooks(token: string): Promise<CallResult<Schemas['FreshLooks']>>;
  readerReport(token: string, report: ReaderReport): Promise<CallResult<Schemas['Ok']>>;
  /** UC-25: what the panel on an MR's GitLab page shows. */
  panel(token: string, mergeRequestUrl: string): Promise<CallResult<PanelView>>;
  putReviewPlan(token: string, input: PlanInput): Promise<CallResult<Schemas['PublicReviewPlanSaved']>>;
  panelAction(token: string, mergeRequestId: string, action: PanelAction): Promise<CallResult<PanelView>>;
}

export function createBaltoClient(fetchFn: Fetch, baseUrl: string = BALTO_URL): BaltoClient {
  async function call<T>(token: string, method: string, path: string, body?: unknown): Promise<CallResult<T>> {
    let response: Awaited<ReturnType<Fetch>>;
    try {
      response = await fetchFn(`${baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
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
    me: (token) => call<Me>(token, 'GET', '/api/v1/me'),
    postObservations: (token, batch) =>
      call<ObservationResult>(token, 'POST', '/api/v1/observations', { ...batch, extensionVersion: EXTENSION_VERSION }),
    putAddresses: (token, input) => call<AddressesResult>(token, 'PUT', '/api/v1/team/addresses', input),
    freshLooks: (token) => call<Schemas['FreshLooks']>(token, 'GET', '/api/v1/fresh-looks'),
    readerReport: (token, report) => call<Schemas['Ok']>(token, 'POST', '/api/v1/reader-reports', report),
    panel: (token, mergeRequestUrl) => call<PanelView>(token, 'GET', `/api/v1/panel?url=${encodeURIComponent(mergeRequestUrl)}`),
    putReviewPlan: (token, input) => call<Schemas['PublicReviewPlanSaved']>(token, 'PUT', '/api/v1/review-plans', input),
    panelAction: (token, mergeRequestId, action) => call<PanelView>(token, 'POST', `/api/v1/merge-requests/${encodeURIComponent(mergeRequestId)}/actions`, action),
  };
}
