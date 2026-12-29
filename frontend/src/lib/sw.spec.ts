import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import vm from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SW_PATH = resolve(__dirname, '../../public/sw.js');

function loadCleanupServiceWorker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const callOrder: string[] = [];

  const getStore = (name: string) => {
    let store = stores.get(name);
    if (!store) {
      store = new Map<string, Response>();
      stores.set(name, store);
    }
    return store;
  };

  const caches = {
    keys: vi.fn(async () => Array.from(stores.keys())),
    delete: vi.fn(async (name: string) => {
      callOrder.push(`delete:${name}`);
      return stores.delete(name);
    }),
  };

  const selfObj = {
    location: { origin: 'https://emtyazapp.com' },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      listeners.set(type, handler);
    },
    skipWaiting: vi.fn(async () => {
      callOrder.push('skipWaiting');
    }),
    clients: {
      claim: vi.fn(async () => {
        callOrder.push('claim');
      }),
    },
    registration: {
      unregister: vi.fn(async () => {
        callOrder.push('unregister');
        return true;
      }),
    },
  };

  const context = vm.createContext({
    self: selfObj,
    caches,
    Promise,
  });

  vm.runInContext(readFileSync(SW_PATH, 'utf8'), context, { filename: 'sw.js' });

  const dispatch = async (type: 'install' | 'activate') => {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({
      waitUntil: (p: Promise<unknown>) => {
        work = p;
      },
    });
    await work;
  };

  return { listeners, stores, getStore, caches, selfObj, callOrder, dispatch };
}

describe('Cleanup service worker', () => {
  it('calls skipWaiting on install', async () => {
    const sw = loadCleanupServiceWorker();

    await sw.dispatch('install');

    expect(sw.selfObj.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('deletes legacy emtiaz-assets-* caches, claims clients, then unregisters itself', async () => {
    const sw = loadCleanupServiceWorker();
    sw.getStore('emtiaz-assets-v1').set(
      'https://emtyazapp.com/assets/old.css',
      new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }),
    );
    sw.getStore('emtiaz-assets-v2').set(
      'https://emtyazapp.com/assets/old2.css',
      new Response('body {}', { headers: { 'Content-Type': 'text/css' } }),
    );
    sw.getStore('other-cache').set('https://emtyazapp.com/keep', new Response('ok'));

    await sw.dispatch('activate');

    expect(sw.stores.has('emtiaz-assets-v1')).toBe(false);
    expect(sw.stores.has('emtiaz-assets-v2')).toBe(false);
    expect(sw.stores.has('other-cache')).toBe(true);
    expect(sw.selfObj.clients.claim).toHaveBeenCalledTimes(1);
    expect(sw.selfObj.registration.unregister).toHaveBeenCalledTimes(1);
    expect(sw.callOrder.indexOf('claim')).toBeLessThan(sw.callOrder.indexOf('unregister'));
  });

  it('does not register a fetch listener so asset requests bypass SW interception', () => {
    const sw = loadCleanupServiceWorker();

    expect(sw.listeners.has('fetch')).toBe(false);
  });

  it('still unregisters if caches.keys or clients.claim rejects', async () => {
    const sw = loadCleanupServiceWorker();
    sw.caches.keys.mockRejectedValueOnce(new Error('storage blocked'));
    sw.selfObj.clients.claim.mockRejectedValueOnce(new Error('InvalidStateError'));

    await sw.dispatch('activate');

    expect(sw.selfObj.clients.claim).toHaveBeenCalledTimes(1);
    expect(sw.selfObj.registration.unregister).toHaveBeenCalledTimes(1);
  });

  it('survives synchronous caches.keys throws and unregister rejections', async () => {
    const sw = loadCleanupServiceWorker();
    sw.caches.keys.mockImplementationOnce(() => {
      throw new Error('SecurityError');
    });
    sw.selfObj.registration.unregister.mockRejectedValueOnce(new Error('unregister failed'));

    await expect(sw.dispatch('activate')).resolves.toBeUndefined();

    expect(sw.selfObj.clients.claim).toHaveBeenCalledTimes(1);
    expect(sw.selfObj.registration.unregister).toHaveBeenCalledTimes(1);
  });
});
