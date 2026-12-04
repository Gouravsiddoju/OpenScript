// Polyfill for Uint8Array.prototype.toHex in Node.js / older browser environments
if (typeof (Uint8Array.prototype as any).toHex !== 'function') {
  (Uint8Array.prototype as any).toHex = function () {
    return Array.from(this as Uint8Array)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  };
}


// Polyfill for Promise.try in Node.js 22 and older environments
if (typeof (Promise as any).try !== 'function') {
  Object.defineProperty(Promise, 'try', {
    configurable: true,
    writable: true,
    value: function <T, Args extends unknown[]>(
      callback: (...args: Args) => T,
      ...args: Args
    ): Promise<T> {
      return new Promise<T>((resolve) => {
        resolve(callback(...args));
      });
    },
  });
}

export {};
