import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import * as designSystem from './index';

const { Gallery } = designSystem;

describe('T0.14 gallery', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  it('renders every component section', () => {
    render(
      <MemoryRouter initialEntries={['/_gallery']}>
        <Gallery />
      </MemoryRouter>,
    );
    for (const name of [
      'Button', 'Fields', 'Chip', 'Clock chip', 'Holder chip', 'Last seen', 'Avatar', 'MR row', 'Timeline',
      'Banner', 'Sheet', 'Tabs', 'Card and list', 'Stat tile', 'Empty state, skeleton and spinner',
    ]) {
      expect(screen.getByRole('region', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('heading', { level: 1, name: 'Design system' })).toBeInTheDocument();
  });

  it('offers no way to approve or merge, and no ranking of people', () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/_gallery']}>
        <Gallery />
      </MemoryRouter>,
    );
    expect(within(container).queryByRole('button', { name: /approve|merge/i })).not.toBeInTheDocument();
    expect(container).not.toHaveTextContent(/leaderboard|ranking/i);
  });

  it('switches the theme on the html element', async () => {
    render(
      <MemoryRouter initialEntries={['/_gallery']}>
        <Gallery />
      </MemoryRouter>,
    );
    await userEvent.selectOptions(screen.getByLabelText('Theme'), 'dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    await userEvent.selectOptions(screen.getByLabelText('Theme'), 'system');
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});

describe('design system index', () => {
  it('exports the agreed names', () => {
    for (const name of [
      'Button', 'ButtonLink', 'TextField', 'CodeField', 'Select', 'Checkbox', 'Chip', 'ClockChip', 'HolderChip',
      'LastSeen', 'Avatar', 'MrRow', 'Timeline', 'Sheet', 'Banner', 'Card', 'CardHeader', 'List', 'ListItem',
      'PageHeader', 'EmptyState', 'Skeleton', 'Spinner', 'Stack', 'Inline', 'Tabs', 'StatTile', 'Form',
      'formatWorkingMinutes', 'formatRelative', 'stateLabel', 'Gallery',
    ]) {
      expect(designSystem, name).toHaveProperty(name);
    }
  });
});
