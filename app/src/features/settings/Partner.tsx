// S4 General sparring partner (UC-22 A11): one standing partner for the member's tickets without a
// review plan. Whom the member can name, and the state of the request, come from the API.
import { useState, type FormEvent } from 'react';
import { Avatar, Banner, Button, Card, CardHeader, Chip, EmptyState, Form, Inline, List, ListItem, RadioGroup, Select, Sheet, Stack, Tabs, formatDay } from '../../design_system';
import { api, messageOf, type Schemas } from '../../platform/api';
import { Screen } from '../../platform/Screen';
import { useLive } from '../../platform/live';
import { TABS } from './Settings';

type General = Schemas['GeneralPartner'];
type Partner = NonNullable<General['partner']>;

const first = (name: string): string => name.trim().split(/\s+/)[0] ?? name;

/** The state of the request in words, and whether the member should name someone else. */
function stateOf(partner: Partner): { chip: { tone: 'ok' | 'warn' | 'neutral'; text: string }; line: string } {
  const name = first(partner.name);
  if (partner.answer === 'accepted') {
    return {
      chip: { tone: 'ok', text: 'Accepted' },
      line: partner.offUntil ? `${name} is off until ${formatDay(partner.offUntil)}. The next developer stands in.` : `Sparring partner on ${partner.ticketCount} ${partner.ticketCount === 1 ? 'ticket' : 'tickets'}`,
    };
  }
  if (partner.answer === 'asked') return { chip: { tone: 'neutral', text: 'Asked' }, line: `Asked on ${formatDay(partner.askedAt)}. Until ${name} accepts, your MRs go to the next developer.` };
  if (partner.answer === 'declined') return { chip: { tone: 'warn', text: 'Declined' }, line: `${name} declined. Your MRs go to the next developer.` };
  return { chip: { tone: 'warn', text: 'Not available' }, line: `${name} can no longer be your partner. Your MRs go to the next developer.` };
}

export function Partner() {
  const live = useLive<General>('/general-partner');
  const [naming, setNaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [chosen, setChosen] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const send = async (body: Schemas['GeneralPartnerInput']) => {
    setBusy(true);
    setError(undefined);
    try {
      await api.put('/general-partner', body);
      await live.reload();
      setNaming(false);
      setRemoving(false);
    } catch (caught) {
      setError(messageOf(caught));
      setRemoving(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen live={live} title="Settings">
      {({ partner, onlyWithSparring, candidates }) => {
        const others = candidates.filter((c) => c.memberId !== partner?.memberId);
        const open = () => {
          setChosen(others[0]?.memberId ?? '');
          setError(undefined);
          setNaming(true);
        };
        const state = partner ? stateOf(partner) : undefined;
        const replace = partner !== null && (partner.answer === 'declined' || partner.answer === 'unavailable');
        const name = (id: string) => first(candidates.find((c) => c.memberId === id)?.name ?? '');
        return (
          <Stack gap={4}>
            <Tabs tabs={TABS} label="Settings" />
            {error && !naming && <Banner tone="danger">{error}</Banner>}
            <Card>
              <CardHeader title="General sparring partner" />
              <p>Your tickets without a review plan are reviewed by this person. A review plan for a ticket always wins.</p>
            </Card>

            {partner === null || state === undefined ? (
              candidates.length === 0 ? (
                // UC-22 E5
                <EmptyState title="Nobody else is allocated to your projects">A general sparring partner works in at least one of your projects.</EmptyState>
              ) : (
                <EmptyState title="No general sparring partner" action={<Button variant="primary" onClick={open}>Name a partner</Button>}>
                  Your tickets without a plan go to the next developer.
                </EmptyState>
              )
            ) : (
              <>
                <List>
                  <ListItem leading={<Avatar name={partner.name} id={partner.memberId} size="md" />}>
                    <Inline gap={2}>
                      <strong>{partner.name}</strong>
                      <Chip tone={state.chip.tone}>{state.chip.text}</Chip>
                    </Inline>
                    <div>{state.line}</div>
                    <Inline gap={2} style={{ marginTop: 'var(--space-2)' }}>
                      {others.length > 0 && <Button size="sm" variant={replace ? 'primary' : 'secondary'} onClick={open}>{replace ? 'Name someone else' : 'Change'}</Button>}
                      <Button size="sm" variant="secondary" onClick={() => setRemoving(true)}>Remove</Button>
                    </Inline>
                  </ListItem>
                </List>
                <Card>
                  <RadioGroup
                    label="Use for"
                    name="generalScope"
                    value={onlyWithSparring ? 'sparring' : 'all'}
                    onChange={(value) => void send({ memberId: partner.memberId, onlyWithSparring: value === 'sparring' })}
                    options={[
                      { value: 'all', label: 'All my tickets without a plan' },
                      { value: 'sparring', label: 'Only tickets where I choose Sparring', hint: 'Bug fixes go to the next developer.' },
                    ]}
                  />
                </Card>
              </>
            )}

            <Sheet
              open={naming}
              onClose={() => setNaming(false)}
              title={partner ? 'Change your general sparring partner' : 'Name a general sparring partner'}
              footer={
                <>
                  <Button variant="quiet" onClick={() => setNaming(false)}>Cancel</Button>
                  <Button type="submit" form="general-partner" variant="primary" busy={busy} disabled={!chosen}>{chosen ? `Ask ${name(chosen)}` : 'Ask'}</Button>
                </>
              }
            >
              <Form id="general-partner" onSubmit={(event: FormEvent) => { event.preventDefault(); void send({ memberId: chosen, onlyWithSparring }); }}>
                <Stack gap={3}>
                  {error && <Banner tone="danger">{error}</Banner>}
                  <Select label="Partner" name="partnerId" value={chosen} onChange={(e) => setChosen(e.target.value)} hint="Everyone who shares a project with you.">
                    {others.map((c) => <option key={c.memberId} value={c.memberId}>{c.name}</option>)}
                  </Select>
                  {chosen && <p>{name(chosen)} gets one request under Review plans and accepts once. It applies to MRs not yet under review.</p>}
                </Stack>
              </Form>
            </Sheet>

            <Sheet
              open={removing}
              onClose={() => setRemoving(false)}
              title="Remove your general sparring partner?"
              footer={
                <>
                  <Button variant="quiet" onClick={() => setRemoving(false)}>Cancel</Button>
                  <Button variant="danger" busy={busy} onClick={() => void send({ memberId: null })}>Remove</Button>
                </>
              }
            >
              <p>Your tickets without a review plan go to the next developer. MRs already under review keep their reviewer.</p>
            </Sheet>
          </Stack>
        );
      }}
    </Screen>
  );
}
