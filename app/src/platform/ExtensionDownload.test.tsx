import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExtensionDownload } from './ExtensionDownload';

const answer = (body: unknown, ok = true) => vi.fn(async () => ({ ok, json: async () => body }) as Response);

describe('UC-23 A6: getting the extension from Balto\'s own page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('offers the archive as a download from Balto\'s address, with its version', async () => {
    const fetchMock = answer({ version: '0.1.0', file: 'balto-extension.zip', bytes: 61234 });
    vi.stubGlobal('fetch', fetchMock);
    render(<ExtensionDownload />);
    const link = screen.getByRole('link', { name: 'Download the Balto extension for Chrome' });
    expect(link).toHaveAttribute('href', '/downloads/balto-extension.zip');
    expect(link).toHaveAttribute('download');
    expect(await screen.findByText('Version 0.1.0 · 60 KB')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/downloads/extension.json', expect.anything());
  });

  it('lists the steps: unzip, chrome://extensions, Developer mode, "Load unpacked", then connect with this address and a token', () => {
    vi.stubGlobal('fetch', answer({}));
    render(<ExtensionDownload />);
    const steps = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(steps).toEqual([
      'Unzip the file you downloaded.',
      'In Chrome, open chrome://extensions.',
      'Switch on "Developer mode", at the top right.',
      'Choose "Load unpacked" and pick the unzipped folder.',
      `Click the Balto icon in the toolbar. Under "Balto's address", type ${window.location.origin} Copy`,
      'Under "API token", paste an API token. You create one under Settings, API tokens.',
    ]);
  });

  it("copies this page's own address for the extension's popup", async () => {
    vi.stubGlobal('fetch', answer({}));
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<ExtensionDownload />);
    expect(screen.getByText(window.location.origin)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(window.location.origin);
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  });

  it('is one block with its heading, a picture that says nothing to a screen reader, and a button that reads "Download"', () => {
    vi.stubGlobal('fetch', answer({}));
    const { container } = render(<ExtensionDownload />);
    expect(screen.getByRole('heading', { level: 2, name: 'The extension for Chrome' })).toBeInTheDocument();
    const picture = container.querySelector('svg[data-picture]');
    expect(picture).toHaveAttribute('aria-hidden', 'true');
    // What a sighted member reads on the button starts its accessible name, so speech input finds it.
    const link = screen.getByRole('link', { name: 'Download the Balto extension for Chrome' });
    expect(link).toHaveTextContent(/^Download$/);
    expect(link).not.toHaveAttribute('target');
  });

  it('still offers the download when the version cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    render(<ExtensionDownload />);
    expect(screen.getByRole('link', { name: 'Download the Balto extension for Chrome' })).toBeInTheDocument();
    expect(screen.queryByText(/^Version/)).not.toBeInTheDocument();
  });
});
