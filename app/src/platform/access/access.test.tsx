import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../session';
import { SignIn } from './SignIn';
import { SignInCode } from './SignInCode';
import { CheckInbox, SignInLink } from './SignInLink';
import { savePending } from './flow';
import * as identity from './identity';

vi.mock('./identity', async (original) => ({
  ...(await original<typeof import('./identity')>()),
  identityOptions: vi.fn(),
  loadFirebase: vi.fn(() => Promise.resolve({})),
  proofFromGoogle: vi.fn(),
  proofFromMicrosoft: vi.fn(),
  sendSignInCode: vi.fn(),
  localSignInCode: vi.fn(() => Promise.resolve(null)),
  proofFromLink: vi.fn(),
  sendSignInLink: vi.fn(),
}));

const FIREBASE = { identity: 'firebase' as const, firebase: { apiKey: 'k', authDomain: 'balto.firebaseapp.com', projectId: 'balto' }, code: false };
const WITH_MICROSOFT = { ...FIREBASE, microsoft: { tenant: 'company.onmicrosoft.com' } };
const WITH_CODE = { ...FIREBASE, code: true };
const SENT = { sent: true, resendAfterSeconds: 60, validMinutes: 10 };
const MEMBER = { state: 'member', member: { id: 'm1', firstName: 'Teo', role: 'admin' }, team: { id: 't1', name: 'Payments' } };

let posted: { path: string; body: unknown }[] = [];

