import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Sheet } from './Sheet';

function Example({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  const close = () => {
    onClose?.();
    setOpen(false);
  };
  return (
    <>
      <button onClick={() => setOpen(true)}>Open</button>
      <Sheet
        open={open}
        onClose={close}
        title="Remove Ben from the team?"
        footer={
          <>
            <button onClick={close}>Remove Ben</button>
            <button onClick={close}>Cancel</button>
          </>
        }
      >
        <p>Ben will be told by email.</p>
      </Sheet>
    </>
  );
}

describe('foundations 7.8 Sheet', () => {
  it('is closed at first: no content, and the dialog is not open', () => {
    const { container } = render(<Example />);
    expect(screen.queryByText('Ben will be told by email.')).not.toBeInTheDocument();
    expect(container.querySelector('dialog')).not.toHaveAttribute('open');
  });

  it('opens as a dialog named by its title, with content and footer', async () => {
    const { container } = render(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    const dialog = container.querySelector('dialog');
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAccessibleName('Remove Ben from the team?');
    expect(screen.getByRole('heading', { name: 'Remove Ben from the team?' })).toBeInTheDocument();
    expect(screen.getByText('Ben will be told by email.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  it('uses the modal dialog of the browser where there is one', () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    });
    const close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    });
    const proto = HTMLDialogElement.prototype as { showModal?: unknown; close?: unknown };
    const before = { showModal: proto.showModal, close: proto.close };
    proto.showModal = showModal;
    proto.close = close;
    try {
      const { rerender } = render(
        <Sheet open onClose={() => undefined} title="Title">
          Content
        </Sheet>,
      );
      expect(showModal).toHaveBeenCalledTimes(1);
      rerender(
        <Sheet open={false} onClose={() => undefined} title="Title">
          Content
        </Sheet>,
      );
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      proto.showModal = before.showModal;
      proto.close = before.close;
    }
  });

  it('Escape closes it', async () => {
    const onClose = vi.fn();
    const { container } = render(<Example onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    screen.getByRole('button', { name: 'Cancel' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog')).not.toHaveAttribute('open');
    expect(screen.queryByText('Ben will be told by email.')).not.toBeInTheDocument();
  });

  it("the browser's own cancel asks to close and does not close behind the parent's back", async () => {
    const onClose = vi.fn();
    const { container } = render(
      <Sheet open onClose={onClose} title="Title">
        Content
      </Sheet>,
    );
    const dialog = container.querySelector('dialog') as HTMLDialogElement;
    const notPrevented = fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(notPrevented).toBe(false);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a press on the scrim closes it, a press inside does not', async () => {
    const onClose = vi.fn();
    const { container } = render(<Example onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await userEvent.click(screen.getByText('Ben will be told by email.'));
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(container.querySelector('dialog') as HTMLDialogElement);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(container.querySelector('dialog')).not.toHaveAttribute('open');
  });

  it('a footer button closes it through the parent', async () => {
    const { container } = render(<Example />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(container.querySelector('dialog')).not.toHaveAttribute('open');
  });
});
