import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Button, ButtonAnchor, ButtonLink } from './Button';

describe('foundations 7.1 Button', () => {
  it('calls onClick when pressed', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Nudge</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Nudge' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('busy: shows progress, is marked busy, keeps focus and ignores presses', async () => {
    const onClick = vi.fn();
    render(
      <Button busy onClick={onClick}>
        Send me the code
      </Button>,
    );
    const button = screen.getByRole('button', { name: /Send me the code/ });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(screen.getByRole('img', { name: 'In progress' })).toBeInTheDocument();
    button.focus();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('busy: a submit button does not send its form again', async () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" busy>
          Save
        </Button>
      </form>,
    );
    await userEvent.click(screen.getByRole('button', { name: /Save/ }));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('is not busy by default and submits its form', async () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" variant="primary">
          Save
        </Button>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).not.toHaveAttribute('aria-busy');
    await userEvent.click(button);
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('disabled: cannot be pressed', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Nudge
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Nudge' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('gives each variant its own look', () => {
    render(
      <>
        <Button variant="primary">A</Button>
        <Button>B</Button>
        <Button variant="quiet">C</Button>
        <Button variant="danger">D</Button>
      </>,
    );
    const names = ['A', 'B', 'C', 'D'].map((name) => screen.getByRole('button', { name }).className);
    expect(new Set(names).size).toBe(4);
  });

  it('ButtonLink is a router link with the look of a button', () => {
    render(
      <MemoryRouter>
        <ButtonLink to="/projects" variant="primary">
          Projects
        </ButtonLink>
        <Button variant="primary">Same look</Button>
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: 'Projects' });
    expect(link).toHaveAttribute('href', '/projects');
    expect(link.className).toBe(screen.getByRole('button', { name: 'Same look' }).className);
  });

  it('ButtonAnchor opens an outside address in a new tab, and a download stays in this tab under its own name', () => {
    render(
      <>
        <ButtonAnchor href="https://gitlab.example/mr/1">Review in GitLab</ButtonAnchor>
        <ButtonAnchor href="/downloads/file.zip" download label="Download the file">
          Download
        </ButtonAnchor>
      </>,
    );
    expect(screen.getByRole('link', { name: 'Review in GitLab' })).toHaveAttribute('target', '_blank');
    const download = screen.getByRole('link', { name: 'Download the file' });
    expect(download).toHaveAttribute('download');
    expect(download).not.toHaveAttribute('target');
  });
});
