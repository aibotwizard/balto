import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Checkbox, CodeField, Form, Select, TextField } from './fields';

describe('foundations 7.1 Field', () => {
  it('TextField: the label is visible and names the input', () => {
    render(<TextField label="Corporate email" type="email" />);
    const input = screen.getByLabelText('Corporate email');
    expect(input).toHaveAttribute('type', 'email');
    expect(screen.getByText('Corporate email')).toBeVisible();
    expect(input).not.toHaveAttribute('aria-invalid');
    expect(input).not.toHaveAttribute('aria-describedby');
  });

  it('TextField: the error is tied to the input and announced', () => {
    render(<TextField label="Team name" hint="Shown on the invite." error="Enter a name for the team." />);
    const input = screen.getByLabelText('Team name');
    const error = screen.getByRole('alert');
    expect(error).toHaveTextContent('Enter a name for the team.');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Shown on the invite. Enter a name for the team.');
    expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(error.id);
  });

  it('TextField: the hint describes the input when there is no error', () => {
    render(<TextField label="Corporate email" hint="We email you a six-digit code." />);
    expect(screen.getByLabelText('Corporate email')).toHaveAccessibleDescription('We email you a six-digit code.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('TextField: passes typing through', async () => {
    const onChange = vi.fn();
    render(<TextField label="Name" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Teo');
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('Name')).toHaveValue('Teo');
  });

  function Code({ onComplete, length }: { onComplete?: (code: string) => void; length?: number }) {
    const [value, setValue] = useState('');
    return <CodeField label="Sign-in code" value={value} onChange={setValue} onComplete={onComplete} length={length} />;
  }

  it('CodeField: one numeric field that the phone can fill from the message', () => {
    render(<Code />);
    const input = screen.getByLabelText('Sign-in code');
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input).toHaveAttribute('autocomplete', 'one-time-code');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
  });

  it('CodeField: keeps digits only', async () => {
    render(<Code />);
    const input = screen.getByLabelText('Sign-in code');
    await userEvent.type(input, '1a2-b3');
    expect(input).toHaveValue('123');
  });

  it('CodeField: accepts a paste with spaces and stops at six digits', async () => {
    const onComplete = vi.fn();
    render(<Code onComplete={onComplete} />);
    const input = screen.getByLabelText('Sign-in code');
    await userEvent.click(input);
    await userEvent.paste(' 123 456 789');
    expect(input).toHaveValue('123456');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('123456');
  });

  it('CodeField: reports the full code once, when the last digit is typed', async () => {
    const onComplete = vi.fn();
    render(<Code onComplete={onComplete} length={4} />);
    const input = screen.getByLabelText('Sign-in code');
    await userEvent.type(input, '123');
    expect(onComplete).not.toHaveBeenCalled();
    await userEvent.type(input, '45');
    expect(input).toHaveValue('1234');
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith('1234');
  });

  it('CodeField: the error is tied to the input and announced', () => {
    render(<CodeField label="Sign-in code" value="123456" onChange={() => undefined} error="That code is not right." />);
    expect(screen.getByRole('alert')).toHaveTextContent('That code is not right.');
    expect(screen.getByLabelText('Sign-in code')).toHaveAccessibleDescription('That code is not right.');
    expect(screen.getByLabelText('Sign-in code')).toHaveAttribute('aria-invalid', 'true');
  });

  it('Select: label, hint, error and choice', async () => {
    const onChange = vi.fn();
    render(
      <Select label="Role" hint="Admins can change the team setup." error="Choose a role." onChange={onChange} defaultValue="">
        <option value="">Choose</option>
        <option value="member">Member</option>
        <option value="admin">Admin</option>
      </Select>,
    );
    const select = screen.getByLabelText('Role');
    expect(select).toHaveAccessibleDescription('Admins can change the team setup. Choose a role.');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    await userEvent.selectOptions(select, 'admin');
    expect(select).toHaveValue('admin');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('Checkbox: the label toggles it', async () => {
    const onChange = vi.fn();
    render(<Checkbox label="Remind me during working hours only" onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Remind me during working hours only' });
    expect(box).not.toBeChecked();
    await userEvent.click(screen.getByText('Remind me during working hours only'));
    expect(box).toBeChecked();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('Form: submits its fields', async () => {
    const onSubmit = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    render(
      <Form onSubmit={onSubmit} aria-label="Sign in">
        <TextField label="Email" />
        <button type="submit">Send</button>
      </Form>,
    );
    expect(screen.getByRole('form', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('foundations 7.1: radio group', () => {
  it('is one question with a legend, and reports the chosen value', async () => {
    const { RadioGroup } = await import('./fields');
    const { render, screen } = await import('@testing-library/react');
    const userEvent = (await import('@testing-library/user-event')).default;
    const chosen: string[] = [];
    render(<RadioGroup label="Your availability" name="a" value="available" onChange={(v) => chosen.push(v)} options={[{ value: 'available', label: 'Available' }, { value: 'at_capacity', label: 'At capacity', hint: 'No new reviews.' }]} />);
    expect(screen.getByRole('group', { name: 'Your availability' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Available' })).toBeChecked();
    const capacity = screen.getByRole('radio', { name: /At capacity/ });
    expect(capacity).toHaveAccessibleDescription('No new reviews.');
    await userEvent.click(capacity);
    expect(chosen).toEqual(['at_capacity']);
  });
});
