type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

const listeners = new Set<() => void>();
const updateListeners = new Set<() => void>();
let deferredPrompt: InstallPromptEvent | null = null;
let registrationStarted = false;
let serviceWorkerRegistration: ServiceWorkerRegistration | null = null;
let waitingWorker: ServiceWorker | null = null;
let waitingController: ServiceWorker | null = null;
let updateWasApplied = false;
let applyUpdatePromise: Promise<void> | null = null;
let updateCheckStarted = false;

const updateCheckIntervalMs = 24 * 60 * 60 * 1000;

function notifyInstallListeners(): void {
  for (const listener of listeners) listener();
}

function notifyUpdateListeners(): void {
  for (const listener of updateListeners) listener();
}

function hasUpdate(): boolean {
  return waitingWorker !== null || updateWasApplied;
}

function syncWaitingWorker(): void {
  const registration = serviceWorkerRegistration;
  const waiting = registration?.waiting ?? null;
  const nextWaiting = registration?.active && waiting?.state === 'installed' ? waiting : null;
  if (waitingWorker === nextWaiting) return;
  waitingWorker = nextWaiting;
  waitingController = nextWaiting ? navigator.serviceWorker.controller : null;
  if (nextWaiting) updateWasApplied = false;
  notifyUpdateListeners();
}

function watchInstallingWorker(registration: ServiceWorkerRegistration): void {
  const installing = registration.installing;
  if (!installing) return;
  installing.addEventListener('statechange', () => {
    if (installing.state === 'installed' || installing.state === 'redundant') syncWaitingWorker();
  });
}

function checkForUpdate(registration: ServiceWorkerRegistration): void {
  if (!navigator.onLine) return;
  void registration.update().then(syncWaitingWorker).catch(() => {});
}

function monitorRegistration(registration: ServiceWorkerRegistration): void {
  serviceWorkerRegistration = registration;
  registration.addEventListener('updatefound', () => watchInstallingWorker(registration));
  watchInstallingWorker(registration);
  syncWaitingWorker();

  if (!updateCheckStarted) {
    updateCheckStarted = true;
    const checkWhenVisible = () => {
      if (document.visibilityState === 'visible') checkForUpdate(registration);
    };
    window.addEventListener('focus', checkWhenVisible);
    window.addEventListener('online', () => checkForUpdate(registration));
    document.addEventListener('visibilitychange', checkWhenVisible);

    // MDN notes that after 24 hours the browser bypasses HTTP caches when fetching the worker script.
    // A daily check covers sessions that remain open without focus, visibility, or online changes.
    window.setInterval(() => checkForUpdate(registration), updateCheckIntervalMs);
  }
}

function handleControllerChange(): void {
  const controller = navigator.serviceWorker.controller;
  if (waitingController && controller && controller !== waitingController) {
    updateWasApplied = true;
    notifyUpdateListeners();
  }
  syncWaitingWorker();
}

if (typeof window !== 'undefined') {
  navigator.serviceWorker?.addEventListener('controllerchange', handleControllerChange);

  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    deferredPrompt = event as InstallPromptEvent;
    notifyInstallListeners();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notifyInstallListeners();
  });
}

export function registerPwa(): void {
  if (registrationStarted || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

  const base = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  if (!base.startsWith('/') || !base.endsWith('/')) return;
  registrationStarted = true;
  const scope = new URL(base, window.location.origin).pathname;
  const workerUrl = new URL('sw.js', new URL(base, window.location.origin)).href;
  void navigator.serviceWorker.register(workerUrl, { scope }).then(monitorRegistration).catch(() => {
      registrationStarted = false;
      window.dispatchEvent(new Event('saverail:offline-error'));
    });
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  if (deferredPrompt) listener();
  return () => listeners.delete(listener);
}

export function canInstall(): boolean {
  return deferredPrompt !== null;
}

export async function install(): Promise<void> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) return;
  deferredPrompt = null;
  notifyInstallListeners();
  await promptEvent.prompt();
  await promptEvent.userChoice;
}

export function subscribeUpdate(listener: () => void): () => void {
  updateListeners.add(listener);
  if (hasUpdate()) listener();
  return () => updateListeners.delete(listener);
}

export { hasUpdate };

export function applyUpdate(): Promise<void> {
  if (applyUpdatePromise) return applyUpdatePromise;
  const registration = serviceWorkerRegistration;
  if (!registration) return Promise.reject(new Error('The service worker registration is not ready.'));

  const worker = waitingWorker;
  if (!worker) {
    return updateWasApplied
      ? Promise.resolve()
      : Promise.reject(new Error('No service worker update is waiting.'));
  }
  if (registration.waiting !== worker || worker.state !== 'installed') {
    syncWaitingWorker();
    return updateWasApplied
      ? Promise.resolve()
      : Promise.reject(new Error('The waiting service worker is no longer available.'));
  }

  const controllerBeforeUpdate = navigator.serviceWorker.controller;
  applyUpdatePromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      navigator.serviceWorker.removeEventListener('controllerchange', checkController);
      worker.removeEventListener('statechange', checkWorkerState);
      applyUpdatePromise = null;
      if (error) reject(error);
      else resolve();
    };
    const checkController = () => {
      const controller = navigator.serviceWorker.controller;
      if (controller && controller !== controllerBeforeUpdate) {
        updateWasApplied = true;
        notifyUpdateListeners();
        finish();
      }
    };
    const checkWorkerState = () => {
      if (worker.state === 'redundant') {
        syncWaitingWorker();
        if (updateWasApplied) finish();
        else finish(new Error('The waiting service worker was discarded before activation.'));
      } else {
        checkController();
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', checkController);
    worker.addEventListener('statechange', checkWorkerState);
    try {
      worker.postMessage({ type: 'SKIP_WAITING' });
      checkController();
    } catch (error) {
      finish(error instanceof Error ? error : new Error('Could not request service worker activation.'));
    }
  });

  return applyUpdatePromise;
}
