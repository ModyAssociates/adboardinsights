import { createRequire } from 'node:module';
import { createGuardedFetch } from '../security/network-guard';

export type AppFetch = typeof globalThis.fetch;

const nodeRequire = createRequire(import.meta.url);

export function getAppFetch(): AppFetch {
  const rawFetch: AppFetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (process.versions?.electron) {
      const electron = nodeRequire('electron') as {
        net?: { fetch?: AppFetch };
      };
      if (electron.net?.fetch) {
        return electron.net.fetch(input, init);
      }
    }
    return globalThis.fetch(input, init);
  };

  return createGuardedFetch(rawFetch);
}
