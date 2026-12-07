import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render';
import { API, apiError, server, session } from './server';

const signedOut = http.get(`${API}/auth/me`, () => apiError(401, 'UNAUTHENTICATED', 'Sign in to continue.'));

describe('authentication', () => {
  it('redirects signed-out users from protected pages to sign-in', async () => {
    server.use(signedOut);
    const { router } = renderApp('/reports');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/login');
  });

  it('validates the sign-in form before calling the API', async () => {
    server.use(signedOut);
    renderApp('/login');
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
  });

  it('shows the server error for invalid credentials', async () => {
    server.use(
      signedOut,
      http.post(`${API}/auth/login`, () => apiError(401, 'INVALID_CREDENTIALS', 'The email or password is incorrect.')),
    );
    renderApp('/login');
    await userEvent.type(await screen.findByLabelText('Email'), 'demo@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong-password');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is incorrect.');
  });

  it('signs in, sends the CSRF header and returns to the requested page', async () => {
    let csrf: string | null = null;
    server.use(
      signedOut,
      http.post(`${API}/auth/login`, ({ request }) => {
        csrf = request.headers.get('x-requested-with');
        return HttpResponse.json({ data: session });
      }),
    );
    const { router } = renderApp('/reports');
    await userEvent.type(await screen.findByLabelText('Email'), 'demo@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'any-password-1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/reports'));
    expect(csrf).toBe('nexus');
  });

  it('toggles password visibility', async () => {
    server.use(signedOut);
    renderApp('/login');
    const input = await screen.findByLabelText('Password');
    expect(input).toHaveAttribute('type', 'password');
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(input).toHaveAttribute('type', 'text');
  });

  it('signs out and blocks protected pages afterwards', async () => {
    let signedIn = true;
    server.use(
      http.get(`${API}/auth/me`, () =>
        signedIn ? HttpResponse.json({ data: session }) : apiError(401, 'UNAUTHENTICATED', 'Sign in'),
      ),
      http.post(`${API}/auth/logout`, () => {
        signedIn = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { router } = renderApp('/');
    await userEvent.click(await screen.findByRole('button', { name: /Morgan Ellery/ }));
    await userEvent.click(screen.getByRole('menuitem', { name: /Sign out/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
    await router.navigate('/settings');
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'));
  });
});
