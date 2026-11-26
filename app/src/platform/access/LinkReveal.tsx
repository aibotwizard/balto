// A link to copy: the team link after creating a team or in Settings, a device link in Settings.
import { useState } from 'react';
import { Button, Stack, TextField } from '../../design_system';

export function LinkReveal({ label, url, hint }: { label: string; url: string; hint?: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setFailed(false);
    } catch {
      setCopied(false);
      setFailed(true);
    }
  };
  return (
    <Stack gap={2}>
      <TextField label={label} readOnly value={url} onFocus={(e) => e.target.select()} {...(hint ? { hint } : {})} />
      <Button type="button" variant="secondary" onClick={() => void copy()}>
        {copied ? 'Copied' : 'Copy'}
      </Button>
      {failed && <p role="status">This browser did not allow copying. Select the link and copy it yourself.</p>}
    </Stack>
  );
}
