import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NetworkReconnectListener, NetworkService } from '../../platform/network.service';
import {
  OUTBOX_STORAGE_KEY,
  OfflineQueueService,
  OutboxItem,
  SYNC_TRANSPORT,
  SyncTransport
} from './offline-queue.service';
import { DeckStore } from '../../features/deck/state/deck.store';

class MockNetworkService {
  private readonly _isOnline = signal<boolean>(false);
  private readonly listeners = new Set<NetworkReconnectListener>();

  readonly isOnline = this._isOnline.asReadonly();

  onReconnect(listener: NetworkReconnectListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setOnline(next: boolean): void {
    const prev = this._isOnline();
    this._isOnline.set(next);
    if (!prev && next) {
      for (const listener of Array.from(this.listeners)) {
        listener();
      }
    }
  }
}

describe('OfflineQueueService (Slice 3)', () => {
  let network: MockNetworkService;
  let flushSpy: jasmine.Spy<SyncTransport['flush']>;
  let service: OfflineQueueService;

  beforeEach(() => {
    localStorage.removeItem(OUTBOX_STORAGE_KEY);
    network = new MockNetworkService();
    flushSpy = jasmine.createSpy<SyncTransport['flush']>('flush').and.callFake(
      async (items: readonly OutboxItem[]) => ({
        succeededKeys: items.map((item) => item.idempotencyKey),
        failedKeys: []
      })
    );

    TestBed.configureTestingModule({
      providers: [
        OfflineQueueService,
        DeckStore,
        { provide: NetworkService, useValue: network },
        { provide: SYNC_TRANSPORT, useValue: { flush: flushSpy } }
      ]
    });

    service = TestBed.inject(OfflineQueueService);
  });

  afterEach(() => {
    localStorage.removeItem(OUTBOX_STORAGE_KEY);
  });

  it('enqueues both swipeEventId and submissionEventId offline and rejects duplicate keys', () => {
    const swipePayload = {
      swipeEventId: 'swipe-uuid-1',
      dishId: 'dish-1',
      mode: 'review' as const,
      direction: 'right' as const,
      tags: ['spicy'],
      createdAt: '2026-12-28T22:00:00.000Z'
    };

    const submissionPayload = {
      submissionEventId: 'submission-uuid-1',
      venuePlaceId: 'place-ramen-house',
      venueName: 'Ramen House',
      rawDishName: 'Tantanmen Ramen',
      pricePhp: 420,
      dietaryTags: ['spicy'],
      source: 'user' as const,
      createdAt: '2026-12-28T22:01:00.000Z'
    };

    expect(service.enqueueSwipe(swipePayload)).toBeTrue();
    expect(service.enqueueSwipe(swipePayload)).toBeFalse();

    expect(service.enqueueSubmission(submissionPayload)).toBeTrue();
    expect(service.enqueueSubmission(submissionPayload)).toBeFalse();

    expect(service.pendingCount()).toBe(2);
    expect(localStorage.getItem(OUTBOX_STORAGE_KEY)).toContain('swipe-uuid-1');
    expect(localStorage.getItem(OUTBOX_STORAGE_KEY)).toContain('submission-uuid-1');
  });

  it('flushes automatically on reconnect, removing succeeded items and retaining failed ones', async () => {
    service.enqueueSwipe({
      swipeEventId: 'swipe-ok',
      dishId: 'dish-1',
      mode: 'discover',
      direction: 'right',
      createdAt: '2026-12-28T22:00:00.000Z'
    });
    service.enqueueSubmission({
      submissionEventId: 'sub-fail',
      venueName: 'New Mall Food Hall Stall',
      areaHint: 'North Wing 2F',
      needsPlaceIdResolution: true,
      rawDishName: 'Sisig Rice',
      source: 'user',
      createdAt: '2026-12-28T22:01:00.000Z'
    });

    flushSpy.and.resolveTo({
      succeededKeys: ['swipe-ok'],
      failedKeys: ['sub-fail']
    });

    network.setOnline(true);
    await Promise.resolve();
    await Promise.resolve();

    expect(flushSpy).toHaveBeenCalledTimes(1);
    expect(service.pendingCount()).toBe(1);
    expect(service.items()[0].idempotencyKey).toBe('sub-fail');
    expect(service.lastSyncedAt()).not.toBeNull();
    expect(service.isSyncing()).toBeFalse();

    const stored = JSON.parse(localStorage.getItem(OUTBOX_STORAGE_KEY) ?? '[]') as OutboxItem[];
    expect(stored.map((item) => item.idempotencyKey)).toEqual(['sub-fail']);
  });

  it('receives swipe events enqueued optimistically from DeckStore.swipe()', () => {
    const store = TestBed.inject(DeckStore);
    const activeBefore = store.activeCard();
    expect(activeBefore).not.toBeNull();

    const event = store.swipe('right', ['savory']);
    expect(event).not.toBeNull();
    expect(store.activeCard()?.candidate.id).not.toBe(activeBefore?.candidate.id);
    expect(service.pendingCount()).toBe(1);
    expect(service.items()[0].kind).toBe('swipe');
    expect(service.items()[0].idempotencyKey).toBe(event!.id);
  });
});
