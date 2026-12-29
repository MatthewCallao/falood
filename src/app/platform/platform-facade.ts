import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';

export interface PlatformStatus {
  isNative: boolean;
  platform: 'ios' | 'android' | 'web';
}

@Injectable({ providedIn: 'root' })
export class PlatformFacade {
  private readonly capacitorPlatform = Capacitor.getPlatform();

  readonly status: PlatformStatus = {
    isNative: Capacitor.isNativePlatform(),
    platform: this.capacitorPlatform === 'ios' || this.capacitorPlatform === 'android'
      ? this.capacitorPlatform
      : 'web'
  };

  async share(payload: ShareData): Promise<boolean> {
    if (typeof navigator.share === 'function') {
      await navigator.share(payload);
      return true;
    }

    return false;
  }

  async openExternalUrl(url: string): Promise<void> {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}