function screens(at: string | { pathname: string; search?: string; state?: unknown }) {
  return render(
    <SessionProvider>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/signin" element={<SignIn />} />
          <Route path="/signin/sent" element={<CheckInbox />} />
          <Route path="/signin/link" element={<SignInLink />} />
          <Route path="/signin/code" element={<SignInCode />} />
          <Route path="/" element={<h1>Home</h1>} />
          <Route path="/projects" element={<h1>Projects</h1>} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  posted = [];
  localStorage.clear();
  vi.mocked(identity.identityOptions).mockResolvedValue(FIREBASE);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posted.push({ path, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify(MEMBER), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'not_signed_in', message: 'Sign in.' }), { status: 401 });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('A1 Sign in', () => {
  it('UC-02: offers Google and a sign-in link, and no code where Balto cannot mail one', async () => {
    screens('/signin');
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
    expect(screen.queryByText(/code/i)).not.toBeInTheDocument();
  });

  it("UC-02: Google's proof goes to Balto, which starts the session", async () => {
    vi.mocked(identity.proofFromGoogle).mockResolvedValue('proof-from-google');
    screens('/signin');
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(posted).toEqual([{ path: '/api/app/auth/identity', body: { proof: 'proof-from-google', purpose: 'sign_in' } }]);
  });

  it('UC-02: a closed Google window is said in words, and nothing is sent to Balto', async () => {
    vi.mocked(identity.proofFromGoogle).mockRejectedValue(new identity.IdentityError("Google's window was closed before you finished. Try again."));
    screens('/signin');
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Google's window was closed");
    expect(posted).toEqual([]);
  });

  it('UC-02: a local run has no Google, only the link', async () => {
    vi.mocked(identity.identityOptions).mockResolvedValue({ identity: 'dev', code: false });
    screens('/signin');
    const link = screen.getByRole('button', { name: 'Email me a sign-in link' });
    await vi.waitFor(() => expect(link).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Continue with Google' })).not.toBeInTheDocument();
  });

  it('UC-02: an address that is not one is refused on the screen, and no link is asked for', async () => {
    screens('/signin');
    await screen.findByRole('button', { name: 'Continue with Google' });
    await userEvent.type(screen.getByLabelText('Corporate email'), 'teo');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(screen.getByText('Enter an email address, for example name@company.com')).toBeInTheDocument();
    expect(identity.sendSignInLink).not.toHaveBeenCalled();
  });

  it('UC-02: asking for the link opens "Check your inbox"', async () => {
    vi.mocked(identity.sendSignInLink).mockResolvedValue({ localLink: null });
    screens('/signin');
    await screen.findByRole('button', { name: 'Continue with Google' });
    await userEvent.type(screen.getByLabelText('Corporate email'), 'Teo@Company.com');
    await userEvent.click(screen.getByRole('button', { name: 'Email me a sign-in link' }));
    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument();
    expect(identity.sendSignInLink).toHaveBeenCalledWith('teo@company.com', 'sign_in', undefined);
    expect(screen.getByText(/We sent a sign-in link to teo@company.com/)).toBeInTheDocument();
  });
});

describe('A1 Sign in with Microsoft', () => {
  it('UC-02 A7: Microsoft is offered only where it is set up', async () => {
    screens('/signin');
    await screen.findByRole('button', { name: 'Continue with Google' });
    expect(screen.queryByRole('button', { name: 'Continue with Microsoft' })).not.toBeInTheDocument();
  });

  it("UC-02 A7: Microsoft's proof goes to Balto, which starts the session", async () => {
    vi.mocked(identity.identityOptions).mockResolvedValue(WITH_MICROSOFT);
    vi.mocked(identity.proofFromMicrosoft).mockResolvedValue('proof-from-microsoft');
    screens('/signin');
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(identity.proofFromMicrosoft).toHaveBeenCalledWith('company.onmicrosoft.com');
    expect(posted).toEqual([{ path: '/api/app/auth/identity', body: { proof: 'proof-from-microsoft', purpose: 'sign_in' } }]);
  });

  it('UC-02 A7: a closed Microsoft window is said in words, and nothing is sent to Balto', async () => {
    vi.mocked(identity.identityOptions).mockResolvedValue(WITH_MICROSOFT);
    vi.mocked(identity.proofFromMicrosoft).mockRejectedValue(new identity.IdentityError("Microsoft's window was closed before you finished. Try again."));
    screens('/signin');
    await userEvent.click(await screen.findByRole('button', { name: 'Continue with Microsoft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Microsoft's window was closed");
    expect(posted).toEqual([]);
  });
});

describe('A2b Enter your code', () => {
  it('UC-02 A8: asking for a code opens "Enter your code"', async () => {
    vi.mocked(identity.identityOptions).mockResolvedValue(WITH_CODE);
    vi.mocked(identity.sendSignInCode).mockResolvedValue(SENT);
    screens('/signin');
    await userEvent.type(await screen.findByLabelText('Corporate email'), 'Teo@Company.com');
    await userEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument();
    expect(identity.sendSignInCode).toHaveBeenCalledWith('teo@company.com');
    expect(screen.getByText(/We sent a 6-digit code to teo@company.com/)).toBeInTheDocument();
  });

  it('UC-02 A8: an address that is not one is refused on the screen, and no code is asked for', async () => {
    vi.mocked(identity.identityOptions).mockResolvedValue(WITH_CODE);
    screens('/signin');
    await userEvent.type(await screen.findByLabelText('Corporate email'), 'teo');
    await userEvent.click(await screen.findByRole('button', { name: 'Email me a code' }));
    expect(screen.getByText('Enter an email address, for example name@company.com')).toBeInTheDocument();
    expect(identity.sendSignInCode).not.toHaveBeenCalled();
  });

  it('UC-02 A8: six digits sign the person in, without pressing a button, and a paste with spaces works', async () => {
    savePending({ email: 'teo@company.com', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' });
    screens('/signin/code');
    await userEvent.click(await screen.findByLabelText('Code'));
    await userEvent.paste('123 456');
    await vi.waitFor(() =>
      expect(posted).toEqual([{ path: '/api/app/auth/code/verify', body: { email: 'teo@company.com', code: '123456', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' } }]),
    );
    expect(localStorage.getItem('balto.access')).toBeNull();
  });

  it('UC-02 E8: a wrong code is said in words, and the person can type it again', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'code_invalid', message: 'This code is wrong or no longer works. Check it, or ask for a new one.' }), { status: 401 })));
    savePending({ email: 'teo@company.com', purpose: 'sign_in' });
    screens('/signin/code');
    await userEvent.type(await screen.findByLabelText('Code'), '000000');
    expect(await screen.findByText(/This code is wrong or no longer works/)).toBeInTheDocument();
    expect(screen.getByLabelText('Code')).toBeEnabled();
  });

  it('UC-02 E3: a new code is offered after 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(identity.sendSignInCode).mockResolvedValue(SENT);
    savePending({ email: 'teo@company.com', purpose: 'sign_in' });
    screens('/signin/code');
    await screen.findByRole('heading', { name: 'Enter your code' });
    expect(screen.queryByRole('button', { name: 'Send a new code' })).not.toBeInTheDocument();
    for (let second = 0; second < 60; second += 1) await act(() => vi.advanceTimersByTimeAsync(1000));
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Send a new code' }));
    expect(identity.sendSignInCode).toHaveBeenCalledWith('teo@company.com');
    expect(await screen.findByRole('status')).toHaveTextContent('We sent a new code.');
  });

  it('UC-02 A8: a local run shows the code, because no email is sent', async () => {
    vi.mocked(identity.localSignInCode).mockResolvedValue('654321');
    savePending({ email: 'teo@company.com', purpose: 'sign_in' });
    screens('/signin/code');
    expect(await screen.findByText(/no email was sent\. Your code is 654321/)).toBeInTheDocument();
  });

  it('UC-02 A8: without a code asked for, the visitor is sent to sign in', async () => {
    screens('/signin/code');
    expect(await screen.findByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
  });
});

describe('A2 Check your inbox', () => {
  it('UC-02 E3, UC-18 E1: names the sender, and offers a new link after 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(identity.sendSignInLink).mockResolvedValue({ localLink: null });
    savePending({ email: 'teo@company.com', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' });
    screens('/signin/sent');
    expect(await screen.findByText(/Look in spam for noreply@balto.firebaseapp.com/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send a new link' })).not.toBeInTheDocument();
    for (let second = 0; second < 60; second += 1) await act(() => vi.advanceTimersByTimeAsync(1000));
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole('button', { name: 'Send a new link' }));
    expect(identity.sendSignInLink).toHaveBeenCalledWith('teo@company.com', 'create_team', undefined);
    expect(await screen.findByRole('status')).toHaveTextContent('We sent a new link.');
    expect(screen.queryByRole('button', { name: 'Send a new link' })).not.toBeInTheDocument();
  });

  it('UC-02: without a link asked for, the visitor is sent to sign in', async () => {
    screens('/signin/sent');
    expect(await screen.findByRole('button', { name: 'Email me a sign-in link' })).toBeInTheDocument();
  });
});

describe('The emailed link', () => {
  it('UC-18: the link carries on where the person left off, with the name they typed', async () => {
    vi.mocked(identity.proofFromLink).mockResolvedValue('proof-from-link');
    savePending({ email: 'teo@company.com', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' });
    screens({ pathname: '/signin/link', search: '?p=create_team' });
    await vi.waitFor(() => expect(posted).toEqual([{ path: '/api/app/auth/identity', body: { proof: 'proof-from-link', purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' } }]));
    expect(identity.proofFromLink).toHaveBeenCalledTimes(1); // the link works once
    expect(localStorage.getItem('balto.access')).toBeNull();
  });

  it('UC-02: after the link the visitor is back on the page they first asked for, and never elsewhere', async () => {
    vi.mocked(identity.proofFromLink).mockResolvedValue('proof-from-link');
    savePending({ email: 'teo@company.com', purpose: 'sign_in', from: '/projects' });
    const first = screens({ pathname: '/signin/link', search: '?p=sign_in' });
    expect(await screen.findByRole('heading', { name: 'Projects' })).toBeInTheDocument();
    first.unmount();
    savePending({ email: 'teo@company.com', purpose: 'sign_in', from: '//elsewhere.example/x' });
    screens({ pathname: '/signin/link', search: '?p=sign_in' });
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
  });

  it('UC-19: the invite travels in the link', async () => {
    vi.mocked(identity.proofFromLink).mockResolvedValue('proof-from-link');
    savePending({ email: 'ana@company.com', purpose: 'join', invite: 'inv1' });
    screens({ pathname: '/signin/link', search: '?p=join&i=inv1' });
    await vi.waitFor(() => expect(posted).toEqual([{ path: '/api/app/auth/identity', body: { proof: 'proof-from-link', purpose: 'join', invite: 'inv1' } }]));
  });

  it('UC-02 A3: a browser that did not ask for the link asks for the address first', async () => {
    vi.mocked(identity.proofFromLink).mockResolvedValue('proof-from-link');
    screens({ pathname: '/signin/link', search: '?p=sign_in' });
    expect(await screen.findByRole('heading', { name: 'Confirm your address' })).toBeInTheDocument();
    expect(identity.proofFromLink).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Corporate email'), 'teo@company.com');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('heading', { name: 'Home' })).toBeInTheDocument();
    expect(vi.mocked(identity.proofFromLink).mock.calls[0]?.[0]).toBe('teo@company.com');
  });

  it('UC-02 E2: a link that expired or was used says so and offers a new one', async () => {
    vi.mocked(identity.proofFromLink).mockRejectedValue(new identity.IdentityError('This link has expired or was already used. Ask for a new one.'));
    savePending({ email: 'teo@company.com', purpose: 'sign_in' });
    screens({ pathname: '/signin/link', search: '?p=sign_in' });
    expect(await screen.findByRole('alert')).toHaveTextContent('This link has expired or was already used');
    expect(screen.getByRole('link', { name: 'Ask for a new link' })).toHaveAttribute('href', '/signin');
    expect(posted).toEqual([]);
  });

  it('UC-02 E2: a link without its purpose is refused', async () => {
    screens({ pathname: '/signin/link', search: '?p=other' });
    expect(await screen.findByRole('alert')).toHaveTextContent('This link is not complete');
  });
});
