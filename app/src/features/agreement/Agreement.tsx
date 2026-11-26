// S6 Working agreement (UC-03): the team's own promise. An admin edits it as a draft, reads the
// preview against the last 30 days and publishes; everyone else reads the version in force.
// The ranges, the preview and what changed all come from the API: this screen decides nothing.
import { useEffect, useRef, useState } from 'react';
import { Banner, Button, Card, CardHeader, Checkbox, Sheet, Skeleton, Stack, Tabs, TextField, formatDay, formatMoment } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { TEAM_TABS } from '../../platform/team_tabs';
import { changeWords, hours, percent, remindersSentence, remindersWords, valueRows } from './words';
import styles from './Agreement.module.css';

type View = Schemas['Agreement'];
type Values = Schemas['AgreementValues'];

/** What the fields hold while typing. Durations are typed in working hours and sent in working minutes. */
type Draft = {
  responseTargetMinutes: string;
  escalationBufferMinutes: string;
  dailyReminderCap: string;
  sparringTicketLimit: string;
  sparringHintLines: string;
  openReviewLimit: string;
  authorLimitOn: boolean;
  authorOpenMrLimit: string;
  digestTime: string;
  preWeekendCheckTime: string;
  projects: Record<string, string>;
};

const asHours = (minutes: number): string => String(Math.round((minutes / 60) * 100) / 100);

function toDraft(values: Values): Draft {
  return {
    responseTargetMinutes: asHours(values.responseTargetMinutes),
    escalationBufferMinutes: asHours(values.escalationBufferMinutes),
    dailyReminderCap: String(values.dailyReminderCap),
    sparringTicketLimit: String(values.sparringTicketLimit),
    sparringHintLines: String(values.sparringHintLines),
    openReviewLimit: String(values.openReviewLimit),
    authorLimitOn: values.authorOpenMrLimit !== null,
    authorOpenMrLimit: values.authorOpenMrLimit === null ? '' : String(values.authorOpenMrLimit),
    digestTime: values.digestTime,
    preWeekendCheckTime: values.preWeekendCheckTime,
    projects: Object.fromEntries(values.projectResponseTargets.map((t) => [t.projectId, asHours(t.responseTargetMinutes)])),
  };
}

const number = (text: string): number | null => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));
const minutes = (text: string): number | null => {
  const value = number(text);
  return value === null ? null : Math.round(value * 60);
};

/** The values to send, or the first field that holds no number yet. Whether a number is allowed is the API's answer. */
function toValues(draft: Draft): { values: Values } | { missing: string } {
  const fields = {
    responseTargetMinutes: minutes(draft.responseTargetMinutes),
    escalationBufferMinutes: minutes(draft.escalationBufferMinutes),
    dailyReminderCap: number(draft.dailyReminderCap),
    sparringTicketLimit: number(draft.sparringTicketLimit),
    sparringHintLines: number(draft.sparringHintLines),
    openReviewLimit: number(draft.openReviewLimit),
  };
  for (const [field, value] of Object.entries(fields)) if (value === null || !Number.isInteger(value)) return { missing: field };
  const authorOpenMrLimit = draft.authorLimitOn ? number(draft.authorOpenMrLimit) : null;
  if (draft.authorLimitOn && (authorOpenMrLimit === null || !Number.isInteger(authorOpenMrLimit))) return { missing: 'authorOpenMrLimit' };
  if (draft.digestTime === '') return { missing: 'digestTime' };
  if (draft.preWeekendCheckTime === '') return { missing: 'preWeekendCheckTime' };
  const projectResponseTargets: Values['projectResponseTargets'] = [];
  for (const [projectId, text] of Object.entries(draft.projects)) {
    if (text.trim() === '') continue;
    const value = minutes(text);
    if (value === null) return { missing: 'projectResponseTargets' };
    projectResponseTargets.push({ projectId, responseTargetMinutes: value });
  }
  return { values: { ...(fields as Record<keyof typeof fields, number>), authorOpenMrLimit, digestTime: draft.digestTime, preWeekendCheckTime: draft.preWeekendCheckTime, projectResponseTargets } };
}

const SAVE_AFTER_MS = 400;

