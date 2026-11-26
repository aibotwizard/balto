// A device link `/device/<teamId>#<secret>`, made under "Use on another device": the same member
// opens the team on this device. It works once, for 15 minutes.
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Banner, Button, Spinner } from '../../design_system';
import { ApiError, anonymous, messageOf, type Schemas } from '../api';
import { useSession } from '../session';
import { AccessLayout } from './AccessLayout';
import { LinkProblem } from './JoinTeam';
import { useLinkSecret } from './links';

export const DEVICE_LINK_INVALID = 'This link does not work any more. A device link works once, for 15 minutes: make a new one in Settings on a device that has the team.';

// A link works once, so it is sent once per page load, even when the screen is drawn twice.
const asked = new Map<string, Promise<Schemas['AccessGranted']>>();

function useDevice(teamId: string, secret: string) {
  const key = `${teamId}#${secret}`;
  let request = asked.get(key);
  if (!request) {
    request = anonymous.post<Schemas['AccessGranted']>('/device', { teamId, secret });
    asked.set(key, request);
  }
  return { request, retry: () => asked.delete(key) };
}

export function DeviceJoin() {
  const { teamId = '' } = useParams();
  const secret = useLinkSecret();
  if (!secret) return <LinkProblem title="This link is not complete">Open the link again from the message it came in, or paste it on the start page.</LinkProblem>;
  return <DeviceLinkUse teamId={teamId} secret={secret} />;
}

function DeviceLinkUse({ teamId, secret }: { teamId: string; secret: string }) {
  const { enter } = useSession();
  const navigate = useNavigate();
  const [attempt, setAttempt] = useState(0);
  const [outcome, setOutcome] = useState<{ status: 'invalid' } | { status: 'failed'; message: string }>();
  const { request, retry } = useDevice(teamId, secret);

  useEffect(() => {
    let current = true;
    request.then(
      (granted) => {
        if (!current) return;
        enter(granted, null);
        navigate('/queue', { replace: true });
      },
      (caught) => {
        if (!current) return;
        if (caught instanceof ApiError && caught.status === 404) setOutcome({ status: 'invalid' });
        else setOutcome({ status: 'failed', message: messageOf(caught) });
      },
    );
    return () => {
      current = false;
    };
  }, [request, enter, navigate, attempt]);

  if (outcome?.status === 'invalid') return <LinkProblem title="This link does not work">{DEVICE_LINK_INVALID}</LinkProblem>;
  return (
    <AccessLayout title="Opening your team on this device">
      {outcome?.status === 'failed' ? (
        <Banner
          tone="danger"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                retry();
                setOutcome(undefined);
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </Button>
          }
        >
          {outcome.message}
        </Banner>
      ) : (
        <Spinner />
      )}
    </AccessLayout>
  );
}
