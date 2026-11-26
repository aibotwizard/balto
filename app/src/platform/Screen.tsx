// What every screen has (foundations, section 9): loading, an error, and old data when offline.
import type { ReactNode } from 'react';
import { Banner, Button, PageHeader, Skeleton, Stack, formatRelative } from '../design_system';
import type { Live } from './live';

export function Screen<T>({ live, title, subtitle, back, actions, children }: {
  live: Live<T>;
  title: string;
  subtitle?: ReactNode;
  back?: string;
  actions?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  return (
    <Stack gap={4}>
      <PageHeader title={title} {...(subtitle ? { subtitle } : {})} {...(back ? { back } : {})} {...(actions ? { actions } : {})} />
      {live.offline && (
        <Banner tone="warn" title="Balto cannot be reached">
          {live.loadedAt ? `Showing what was known ${formatRelative(live.loadedAt.toISOString())}.` : 'Check your connection.'}
        </Banner>
      )}
      {live.error && (
        <Banner tone="danger" action={<Button variant="secondary" size="sm" onClick={() => void live.reload()}>Try again</Button>}>
          {live.error.status === 404 ? 'You do not have access to this.' : live.error.message}
        </Banner>
      )}
      {live.data !== undefined ? children(live.data) : live.loading ? <Skeleton lines={4} /> : null}
    </Stack>
  );
}
