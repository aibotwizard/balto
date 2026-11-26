// T7 Insights, the baseline (UC-13). Team numbers only, in working hours. Every speed number
// stands beside the health checks that would reveal rushed approvals (constitution article 6).
import { useSearchParams } from 'react-router-dom';
import { Banner, Card, CardHeader, DataTable, EmptyState, List, ListItem, Select, ShareBar, Stack, StatGrid, StatTile, formatWorkingMinutes, type ShareSegment } from '../../design_system';
import type { Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';

const minutes = (value: number | null) => (value === null ? '–' : formatWorkingMinutes(value));
const percent = (share: number) => `${Math.round(share * 100)}%`;
const week = (start: string) => new Date(`${start}T00:00:00Z`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function Insights() {
  const [params, setParams] = useSearchParams();
  const authored = params.get('authored') ?? 'all';
  const live = useLive<Schemas['Baseline']>(`/insights/baseline?authored=${authored}`);

  return (
    <Screen
      live={live}
      title="Insights"
      subtitle="The team's last 90 days, in working hours"
      actions={
        <Select label="Written by" value={authored} onChange={(e) => setParams({ authored: e.target.value })}>
          <option value="all">Everyone</option>
          <option value="human">People</option>
          <option value="agent">Agents</option>
        </Select>
      }
    >
      {(b) => {
        if (b.mrCount === 0) return <EmptyState title="No merged merge requests yet">Import the history in the extension, or wait for the first merge requests to merge. The baseline covers the last 90 days.</EmptyState>;
        const total = b.whereTimeWent.reviewer + b.whereTimeWent.author + b.whereTimeWent.pipeline + b.whereTimeWent.nobody || 1;
        const where: ShareSegment[] = [
          { kind: 'reviewer', label: 'Reviewer', share: b.whereTimeWent.reviewer / total, detail: formatWorkingMinutes(b.whereTimeWent.reviewer) },
          { kind: 'author', label: 'Author', share: b.whereTimeWent.author / total, detail: formatWorkingMinutes(b.whereTimeWent.author) },
          { kind: 'automation', label: 'Pipeline', share: b.whereTimeWent.pipeline / total, detail: formatWorkingMinutes(b.whereTimeWent.pipeline) },
          { kind: 'nobody', label: 'Nobody', share: b.whereTimeWent.nobody / total, detail: formatWorkingMinutes(b.whereTimeWent.nobody) },
        ];
        const latest = [...b.weeks].reverse().find((w) => w.speed !== null && !w.partial) ?? null;
        return (
          <Stack gap={4}>
            {!b.enoughData && <Banner tone="info" title="Too little data for percentiles">With fewer than 20 merged merge requests, Balto shows counts and the merge requests themselves.</Banner>}
            {b.incompleteCount > 0 && <Banner tone="warn">{b.incompleteCount} merge requests are left out as incomplete.</Banner>}
            {b.historyImport && !b.historyImport.done && (
              <Banner tone="info" title={b.historyImport.percent === null ? 'Baseline, partial: history import still running' : `Baseline, partial: history import at ${b.historyImport.percent}%`}>
                The weeks marked partial fill in as the extension reads the history.
              </Banner>
            )}
            <StatGrid>
              <StatTile label="Merged" value={String(b.mrCount)} sub="in 90 days" />
              {latest?.speed && (
                <>
                  {/* Constitution article 6: the speed of the latest full week stands beside its health checks. */}
                  <StatTile label="First response" value={minutes(latest.speed.firstResponseP75)} sub={`75th percentile, week of ${week(latest.weekStart)}`} />
                  <StatTile label="Health check" value={String(latest.health.approvalsWithoutComments)} sub={`approved without comments, week of ${week(latest.weekStart)}`} />
                </>
              )}
            </StatGrid>
            <Card>
              <CardHeader title="Where the time went" />
              <ShareBar label="Where the working time went, by holder" segments={where} />
            </Card>
            <Card flush>
              <CardHeader title="Per week" />
              <DataTable caption="Speed and health checks per week. Speed is in working time.">
                <thead>
                  <tr>
                    <td colSpan={2} />
                    <th scope="colgroup" colSpan={5} data-group-start>Speed, in working time</th>
                    <th scope="colgroup" colSpan={2} data-group-start>Health checks</th>
                  </tr>
                  <tr>
                    <th scope="col">Week of</th><th scope="col">Merged</th>
                    <th scope="col" data-group-start title="First response, 75th percentile">Response 75th</th><th scope="col" title="First response, 90th percentile">Response 90th</th>
                    <th scope="col" title="Time in review, 75th percentile">Review 75th</th><th scope="col" title="Time in review, 90th percentile">Review 90th</th>
                    <th scope="col" title="Waited more than 24 working hours">Over 24 h</th>
                    <th scope="col" data-group-start title="Approved without comments, on larger merge requests">No comments</th><th scope="col" title="Approved within a minute">Within 1 min</th>
                  </tr>
                </thead>
                <tbody>
                  {b.weeks.map((w) => (
                    <tr key={w.weekStart}>
                      <th scope="row">{week(w.weekStart)}{w.partial ? <span data-muted> {b.historyImport && !b.historyImport.done ? '(partial)' : '(so far)'}</span> : ''}</th>
                      <td>{w.mrCount}</td>
                      <td data-group-start>{w.speed ? minutes(w.speed.firstResponseP75) : '–'}</td><td>{w.speed ? minutes(w.speed.firstResponseP90) : '–'}</td>
                      <td>{w.speed ? minutes(w.speed.timeInReviewP75) : '–'}</td><td>{w.speed ? minutes(w.speed.timeInReviewP90) : '–'}</td>
                      <td>{w.speed ? percent(w.speed.shareOver24h) : '–'}</td>
                      <td data-group-start>{w.health.approvalsWithoutComments}</td><td>{w.health.approvalsWithinAMinute}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
            </Card>
            <Card flush>
              <CardHeader title="Slowest merge requests" />
              <List card={false}>
                {b.slowest.map((mr) => (
                  <ListItem key={mr.id} to={`/mr/${mr.id}`}>
                    <strong>{mr.reference} {mr.title}</strong>
                    <div>{mr.projectName} · {formatWorkingMinutes(mr.timeInReviewMinutes)} in review{mr.waitedOver24h ? ' · over 24 working hours' : ''}</div>
                  </ListItem>
                ))}
              </List>
            </Card>
          </Stack>
        );
      }}
    </Screen>
  );
}
