// What the engine needs of Chrome, as a type, so the tests hand it a fake one.
import type { TabApi } from '../jira/port';

type Area = { get(keys: string | string[] | null): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void>; remove?(keys: string | string[]): Promise<void>; clear(): Promise<void> };

export type ChromeApi = {
  storage: { local: Area; session: Area };
  permissions: { contains(p: { origins: string[] }): Promise<boolean> };
  tabs: { query(q: { active?: boolean; lastFocusedWindow?: boolean; url?: string }): Promise<{ id?: number; url?: string }[]> };
  scripting?: Pick<TabApi, 'executeScript'>;
};
