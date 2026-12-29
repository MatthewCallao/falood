import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export interface HapticsFacade {
  impactLight(): Promise<void>;
  impactMedium(): Promise<void>;
  notificationSuccess(): Promise<void>;
}

interface CapacitorHapticsPlugin {
  impact(options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }): Promise<void>;
  notification(options: { type: 'SUCCESS' | 'WARNING' | 'ERROR' }): Promise<void>;
}

function getHapticsPlugin(): CapacitorHapticsPlugin | null {
  if (!Capacitor.isPluginAvailable('Haptics')) {
    return null;
  }
  const plugins = (Capacitor as unknown as { Plugins?: Record<string, unknown> }).Plugins;
  const plugin = plugins?.['Haptics'] as Partial<CapacitorHapticsPlugin> | undefined;
  if (
    plugin &&
    typeof plugin.impact === 'function' &&
    typeof plugin.notification === 'function'
  ) {
    return plugin as CapacitorHapticsPlugin;
  }
  return null;
}

function fallbackVibrate(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration errors in restricted browsers/webviews
  }
}

@Injectable({ providedIn: 'root' })
export class HapticsService implements HapticsFacade {
  async impactLight(): Promise<void> {
    const plugin = getHapticsPlugin();
    if (plugin) {
      try {
        await plugin.impact({ style: 'LIGHT' });
        return;
      } catch {
        // Fall through to web fallback
      }
    }
    fallbackVibrate(10);
  }

  async impactMedium(): Promise<void> {
    const plugin = getHapticsPlugin();
    if (plugin) {
      try {
        await plugin.impact({ style: 'MEDIUM' });
        return;
      } catch {
        // Fall through to web fallback
      }
    }
    fallbackVibrate(20);
  }

  async notificationSuccess(): Promise<void> {
    const plugin = getHapticsPlugin();
    if (plugin) {
      try {
        await plugin.notification({ type: 'SUCCESS' });
        return;
      } catch {
        // Fall through to web fallback
      }
    }
    fallbackVibrate([10, 40, 20]);
  }
}
