import { TestBed } from '@angular/core/testing';
import { GeolocationService } from './geolocation.service';
import { HapticsService } from './haptics.service';
import { NetworkService } from './network.service';

describe('Platform Facades (Slice 3)', () => {
  describe('HapticsService', () => {
    it('falls back safely in web/browser without crashing', async () => {
      const service = new HapticsService();
      await expectAsync(service.impactLight()).toBeResolved();
      await expectAsync(service.impactMedium()).toBeResolved();
      await expectAsync(service.notificationSuccess()).toBeResolved();
    });
  });

  describe('GeolocationService', () => {
    it('returns null safely when browser geolocation is denied or unavailable', async () => {
      const service = new GeolocationService();
      const geo = navigator.geolocation;

      if (geo && typeof geo.getCurrentPosition === 'function') {
        spyOn(geo, 'getCurrentPosition').and.callFake((_success, error) => {
          error?.({
            code: 1,
            message: 'Permission denied',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3
          } as GeolocationPositionError);
        });
      }

      const result = await service.getCurrentPosition();
      expect(result).toBeNull();
    });

    it('returns { lat, lng } from browser geolocation fallback when permitted', async () => {
      const service = new GeolocationService();
      const originalGeo = navigator.geolocation;

      const mockGeo: Pick<Geolocation, 'getCurrentPosition'> = {
        getCurrentPosition: (success) => {
          success({
            coords: {
              latitude: 14.5995,
              longitude: 120.9842,
              accuracy: 10,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({})
            },
            timestamp: Date.now(),
            toJSON: () => ({})
          } as GeolocationPosition);
        }
      };

      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: mockGeo
      });

      try {
        const result = await service.getCurrentPosition();
        expect(result).toEqual({ lat: 14.5995, lng: 120.9842 });
      } finally {
        Object.defineProperty(navigator, 'geolocation', {
          configurable: true,
          value: originalGeo
        });
      }
    });
  });

  describe('NetworkService', () => {
    it('tracks online/offline events and invokes reconnect listeners only on offline -> online', () => {
      TestBed.configureTestingModule({
        providers: [NetworkService]
      });
      const service = TestBed.inject(NetworkService);

      let reconnectCalls = 0;
      const unsubscribe = service.onReconnect(() => {
        reconnectCalls += 1;
      });

      window.dispatchEvent(new Event('offline'));
      expect(service.isOnline()).toBeFalse();
      expect(reconnectCalls).toBe(0);

      // Repeated online transition triggers reconnect exactly once
      window.dispatchEvent(new Event('online'));
      expect(service.isOnline()).toBeTrue();
      expect(reconnectCalls).toBe(1);

      window.dispatchEvent(new Event('online'));
      expect(reconnectCalls).toBe(1);

      unsubscribe();
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      expect(reconnectCalls).toBe(1);
    });
  });
});
