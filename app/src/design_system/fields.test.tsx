import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Checkbox, Form, Select, TextField } from './fields';

describe('foundations 7.1 Field', () => {
  it('TextField: the label is visible and names the input', () => {
    render(<TextField label="GitLab address" type="url" />);
    const input = screen.getByLabelText('GitLab address');
    expect(input).toHaveAttribute('type', 'url');
    expect(screen.getByText('GitLab address')).toBeVisible();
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
    render(<TextField label="GitLab address" hint="The address your team opens GitLab at." />);
    expect(screen.getByLabelText('GitLab address')).toHaveAccessibleDescription('The address your team opens GitLab at.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('TextField: passes typing through', async () => {
    const onChange = vi.fn();
    render(<TextField label="Name" onChange={onChange} />);
    await userEvent.type(screen.getByLabelText('Name'), 'Teo');
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(screen.getByLabelText('Name')).toHaveValue('Teo');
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
      <Form onSubmit={onSubmit} aria-label="Join">
        <TextField label="Name" />
        <button type="submit">Send</button>
      </Form>,
    );
    expect(screen.getByRole('form', { name: 'Join' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Name'), 'Ana{Enter}');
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
