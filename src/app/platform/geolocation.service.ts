import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export interface GeoCoordinates {
  readonly lat: number;
  readonly lng: number;
}

export interface GeolocationFacade {
  getCurrentPosition(options?: PositionOptions): Promise<GeoCoordinates | null>;
}

interface CapacitorGeolocationPlugin {
  getCurrentPosition(options?: PositionOptions): Promise<{
    coords?: { latitude: number; longitude: number };
  }>;
}

function getGeolocationPlugin(): CapacitorGeolocationPlugin | null {
  if (!Capacitor.isPluginAvailable('Geolocation')) {
    return null;
  }
  const plugins = (Capacitor as unknown as { Plugins?: Record<string, unknown> }).Plugins;
  const plugin = plugins?.['Geolocation'] as Partial<CapacitorGeolocationPlugin> | undefined;
  if (plugin && typeof plugin.getCurrentPosition === 'function') {
    return plugin as CapacitorGeolocationPlugin;
  }
  return null;
}

@Injectable({ providedIn: 'root' })
export class GeolocationService implements GeolocationFacade {
  async getCurrentPosition(options?: PositionOptions): Promise<GeoCoordinates | null> {
    const plugin = getGeolocationPlugin();
    if (plugin) {
      try {
        const position = await plugin.getCurrentPosition(options);
        if (
          position?.coords &&
          typeof position.coords.latitude === 'number' &&
          typeof position.coords.longitude === 'number'
        ) {
          return {
            lat: position.coords.latitude,
            lng: position.coords.longitude
          };
        }
        return null;
      } catch {
        return null;
      }
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      typeof navigator.geolocation.getCurrentPosition !== 'function'
    ) {
      return null;
    }

    return new Promise<GeoCoordinates | null>((resolve) => {
      try {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            resolve({
              lat: position.coords.latitude,
              lng: position.coords.longitude
            });
          },
          () => resolve(null),
          options
        );
      } catch {
        resolve(null);
      }
    });
  }
}
