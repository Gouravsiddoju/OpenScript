import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

type PromiseTry = <T, Args extends unknown[]>(
  callback: (...args: Args) => T,
  ...args: Args
) => Promise<Awaited<T>>;

function getPromiseTry(): PromiseTry {
  return (Promise as unknown as { try: PromiseTry }).try;
}

describe('Promise.try compatibility', () => {
  let originalDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    originalDescriptor = Object.getOwnPropertyDescriptor(Promise, 'try');

    Object.defineProperty(Promise, 'try', {
      configurable: true,
      writable: true,
      value: undefined,
    });

    vi.resetModules();
  });

  afterEach(() => {
    if (originalDescriptor) {
      Object.defineProperty(Promise, 'try', originalDescriptor);
    } else {
      Reflect.deleteProperty(Promise, 'try');
    }
  });

  it('installs Promise.try when it is unavailable', async () => {
    await import('../pdfPolyfill');

    expect(typeof getPromiseTry()).toBe('function');
  });

  it('resolves synchronous results and forwards arguments', async () => {
    await import('../pdfPolyfill');

    await expect(
      getPromiseTry()((a: number, b: number) => a + b, 2, 3)
    ).resolves.toBe(5);
  });

  it('resolves asynchronous callback results', async () => {
    await import('../pdfPolyfill');

    await expect(
      getPromiseTry()(async () => 'success')
    ).resolves.toBe('success');
  });

  it('converts synchronous exceptions into rejections', async () => {
    await import('../pdfPolyfill');

    const error = new Error('Test failure');

    await expect(
      getPromiseTry()(() => {
        throw error;
      })
    ).rejects.toBe(error);
  });

  it('preserves an existing Promise.try implementation', async () => {
    const existing = vi.fn();

    Object.defineProperty(Promise, 'try', {
      configurable: true,
      writable: true,
      value: existing,
    });

    await import('../pdfPolyfill');

    expect(getPromiseTry()).toBe(existing);
  });
});
