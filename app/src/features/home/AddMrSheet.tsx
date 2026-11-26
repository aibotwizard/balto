// UC-26 steps 1 to 3: add an MR by its GitLab address, with its title, Jira key and author if known.
// The API checks the address and decides everything; this sheet only collects and shows.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Banner, Button, ButtonLink, Checkbox, Form, Select, Sheet, Stack, TextField } from '../../design_system';
import { ApiError, api, messageOf, type Schemas } from '../../platform/api';
import { useLive } from '../../platform/live';
import { useMember } from '../../platform/session';

export type AddMrSheetProps = { open: boolean; onClose(): void };

export function AddMrSheet({ open, onClose }: AddMrSheetProps) {
  const { member } = useMember();
  const navigate = useNavigate();
  const members = useLive<Schemas['MemberList']>('/members');
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [jiraKey, setJiraKey] = useState('');
  const [authorId, setAuthorId] = useState(member.id);
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();
  const [failure, setFailure] = useState<string>();

  const close = () => {
    setUrl('');
    setTitle('');
    setJiraKey('');
    setAuthorId(member.id);
    setDraft(false);
    setError(undefined);
    setFailure(undefined);
    onClose();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    setFailure(undefined);
    try {
      const body: Schemas['MrByHand'] = { url: url.trim(), draft };
      if (title.trim()) body.title = title.trim();
      if (jiraKey.trim()) body.jiraKey = jiraKey.trim();
      if (authorId !== member.id) body.authorId = authorId;
      const added = await api.post<Schemas['MrAdded']>('/merge-requests', body);
      close();
      // UC-26 E3: an MR Balto already follows opens its card as well.
      navigate(`/mr/${added.mergeRequest.summary.id}`);
    } catch (caught) {
      if (caught instanceof ApiError && caught.field) setError(caught);
      else setFailure(messageOf(caught));
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (field: string) => (error?.field === field ? { error: error.message } : {});
  const active = members.data?.members.filter((m) => m.status === 'active') ?? [];

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Add a merge request"
      footer={
        <>
          <Button variant="quiet" onClick={close}>Cancel</Button>
          <Button type="submit" form="add-mr" variant="primary" busy={busy}>Add</Button>
        </>
      }
    >
      <Form id="add-mr" onSubmit={submit}>
        <Stack gap={3}>
          {failure && <Banner tone="danger">{failure}</Banner>}
          {error?.code === 'project_not_tracked' && (
            <Banner tone="warn" title="Project not tracked">
              {error.message} <ButtonLink to="/projects" size="sm" variant="secondary">Add the project</ButtonLink>
            </Banner>
          )}
          <TextField
            label="Merge request address in GitLab"
            name="mrUrl"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setError(undefined); }}
            placeholder="https://gitlab.company.com/group/project/-/merge_requests/12"
            required
            {...(error?.code === 'project_not_tracked' ? {} : fieldError('url'))}
          />
          <TextField label="Title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} hint="Optional. Without it the merge request shows as its project and number." />
          <TextField label="Jira key" name="jiraKey" value={jiraKey} onChange={(e) => setJiraKey(e.target.value)} placeholder="PAY-123" hint="Optional" {...fieldError('jiraKey')} />
          <Select label="Author" name="authorId" value={authorId} onChange={(e) => setAuthorId(e.target.value)} {...fieldError('authorId')}>
            {active.map((m) => (
              <option key={m.id} value={m.id}>{m.id === member.id ? `${m.firstName} ${m.lastName} (you)` : `${m.firstName} ${m.lastName}`}</option>
            ))}
          </Select>
          <Checkbox label="Still a draft" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
          <p>You record its steps on its card as it moves in GitLab. If a teammate runs the Balto extension, it reads the merge request and takes over.</p>
        </Stack>
      </Form>
    </Sheet>
  );
}
