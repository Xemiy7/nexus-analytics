import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { Providers } from '../src/app/Providers';
import { routes } from '../src/app/routes';
import { createQueryClient } from '../src/lib/queryClient';

/** Renders the real app (providers + routes) at a URL, with a fresh cache and no retries. */
export function renderApp(url = '/') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } });
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const result = render(
    <Providers client={client}>
      <RouterProvider router={router} />
    </Providers>,
  );
  return { ...result, router, client };
}
