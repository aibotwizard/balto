import { render, screen, within } from '@testing-library/react';
import { DataTable } from './DataTable';
import { TextField } from './fields';
import { CardHeader, Facts, StatGrid, StatTile } from './layout';
import { ShareBar } from './ShareBar';

describe('foundations 7.1 Card header', () => {
  it('shows how many rows the card holds, inside the heading', () => {
    render(<CardHeader title="With nobody" count={3} />);
    expect(screen.getByRole('heading', { name: 'With nobody 3' })).toBeInTheDocument();
  });

  it('has no count when none is given', () => {
    render(<CardHeader title="Timeline" />);
    expect(screen.getByRole('heading', { name: 'Timeline' })).toBeInTheDocument();
  });
});

describe('foundations 7.1 Summary tiles and facts', () => {
  it('lays tiles out in one grid and keeps each label with its number', () => {
    const { container } = render(
      <StatGrid>
        <StatTile label="Open" value="3" sub="ready or in review" />
        <StatTile label="Drafts" value="1" />
      </StatGrid>,
    );
    expect(container.firstElementChild?.children).toHaveLength(2);
    expect(screen.getByText('Open').parentElement).toHaveTextContent('Open3ready or in review');
  });

  it('gives every fact its label as a term and its value as the description', () => {
    render(<Facts items={[{ label: 'Project', value: 'payments-api' }, { label: 'Round', value: '2' }]} />);
    const terms = screen.getAllByRole('term');
    expect(terms.map((t) => t.textContent)).toEqual(['Project', 'Round']);
    expect(screen.getAllByRole('definition').map((d) => d.textContent)).toEqual(['payments-api', '2']);
  });
});

describe('foundations 4.2 Share bar', () => {
  const segments = [
    { kind: 'reviewer', label: 'Reviewer', share: 0.75, detail: '6 h' },
    { kind: 'author', label: 'Author', share: 0.25, detail: '2 h' },
    { kind: 'nobody', label: 'Nobody', share: 0, detail: '0 min' },
  ] as const;

  it('says every part in words with its number, so colour is never the only signal', () => {
    render(<ShareBar label="Where the time went" segments={[...segments]} />);
    const parts = within(screen.getByRole('list', { name: 'Where the time went' })).getAllByRole('listitem');
    expect(parts.map((p) => p.textContent)).toEqual(['Reviewer75%6 h', 'Author25%2 h', 'Nobody0%0 min']);
  });

  it('draws only the parts that have a share, and hides the bar from screen readers', () => {
    const { container } = render(<ShareBar label="Where the time went" segments={[...segments]} />);
    const bar = container.querySelector('[aria-hidden="true"]');
    expect(bar?.children).toHaveLength(2);
  });
});

describe('foundations 3.2 Data table', () => {
  it('names the table for a screen reader and scrolls in its own frame, which the keyboard can reach', () => {
    render(
      <DataTable caption="Speed per week">
        <tbody><tr><th scope="row">Nov 9</th><td>4 h</td></tr></tbody>
      </DataTable>,
    );
    const frame = screen.getByRole('group', { name: 'Speed per week' });
    expect(frame).toHaveAttribute('tabindex', '0');
    expect(within(frame).getByRole('table')).toHaveTextContent('Speed per week');
    expect(within(frame).getByRole('rowheader', { name: 'Nov 9' })).toBeInTheDocument();
  });
});

describe('foundations 7.1 Field with a unit', () => {
  it('reads the unit out with the field and keeps the label as its name', () => {
    render(<TextField label="Response target" suffix="working hours" hint="More than 0." defaultValue="4" />);
    const input = screen.getByLabelText('Response target');
    expect(input).toHaveValue('4');
    expect(input).toHaveAccessibleDescription('working hours More than 0.');
  });
});
