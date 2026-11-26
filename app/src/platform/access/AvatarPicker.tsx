// Choose a picture for the member: preview it, or remove it. The picture is made small in the
// browser (avatar_image.ts) and sent as `{ mime, data }` by the screen that holds the picker.
import { useEffect, useId, useRef, useState } from 'react';
import { Avatar, Button, Inline } from '../../design_system';
import { AVATAR_ACCEPT, AvatarError, prepareAvatar, type AvatarUpload } from './avatar_image';
import styles from './AvatarPicker.module.css';

export type AvatarChoice = { upload: AvatarUpload; canvas?: HTMLCanvasElement };

export type AvatarPickerProps = {
  /** The member's name, for the initials shown without a picture. */
  name: string;
  /** Picks the tint of the initials. */
  id: string;
  /** The picture chosen here and not saved yet. */
  value: AvatarChoice | null;
  onChange(value: AvatarChoice | null): void;
  /** The picture Balto has already, in Settings. */
  currentUrl?: string | null;
  /** Takes the saved picture away. Without it, "Remove" only drops the picture chosen here. */
  onRemoveCurrent?(): void;
  busy?: boolean;
};

function Preview({ canvas }: { canvas: HTMLCanvasElement }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = ref.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(canvas, 0, 0);
  }, [canvas]);
  return <canvas ref={ref} className={styles.preview} width={canvas.width} height={canvas.height} aria-hidden="true" />;
}

export function AvatarPicker({ name, id, value, onChange, currentUrl, onRemoveCurrent, busy = false }: AvatarPickerProps) {
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [error, setError] = useState<string>();
  const [reading, setReading] = useState(false);

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    setReading(true);
    try {
      onChange(await prepareAvatar(file));
    } catch (caught) {
      setError(caught instanceof AvatarError ? caught.message : 'This picture cannot be used. Choose another one.');
    } finally {
      setReading(false);
      if (input.current) input.current.value = ''; // the same file can be chosen again
    }
  };

  const hasPicture = value !== null || Boolean(currentUrl);
  return (
    <div className={styles.picker}>
      <label className={styles.label} htmlFor={inputId}>
        Picture <span className={styles.optional}>(optional)</span>
      </label>
      <div className={styles.row}>
        {value?.canvas ? <Preview canvas={value.canvas} /> : <Avatar name={name || '?'} id={id} size="lg" src={value ? null : currentUrl} />}
        <Inline gap={2}>
          <Button type="button" size="sm" variant="secondary" busy={reading || busy} onClick={() => input.current?.click()}>
            {hasPicture ? 'Choose another picture' : 'Choose a picture'}
          </Button>
          {hasPicture && (
            <Button
              type="button"
              size="sm"
              variant="quiet"
              disabled={busy}
              onClick={() => {
                setError(undefined);
                if (value) onChange(null);
                else onRemoveCurrent?.();
              }}
            >
              Remove
            </Button>
          )}
        </Inline>
      </div>
      <input
        ref={input}
        id={inputId}
        className={styles.file}
        type="file"
        accept={AVATAR_ACCEPT}
        tabIndex={-1}
        onChange={(event) => void choose(event.target.files?.[0])}
      />
      <span className={styles.hint}>PNG, JPEG or WebP. Balto makes it small and square.</span>
      {error && (
        <span className={styles.error} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
