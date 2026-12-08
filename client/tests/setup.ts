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

// jsdom's Blob/File lack the promise and stream readers that browsers ship. MSW turns an intercepted
// XHR multipart upload into a native Request, and Node 22's undici calls blob.stream() while
// serialising the FormData; without these the upload request never resolves.
if (typeof Blob !== 'undefined' && !Blob.prototype.arrayBuffer) {
  const readAsArrayBuffer = (blob: Blob) =>
    new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });
  Blob.prototype.arrayBuffer = function arrayBuffer(this: Blob) {
    return readAsArrayBuffer(this);
  };
  Blob.prototype.text = async function text(this: Blob) {
    return new TextDecoder().decode(await readAsArrayBuffer(this));
  };
  Blob.prototype.stream = function stream(this: Blob) {
    const bytes = readAsArrayBuffer(this);
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array(await bytes));
        controller.close();
      },
    });
  } as Blob['stream'];
}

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