export function Agreement() {
  const live = useLive<View>('/agreement');
  const [history, setHistory] = useState(false);
  const current = live.data?.current;
  const subtitle = current ? `Version ${current.version} · published ${formatDay(current.publishedAt)} by ${current.publishedBy}` : live.data ? 'Not published yet' : undefined;
  return (
    <Screen
      live={live}
      title="Working agreement"
      {...(subtitle ? { subtitle } : {})}
      {...(current ? { actions: <Button onClick={() => setHistory(true)}>History</Button> } : {})}
    >
      {(agreement) => (
        <Stack gap={4}>
          <Tabs tabs={TEAM_TABS} label="Team" />
          {agreement.current === null && (
            <Banner tone="warn" title="No working agreement yet">
              Reviewers are not named until one is published.{agreement.canEdit ? ' The proposed values below are a first draft.' : ' A team admin publishes it.'}
            </Banner>
          )}
          {agreement.draft && !agreement.draft.mine && (
            <Banner tone="info">
              {agreement.draft.by} is editing a draft since {formatMoment(agreement.draft.since)}. The agreement is read only until it is published or discarded.
            </Banner>
          )}
          {agreement.canEdit ? <Editor agreement={agreement} onChanged={live.reload} /> : <ReadOnly agreement={agreement} />}
          <HistorySheet open={history} onClose={() => setHistory(false)} />
        </Stack>
      )}
    </Screen>
  );
}

