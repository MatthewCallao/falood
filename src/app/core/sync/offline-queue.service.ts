import {
  Injectable,
  InjectionToken,
  OnDestroy,
  computed,
  inject,
  signal
} from '@angular/core';
import { SwipeDirection, SwipeMode } from '../scoring/dish-ranking';
import { NetworkService } from '../../platform/network.service';

export interface OutboxSwipePayload {
  readonly swipeEventId: string;
  readonly dishId: string;
  readonly mode: SwipeMode;
  readonly direction: SwipeDirection;
  readonly tags?: readonly string[];
  readonly createdAt: string;
}

export interface OutboxDishSubmissionPayload {
  readonly submissionEventId: string;
  readonly venuePlaceId?: string;
  readonly venueName: string;
  readonly areaHint?: string;
  readonly needsPlaceIdResolution?: boolean;
  readonly rawDishName: string;
  readonly pricePhp?: number;
  readonly dietaryTags?: readonly string[];
  readonly source: 'user';
  readonly createdAt: string;
}

export type OutboxItem =
  | {
      readonly kind: 'swipe';
      readonly idempotencyKey: string;
      readonly payload: OutboxSwipePayload;
    }
  | {
      readonly kind: 'submission';
      readonly idempotencyKey: string;
      readonly payload: OutboxDishSubmissionPayload;
    };

export interface OutboxFlushResult {
  readonly succeededKeys: readonly string[];
  readonly failedKeys: readonly string[];
}

export interface SyncTransport {
  flush(items: readonly OutboxItem[]): Promise<OutboxFlushResult>;
}

export const SYNC_TRANSPORT = new InjectionToken<SyncTransport>('SYNC_TRANSPORT', {
  providedIn: 'root',
  factory: () => ({
    flush: async (items) => ({
      succeededKeys: items.map((item) => item.idempotencyKey),
      failedKeys: []
    })
  })
});

export const OUTBOX_STORAGE_KEY = 'falood-offline-outbox-v1';

function readStoredOutbox(): readonly OutboxItem[] {
  if (typeof localStorage === 'undefined') {
    return [];
  }

  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return deduplicateItems(
      parsed.filter(
        (entry): entry is OutboxItem =>
          typeof entry === 'object' &&
          entry !== null &&
          typeof (entry as Partial<OutboxItem>).idempotencyKey === 'string' &&
          ((entry as Partial<OutboxItem>).kind === 'swipe' ||
            (entry as Partial<OutboxItem>).kind === 'submission')
      )
    );
  } catch {
    return [];
  }
}

function writeStoredOutbox(items: readonly OutboxItem[]): void {
  if (typeof localStorage === 'undefined') {
    return;
  }

  try {
    if (items.length === 0) {
      localStorage.removeItem(OUTBOX_STORAGE_KEY);
    } else {
      localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota or private mode failures
  }
}

function deduplicateItems(items: readonly OutboxItem[]): readonly OutboxItem[] {
  const seen = new Set<string>();
  const unique: OutboxItem[] = [];
  for (const item of items) {
    if (seen.has(item.idempotencyKey)) {
      continue;
    }
    seen.add(item.idempotencyKey);
    unique.push(item);
  }
  return unique;
}

@Injectable({ providedIn: 'root' })
export class OfflineQueueService implements OnDestroy {
  private readonly network = inject(NetworkService);
  private readonly transport = inject(SYNC_TRANSPORT);

  private readonly _items = signal<readonly OutboxItem[]>(readStoredOutbox());
  private readonly _isSyncing = signal<boolean>(false);
  private readonly _lastSyncedAt = signal<string | null>(null);
  private readonly unsubscribeReconnect: () => void;

  readonly items = this._items.asReadonly();
  readonly pendingCount = computed(() => this._items().length);
  readonly isSyncing = this._isSyncing.asReadonly();
  readonly lastSyncedAt = this._lastSyncedAt.asReadonly();

  constructor() {
    this.unsubscribeReconnect = this.network.onReconnect(() => {
      void this.flush();
    });
  }

  ngOnDestroy(): void {
    this.unsubscribeReconnect();
  }

  enqueueSwipe(payload: OutboxSwipePayload): boolean {
    const item: OutboxItem = {
      kind: 'swipe',
      idempotencyKey: payload.swipeEventId,
      payload
    };
    return this.enqueueItem(item);
  }

  enqueueSubmission(payload: OutboxDishSubmissionPayload): boolean {
    const item: OutboxItem = {
      kind: 'submission',
      idempotencyKey: payload.submissionEventId,
      payload
    };
    return this.enqueueItem(item);
  }

  attachSwipeTags(swipeEventId: string, tags: readonly string[]): boolean {
    let updated = false;
    const uniqueTags = Array.from(new Set(tags));

    this._items.update((current) => {
      const next = current.map((item) => {
        if (item.kind !== 'swipe' || item.idempotencyKey !== swipeEventId) {
          return item;
        }
        updated = true;
        return {
          ...item,
          payload: {
            ...item.payload,
            tags: uniqueTags
          }
        };
      });

      if (updated) {
        writeStoredOutbox(next);
      }
      return next;
    });

    return updated;
  }

  async flush(): Promise<OutboxFlushResult> {
    if (this._isSyncing() || !this.network.isOnline()) {
      return { succeededKeys: [], failedKeys: [] };
    }

    const deduped = deduplicateItems(this._items());
    if (deduped.length === 0) {
      return { succeededKeys: [], failedKeys: [] };
    }

    this._isSyncing.set(true);
    try {
      const result = await this.transport.flush(deduped);
      const succeededSet = new Set(result.succeededKeys);

      this._items.update((current) => {
        const remaining = current.filter(
          (item) => !succeededSet.has(item.idempotencyKey)
        );
        writeStoredOutbox(remaining);
        return remaining;
      });

      if (succeededSet.size > 0) {
        this._lastSyncedAt.set(new Date().toISOString());
      }

      return result;
    } catch {
      return {
        succeededKeys: [],
        failedKeys: deduped.map((item) => item.idempotencyKey)
      };
    } finally {
      this._isSyncing.set(false);
    }
  }

  clear(): void {
    this._items.set([]);
    writeStoredOutbox([]);
  }

  private enqueueItem(item: OutboxItem): boolean {
    const current = this._items();
    if (current.some((existing) => existing.idempotencyKey === item.idempotencyKey)) {
      return false;
    }

    const next = [...current, item];
    this._items.set(next);
    writeStoredOutbox(next);
    return true;
  }
}
