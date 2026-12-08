import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { createElement, type ComponentProps } from 'react';
import type * as Recharts from 'recharts';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

// jsdom has no layout, so ResponsiveContainer measures 0×0 and renders nothing. Give charts a fixed size.
vi.mock('recharts', async (importOriginal) => {
  const recharts = await importOriginal<typeof Recharts>();
  return {
    ...recharts,
    ResponsiveContainer: (props: ComponentProps<typeof recharts.ResponsiveContainer>) =>
      createElement(recharts.ResponsiveContainer, { ...props, width: 800, height: 300 }),
  };
});
import { server } from './server';

// CI runners are slower than a dev machine; the default 1 s wait for async UI is too tight there.
configure({ asyncUtilTimeout: 5000 });

// jsdom lacks ResizeObserver (used by Recharts' ResponsiveContainer).
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;

// jsdom installs its own AbortSignal, which Node's built-in Request rejects. React Router builds a
// Request for every navigation, so drop signals Node does not recognise (tests never abort navigations).
const NodeRequest = globalThis.Request;
class TestRequest extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    if (init?.signal) {
      const { signal: _signal, ...rest } = init;
      super(input, rest);
    } else {
      super(input, init);
    }
  }
}
globalThis.Request = TestRequest as typeof Request;

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  localStorage.clear();
});
afterAll(() => server.close());

// jsdom implements <dialog> but not its modal API; mirror the browser's open/close behaviour.
if (typeof HTMLDialogElement !== 'undefined' && !HTMLDialogElement.prototype.showModal) {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
}