function ReadOnly({ agreement }: { agreement: View }) {
  return (
    <Stack gap={3}>
      <Card flush aria-label="The agreement in force">
        <dl className={styles.values}>
          {valueRows(agreement.values, agreement.projects).map((row) => (
            <div key={row.label}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <WhoReviews />
    </Stack>
  );
}

function WhoReviews() {
  return <p className={styles.note}>Who reviews a ticket is the lead&apos;s choice, per ticket. Anyone is the default. Every duration here is working time.</p>;
}

function Editor({ agreement, onChanged }: { agreement: View; onChanged: () => Promise<void> }) {
  const [view, setView] = useState(agreement);
  const [draft, setDraft] = useState(() => toDraft(agreement.values));
  const [refusal, setRefusal] = useState<{ field?: string; message: string }>();
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  /** True from the first keystroke until the draft is published or discarded: a reload then leaves the fields alone. */
  const touched = useRef(false);
  const pending = useRef<number>(undefined);
  const sequence = useRef(0);

  useEffect(() => {
    if (touched.current) return;
    setView(agreement);
    setDraft(toDraft(agreement.values));
  }, [agreement]);
  useEffect(() => () => window.clearTimeout(pending.current), []);

  const parsed = toValues(draft);

  /** Keeps the draft on the server and takes the preview from the answer (UC-03 steps 1 and 2). */
  const save = async (next: Draft): Promise<boolean> => {
    const sending = toValues(next);
    if ('missing' in sending) return false;
    const mine = (sequence.current += 1);
    setSaving(true);
    try {
      const saved = await api.put<View>('/agreement/draft', sending.values);
      if (mine === sequence.current) {
        setView(saved);
        setRefusal(undefined);
      }
      return true;
    } catch (caught) {
      if (mine === sequence.current) setRefusal({ message: messageOf(caught), ...(caught instanceof ApiError && caught.field ? { field: caught.field } : {}) });
      return false;
    } finally {
      if (mine === sequence.current) setSaving(false);
    }
  };

  const change = (patch: Partial<Draft>) => {
    const next = { ...draft, ...patch };
    touched.current = true;
    setDraft(next);
    setNote(undefined);
    window.clearTimeout(pending.current);
    pending.current = window.setTimeout(() => void save(next), SAVE_AFTER_MS);
  };

  const adopt = (fresh: View) => {
    touched.current = false;
    setView(fresh);
    setDraft(toDraft(fresh.values));
    setRefusal(undefined);
  };

  const discard = async () => {
    window.clearTimeout(pending.current);
    sequence.current += 1;
    setBusy(true);
    try {
      adopt(await api.delete<View>('/agreement/draft'));
      setNote('Draft discarded.');
    } catch (caught) {
      setRefusal({ message: messageOf(caught) });
    } finally {
      setBusy(false);
      setSaving(false);
    }
  };

  const publish = async () => {
    window.clearTimeout(pending.current);
    setBusy(true);
    try {
      // The values on screen are what gets published: they are saved once more before.
      if (!(await save(draft))) return;
      const published = await api.post<View>('/agreement/publish');
      adopt(published);
      setNote(`Version ${published.current?.version ?? ''} is published. It applies to reviews requested from now.`);
      void onChanged();
    } catch (caught) {
      setRefusal({ message: messageOf(caught), ...(caught instanceof ApiError && caught.field ? { field: caught.field } : {}) });
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  const errorOf = (field: string) => (refusal?.field === field ? { error: refusal.message } : 'missing' in parsed && parsed.missing === field && touched.current ? { error: 'Enter a number.' } : {});
  const range = view.ranges;
  const first = view.current === null;
  const hasDraft = view.draft !== null || touched.current;
  const blocked = 'missing' in parsed || Boolean(refusal) || saving || view.preview.nobodyEligible !== null || (!first && view.changes.length === 0);
  const text = (field: Exclude<keyof Draft, 'authorLimitOn' | 'projects'>) => ({ value: draft[field], onChange: (event: { target: { value: string } }) => change({ [field]: event.target.value }), ...errorOf(field) });

  return (
    <div className={styles.columns}>
      <Card>
        <section className={styles.section} aria-labelledby="agreement-response">
          <h2 className={styles.sectionTitle} id="agreement-response">Response</h2>
          <div className={styles.fields}>
            <TextField label="Response target" suffix="working hours" inputMode="decimal" hint={`More than 0, at most ${range.responseTargetMinutes.max / 60}.`} {...text('responseTargetMinutes')} />
            <TextField label="Escalation buffer" suffix="working hours" inputMode="decimal" hint={`After a missed target. At most one week: ${range.escalationBufferMinutes.max / 60}.`} {...text('escalationBufferMinutes')} />
            <TextField label="Reminder cap per person" suffix="a day" inputMode="numeric" hint={`${range.dailyReminderCap.min} to ${range.dailyReminderCap.max}.`} {...text('dailyReminderCap')} />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="agreement-plans">
          <h2 className={styles.sectionTitle} id="agreement-plans">Review plans</h2>
          <div className={styles.fields}>
            <TextField label="Sparring partner on at most" suffix="tickets at once" inputMode="numeric" hint={`${range.sparringTicketLimit.min} to ${range.sparringTicketLimit.max}.`} {...text('sparringTicketLimit')} />
            <TextField label="Suggest a sparring partner above" suffix="changed lines" inputMode="numeric" hint={`${range.sparringHintLines.min} to ${new Intl.NumberFormat('en').format(range.sparringHintLines.max)}.`} {...text('sparringHintLines')} />
          </div>
        </section>

        <section className={styles.section} aria-labelledby="agreement-load">
          <h2 className={styles.sectionTitle} id="agreement-load">Load</h2>
          <div className={styles.fields}>
            <TextField label="Open reviews per person, at most" inputMode="numeric" hint={`Up to ${range.openReviewLimit.max}.`} {...text('openReviewLimit')} />
            <div className={styles.optional}>
              <Checkbox label="Limit open MRs awaiting review per author" checked={draft.authorLimitOn} onChange={(event) => change({ authorLimitOn: event.target.checked, authorOpenMrLimit: event.target.checked && draft.authorOpenMrLimit === '' ? '5' : draft.authorOpenMrLimit })} />
              {draft.authorLimitOn && (
                <TextField label="Open MRs per author, at most" inputMode="numeric" hint={`${range.authorOpenMrLimit.min} to ${range.authorOpenMrLimit.max}. A prompt, not a block. Untested on agentic teams.`} {...text('authorOpenMrLimit')} />
              )}
            </div>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="agreement-times">
          <h2 className={styles.sectionTitle} id="agreement-times">Times, in Bern time</h2>
          <div className={styles.fields}>
            <TextField label="Daily digest at" type="time" {...text('digestTime')} />
            <TextField label="Pre-weekend check at" type="time" hint="On the last working day of the week." {...text('preWeekendCheckTime')} />
          </div>
        </section>

        {view.projects.length > 0 && (
          <section className={styles.section} aria-labelledby="agreement-projects">
            <h2 className={styles.sectionTitle} id="agreement-projects">Per project</h2>
            <Stack gap={3}>
              <p className={styles.note}>A project can have its own response target, for example a slower one for an archive. Leave it empty to use the team target.</p>
              {refusal?.field === 'projectResponseTargets' && <p className={styles.note} role="alert">{refusal.message}</p>}
              <div className={styles.fields}>
                {view.projects.map((project) => (
                  <TextField
                    key={project.id}
                    label={`${project.name}: response target`}
                    suffix="working hours"
                    inputMode="decimal"
                    placeholder={`Team target: ${draft.responseTargetMinutes}`}
                    value={draft.projects[project.id] ?? ''}
                    onChange={(event) => change({ projects: { ...draft.projects, [project.id]: event.target.value } })}
                  />
                ))}
              </div>
            </Stack>
          </section>
        )}

        <section className={styles.section}>
          <WhoReviews />
        </section>
      </Card>

      <div className={styles.aside}>
        <Card aria-label="Preview">
          <CardHeader title="Preview against the last 30 days" />
          <Preview preview={view.preview} current={view.current} />
          <div className={styles.previewFoot}>
            {!first && (
              <div>
                <h3 className={styles.subheading}>Changes in this draft</h3>
                {view.changes.length > 0 ? (
                  <ul className={styles.changes} aria-label="Changes in this draft">
                    {view.changes.map((c) => <li key={`${c.field}${c.projectName ?? ''}`}>{changeWords(c)}</li>)}
                  </ul>
                ) : (
                  <p className={styles.note}>None yet. Change a value to start a draft.</p>
                )}
              </div>
            )}
            {refusal && !refusal.field && <Banner tone="danger">{refusal.message}</Banner>}
            {note && <p className={styles.note} role="status">{note}</p>}
            <Stack gap={2}>
              <Button variant="primary" fullWidth aria-disabled={blocked || undefined} busy={busy} onClick={() => { if (!blocked) setConfirm(true); }}>
                {first ? 'Publish the first version…' : 'Publish…'}
              </Button>
              {hasDraft && view.draft !== null && <Button fullWidth onClick={() => void discard()}>Discard the draft</Button>}
            </Stack>
            <p className={styles.saving} aria-live="polite">{saving ? 'Saving the draft…' : view.draft ? 'Draft saved. Only you see it until it is published.' : ''}</p>
          </div>
        </Card>
      </div>

      <Sheet
        open={confirm}
        onClose={() => setConfirm(false)}
        title={first ? 'Publish the working agreement' : `Publish version ${(view.current?.version ?? 0) + 1}`}
        footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" busy={busy} onClick={() => void publish()}>Publish</Button></>}
      >
        <Stack gap={3}>
          {first ? (
            <p>This is the team&apos;s first working agreement.</p>
          ) : (
            <ul className={styles.changes} aria-label="What changes">
              {view.changes.map((c) => <li key={`${c.field}${c.projectName ?? ''}`}>{changeWords(c)}</li>)}
            </ul>
          )}
          <p>
            The new agreement applies to reviews requested from now. {view.memberCount === 1 ? 'The one member reads' : `All ${view.memberCount} members read`} it here; Balto does not notify them about it yet.
          </p>
        </Stack>
      </Sheet>
    </div>
  );
}

function Preview({ preview, current }: { preview: Schemas['AgreementPreview']; current: View['current'] }) {
  if (preview.nobodyEligible) {
    return <Banner tone="danger" title="This cannot be published">{preview.nobodyEligible}</Banner>;
  }
  if (!preview.enoughHistory || preview.shareMet === null || preview.remindersPerDay === null) {
    return (
      <p className={styles.note}>
        Not enough history for a preview yet: {preview.reviews} {preview.reviews === 1 ? 'review' : 'reviews'} in the last 30 days.
      </p>
    );
  }
  return (
    <div>
      <div className={styles.figure}>
        <span className={styles.figureValue}>{percent(preview.shareMet)}</span>
        <span className={styles.figureText}>of {preview.reviews} reviews would have met this target.</span>
        <div className={styles.meter} aria-hidden="true">
          <span className={styles.meterBar} style={{ width: percent(preview.shareMet) }} />
          {preview.shareMetNow !== null && <span className={styles.meterNow} style={{ left: percent(preview.shareMetNow) }} />}
        </div>
        {preview.shareMetNow !== null && current && (
          <span className={styles.figureNow}>Now: {percent(preview.shareMetNow)} with {hours(current.values.responseTargetMinutes)}.</span>
        )}
      </div>
      <div className={styles.figure}>
        <span className={styles.figureText}>{remindersSentence(preview.remindersPerDay)}</span>
        {preview.remindersPerDayNow !== null && <span className={styles.figureNow}>Now: {remindersWords(preview.remindersPerDayNow)}.</span>}
      </div>
    </div>
  );
}

function HistorySheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const [versions, setVersions] = useState<Schemas['AgreementVersion'][]>();
  const [failure, setFailure] = useState<string>();
  useEffect(() => {
    if (!open) return;
    setFailure(undefined);
    api.get<Schemas['AgreementHistory']>('/agreement/history').then((h) => setVersions(h.versions), (caught) => setFailure(messageOf(caught)));
  }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title="History of the agreement" footer={<Button onClick={onClose}>Close</Button>}>
      {failure ? <Banner tone="danger">{failure}</Banner> : !versions ? <Skeleton lines={3} /> : (
        <div>
          {versions.map((v) => (
            <section key={v.version} className={styles.version}>
              <h3 className={styles.versionHead}>Version {v.version}</h3>
              <p className={styles.versionMeta}>Published {formatDay(v.publishedAt, true)} by {v.publishedBy}</p>
              {v.changes.length > 0 ? (
                <ul className={styles.changes}>{v.changes.map((c) => <li key={`${c.field}${c.projectName ?? ''}`}>{changeWords(c)}</li>)}</ul>
              ) : (
                <p className={styles.note}>The first version.</p>
              )}
            </section>
          ))}
        </div>
      )}
    </Sheet>
  );
}
