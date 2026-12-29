import { Injectable, OnDestroy, Signal, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export type NetworkReconnectListener = () => void;

export interface NetworkFacade {
  readonly isOnline: Signal<boolean>;
  onReconnect(listener: NetworkReconnectListener): () => void;
}

interface CapacitorPluginListenerHandle {
  remove(): Promise<void>;
}

interface CapacitorNetworkPlugin {
  getStatus(): Promise<{ connected: boolean }>;
  addListener(
    eventName: 'networkStatusChange',
    listenerFunc: (status: { connected: boolean }) => void
  ): Promise<CapacitorPluginListenerHandle>;
}

function getNetworkPlugin(): CapacitorNetworkPlugin | null {
  if (!Capacitor.isPluginAvailable('Network')) {
    return null;
  }
  const plugins = (Capacitor as unknown as { Plugins?: Record<string, unknown> }).Plugins;
  const plugin = plugins?.['Network'] as Partial<CapacitorNetworkPlugin> | undefined;
  if (
    plugin &&
    typeof plugin.getStatus === 'function' &&
    typeof plugin.addListener === 'function'
  ) {
    return plugin as CapacitorNetworkPlugin;
  }
  return null;
}

function readNavigatorOnline(): boolean {
  if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
    return navigator.onLine;
  }
  return true;
}

@Injectable({ providedIn: 'root' })
export class NetworkService implements NetworkFacade, OnDestroy {
  private readonly _isOnline = signal<boolean>(readNavigatorOnline());
  private readonly reconnectListeners = new Set<NetworkReconnectListener>();
  private readonly cleanupFns: Array<() => void> = [];
  private destroyed = false;

  readonly isOnline = this._isOnline.asReadonly();

  constructor() {
    this.initListeners();
  }

  onReconnect(listener: NetworkReconnectListener): () => void {
    this.reconnectListeners.add(listener);
    return () => {
      this.reconnectListeners.delete(listener);
    };
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    for (const cleanup of this.cleanupFns) {
      cleanup();
    }
    this.cleanupFns.length = 0;
    this.reconnectListeners.clear();
  }

  private setOnlineStatus(nextOnline: boolean): void {
    const wasOnline = this._isOnline();
    this._isOnline.set(nextOnline);
    if (!wasOnline && nextOnline) {
      for (const listener of Array.from(this.reconnectListeners)) {
        listener();
      }
    }
  }

  private initListeners(): void {
    const plugin = getNetworkPlugin();
    if (plugin) {
      void plugin
        .getStatus()
        .then((status) => {
          if (!this.destroyed && typeof status?.connected === 'boolean') {
            this.setOnlineStatus(status.connected);
          }
        })
        .catch(() => {
          // Keep navigator fallback state
        });

      void plugin
        .addListener('networkStatusChange', (status) => {
          if (!this.destroyed && typeof status?.connected === 'boolean') {
            this.setOnlineStatus(status.connected);
          }
        })
        .then((handle) => {
          if (this.destroyed) {
            void handle.remove();
          } else {
            this.cleanupFns.push(() => {
              void handle.remove();
            });
          }
        })
        .catch(() => {
          this.attachWindowListeners();
        });
      return;
    }

    this.attachWindowListeners();
  }

  private attachWindowListeners(): void {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }

    const handleOnline = (): void => this.setOnlineStatus(true);
    const handleOffline = (): void => this.setOnlineStatus(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    this.cleanupFns.push(() => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    });
  }
}
