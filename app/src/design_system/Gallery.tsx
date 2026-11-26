/* Every component in its main states, for screenshot review at /_gallery.
   The data here is made up for the page and is not a fixture of the product. */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Avatar, HolderMark } from './Avatar';
import { Banner } from './Banner';
import { Button, ButtonLink } from './Button';
import { Chip } from './Chip';
import { ClockChip } from './ClockChip';
import { Checkbox, CodeField, Form, Select, TextField } from './fields';
import { HolderChip } from './HolderChip';
import { IconCheck, IconExternal, IconLock, IconPlus } from './icons';
import { LastSeen } from './LastSeen';
import { Card, CardHeader, EmptyState, Inline, List, ListItem, PageHeader, Skeleton, Stack, StatTile } from './layout';
import { MrRow } from './MrRow';
import { Sheet } from './Sheet';
import { Spinner } from './Spinner';
import { Tabs } from './Tabs';
import { Timeline } from './Timeline';
import styles from './Gallery.module.css';

type Theme = 'system' | 'light' | 'dark';

function setTheme(theme: Theme) {
  if (theme === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title} data-gallery-section={title}>
      <h2 className={styles.sectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

const NOW = new Date('2026-11-20T15:00:00Z');
const minutesAgo = (mins: number) => new Date(NOW.getTime() - mins * 60_000).toISOString();

export function Gallery() {
  const [code, setCode] = useState('1234');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [theme, setThemeState] = useState<Theme>('system');

  return (
    <div className={styles.gallery}>
      <PageHeader
        title="Design system"
        subtitle="Every component in its main states."
        actions={
          <Select
            label="Theme"
            value={theme}
            onChange={(event) => {
              const next = event.target.value as Theme;
              setThemeState(next);
              setTheme(next);
            }}
          >
            <option value="system">System</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </Select>
        }
      />

      <Section title="Button">
        <Inline>
          <Button variant="primary">Review in GitLab</Button>
          <Button>Nudge</Button>
          <Button variant="quiet">Cancel</Button>
          <Button variant="danger">Remove member</Button>
        </Inline>
        <Inline>
          <Button variant="primary" size="sm">
            <IconPlus size={16} />
            New project
          </Button>
          <Button size="sm">Small</Button>
          <Button variant="primary" busy>
            Sending
          </Button>
          <Button disabled>Disabled</Button>
          <ButtonLink to="/_gallery" variant="secondary">
            A link <IconExternal size={16} />
          </ButtonLink>
        </Inline>
        <div className={styles.narrow}>
          <Button variant="primary" fullWidth>
            Send me the code
          </Button>
        </div>
      </Section>

      <Section title="Fields">
        <Form onSubmit={(event) => event.preventDefault()}>
          <TextField label="Corporate email" type="email" placeholder="teo@company.com" hint="We email you a six-digit code. Balto has no passwords." />
          <TextField label="Team name" defaultValue="" error="Enter a name for the team." />
          <CodeField label="Sign-in code" value={code} onChange={setCode} hint="The code expires after 15 minutes." />
          <CodeField label="Sign-in code, wrong" value="123456" onChange={() => undefined} error="That code is not right. Check the email and try again." />
          <Select label="Role" hint="Admins can change the team setup." defaultValue="member">
            <option value="member">Member</option>
            <option value="admin">Admin</option>
          </Select>
          <Checkbox label="Remind me during working hours only" defaultChecked />
          <Checkbox label="Disabled" disabled />
        </Form>
      </Section>

      <Section title="Chip">
        <Inline>
          <Chip>Draft</Chip>
          <Chip tone="info">Round 2</Chip>
          <Chip tone="ok" icon={<IconCheck />}>
            Connected
          </Chip>
          <Chip tone="warn">At capacity</Chip>
          <Chip tone="danger">Past target</Chip>
          <Chip tone="info" icon={<IconLock />}>
            Only you see this
          </Chip>
        </Inline>
      </Section>

      <Section title="Clock chip">
        <Inline>
          <ClockChip minutesLeft={200} targetMinutes={240} />
          <ClockChip minutesLeft={110} targetMinutes={240} />
          <ClockChip minutesLeft={-75} targetMinutes={240} />
          <ClockChip minutesLeft={95} state="committed" label="Ana: by 15:00" />
          <ClockChip minutesLeft={95} paused label="Paused: Ana is back Mon" />
          <ClockChip minutesLeft={95} state="held" label="Reminder held: last seen 2 h ago" />
          <ClockChip minutesLeft={null} label="Draft" />
        </Inline>
      </Section>

      <Section title="Holder chip">
        <Inline gap={4}>
          <HolderChip holder={{ kind: 'reviewers', names: ['Ana'], ids: ['m-ana'] }} />
          <HolderChip holder={{ kind: 'reviewers', names: ['Ana', 'Ben'], ids: ['m-ana', 'm-ben'] }} />
          <HolderChip holder={{ kind: 'author', names: ['Teo'], ids: ['m-teo'] }} you />
          <HolderChip holder={{ kind: 'automation', names: [] }} />
          <HolderChip holder={{ kind: 'nobody', names: [] }} />
          <HolderChip holder={{ kind: 'none', names: [] }} />
        </Inline>
      </Section>

      <Section title="Last seen">
        <Inline gap={4}>
          <LastSeen at={minutesAgo(4)} by="Sam" now={NOW} />
          <LastSeen at={minutesAgo(40)} now={NOW} />
          <LastSeen at={minutesAgo(60 * 49)} now={NOW} />
          <LastSeen at={null} now={NOW} />
        </Inline>
      </Section>

      <Section title="Avatar">
        <Inline>
          {['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, index) => (
            <Avatar key={id} id={id} name={['Ana Ruiz', 'Ben Okafor', 'Sam Lee', 'Teo Marin', 'Ida Holm', 'Noor Ali', 'Kai'][index] ?? id} size="md" />
          ))}
          <Avatar id="a" name="Ana Ruiz" />
          <HolderMark kind="automation" size="md" />
          <HolderMark kind="nobody" size="md" />
        </Inline>
      </Section>

      <Section title="MR row">
        <List>
          <MrRow
            to="/_gallery"
            reference="!131"
            title="Retry failed webhooks"
            project="payments-api"
            author="Sam"
            holder={{ kind: 'reviewers', names: ['Ana'], ids: ['m-ana'] }}
            status="Waiting for review"
            heldMinutes={35}
            lastSeenAt={minutesAgo(40)}
            pipeline="success"
            changedLines={96}
            jiraKey="PAY-123"
            now={NOW}
            trailing={<ClockChip minutesLeft={110} targetMinutes={240} />}
          />
          <MrRow
            to="/_gallery"
            reference="!128"
            title="Split the ledger writer into a reader and a writer so that the nightly export no longer blocks postings"
            project="payments-api"
            author="Teo"
            holder={{ kind: 'author', names: ['Teo'], ids: ['m-teo'] }}
            you
            status="With author"
            heldMinutes={130}
            lastSeenAt={minutesAgo(5)}
            pipeline="failed"
            changedLines={1204}
            agentAuthored
            now={NOW}
          />
          <MrRow
            to="/_gallery"
            reference="!140"
            title="Bump the HTTP client"
            project="payments-web"
            author="Ben"
            holder={{ kind: 'nobody', names: [] }}
            status="Needs reviewer"
            heldMinutes={4}
            lastSeenAt={minutesAgo(60 * 50)}
            pipeline="none"
            changedLines={12}
            now={NOW}
            trailing={<Button size="sm">Take it</Button>}
          />
          <MrRow
            to="/_gallery"
            reference="!141"
            title="Draft: new export format"
            project="infra-modules"
            author="Ana"
            holder={{ kind: 'automation', names: [] }}
            status="Automated checks"
            heldMinutes={null}
            lastSeenAt={null}
            pipeline="running"
            changedLines={null}
            draft
            now={NOW}
          />
        </List>
      </Section>

      <Section title="Timeline">
        <Card>
          <Timeline
            now={NOW}
            intervals={[
              { state: 'automated_checks', holderLabel: 'Pipeline', startedAt: minutesAgo(600), endedAt: minutesAgo(588), workingMinutes: 12, round: 0 },
              { state: 'with_author', holderLabel: 'Sam', startedAt: minutesAgo(588), endedAt: minutesAgo(523), workingMinutes: 65, round: 0 },
              { state: 'needs_reviewer', holderLabel: 'Nobody', startedAt: minutesAgo(523), endedAt: minutesAgo(519), workingMinutes: 4, round: 0 },
              { state: 'waiting_for_review', holderLabel: 'Ana', startedAt: minutesAgo(519), endedAt: minutesAgo(299), workingMinutes: 220, round: 1 },
              { state: 'with_author', holderLabel: 'Sam', startedAt: minutesAgo(299), endedAt: minutesAgo(35), workingMinutes: 50, round: 1 },
              { state: 'waiting_for_review', holderLabel: 'Ana', startedAt: minutesAgo(35), endedAt: null, workingMinutes: 35, round: 2 },
            ]}
          />
        </Card>
      </Section>

      <Section title="Banner">
        <Stack gap={2}>
          <Banner tone="info" action={<Button size="sm">Retry</Button>}>
            Offline. Showing what Balto knew at 10:42.
          </Banner>
          <Banner tone="warn" action={<Button size="sm">How to fix</Button>}>
            No browser has reported for 45 min. Reminders are on hold.
          </Banner>
          <Banner tone="danger" title="The extension cannot read GitLab 18.6">
            Some data is old.
          </Banner>
          <Banner tone="ok">Your browser is connected.</Banner>
        </Stack>
      </Section>

      <Section title="Sheet">
        <Inline>
          <Button onClick={() => setSheetOpen(true)}>Open a sheet</Button>
        </Inline>
        <Sheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          title="Remove Ben from the team?"
          footer={
            <>
              <Button variant="danger" onClick={() => setSheetOpen(false)}>
                Remove Ben
              </Button>
              <Button variant="quiet" onClick={() => setSheetOpen(false)}>
                Cancel
              </Button>
            </>
          }
        >
          <p>Ben will be told by email. His open reviews go back to "Needs reviewer".</p>
        </Sheet>
      </Section>

      <Section title="Tabs">
        <Tabs
          label="Gallery views"
          tabs={[
            { to: '/_gallery', label: 'Team', count: 12 },
            { to: '/_gallery/mine', label: 'Mine', count: 3 },
            { to: '/_gallery/slowest', label: 'Slowest' },
          ]}
        />
      </Section>

      <Section title="Card and list">
        <Card>
          <CardHeader title="Working hours" action={<Button size="sm">Edit</Button>} />
          <p>Monday to Friday, 09:00 to 17:30. All clocks count only these hours.</p>
        </Card>
        <Card flush>
          <CardHeader title="Projects" action={<Button size="sm" variant="quiet">Add</Button>} />
          <List card={false}>
            <ListItem to="/_gallery" trailing="6 members">
              payments-api
            </ListItem>
            <ListItem to="/_gallery" trailing="4 members">
              payments-web
            </ListItem>
            <ListItem leading={<Avatar id="m-ana" name="Ana Ruiz" size="md" />} trailing={<Chip tone="ok">Available</Chip>}>
              Ana Ruiz
            </ListItem>
          </List>
        </Card>
      </Section>

      <Section title="Stat tile">
        <div className={styles.tiles}>
          <StatTile label="Open MRs" value="14" sub="in 3 projects" />
          <StatTile label="Median first response" value="2 h 10 min" sub="of working time, with 92% of reviews within target" />
          <StatTile label="Needs reviewer" value="1" />
        </div>
      </Section>

      <Section title="Empty state, skeleton and spinner">
        <Card>
          <EmptyState title="Nothing is waiting on you" action={<Button>Open the team's list</Button>}>
            New reviews appear here when a teammate's browser reports them.
          </EmptyState>
        </Card>
        <Card flush>
          <Skeleton lines={4} />
        </Card>
        <Inline>
          <Spinner />
          <Spinner size={32} label="Loading the team" />
        </Inline>
      </Section>
    </div>
  );
}
