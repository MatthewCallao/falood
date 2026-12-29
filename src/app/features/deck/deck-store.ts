import { Injectable, computed, signal } from '@angular/core';
import { MOCK_DISHES } from '../../core/data/mock-dishes';
import { Dish, DishMode, SwipeDirection, SwipeEvent } from '../../core/models/dish.model';
import { rankDishes, RankedDish, applyDiscoverSignal } from '../../core/scoring/dish-scoring';

const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
const QUEUE_KEY = 'falood-swipe-queue';

export interface SwipeHistoryEntry {
  dish: Dish;
  event: SwipeEvent;
}

@Injectable({ providedIn: 'root' })
export class DeckStore {
  readonly mode = signal<DishMode>('discover');
  readonly cards = signal<readonly RankedDish[]>(
    rankDishes(MOCK_DISHES)
  );
  readonly cardIndex = signal(0);
  readonly swipeCount = signal(0);
  readonly sessionCravings = signal<readonly Dish[]>([]);
  readonly showRecap = signal(false);
  readonly undoHistory = signal<readonly SwipeHistoryEntry[]>([]);

  private readonly cooldowns = new Map<string, number>();
  private readonly queueIds = new Set<string>();
  private readonly offlineQueue = signal<readonly SwipeEvent[]>(this.readQueue());

  readonly currentCard = computed(() => this.cards()[this.cardIndex()] ?? null);
  readonly visibleCards = computed(() => this.cards().slice(this.cardIndex(), this.cardIndex() + 3));
  readonly queueCount = computed(() => this.offlineQueue().length);

  setMode(mode: DishMode): void {
    this.mode.set(mode);
  }

  swipe(direction: SwipeDirection): SwipeEvent | null {
    const current = this.currentCard()?.dish;
    if (!current) {
      return null;
    }

    if (this.mode() === 'review' && (direction === 'left' || direction === 'right')) {
      const cooldownUntil = this.cooldowns.get(current.id);
      if (cooldownUntil && Date.now() < cooldownUntil) {
        return null;
      }
      this.cooldowns.set(current.id, Date.now() + COOLDOWN_MS);
    }

    const event: SwipeEvent = {
      swipeEventId: crypto.randomUUID(),
      dishId: current.id,
      mode: this.mode(),
      direction,
      occurredAt: Date.now()
    };

    if (this.mode() === 'discover') {
      const updated = applyDiscoverSignal(current, direction);
      this.cards.update((cards) =>
        cards.map((ranked) =>
          ranked.dish.id === current.id
            ? { ...ranked, dish: { ...ranked.dish, ...updated } }
            : ranked
        )
      );
    } else if (direction === 'left' || direction === 'right') {
      this.cards.update((cards) =>
        cards.map((ranked) => {
          if (ranked.dish.id !== current.id) {
            return ranked;
          }

          return {
            ...ranked,
            dish: {
              ...ranked.dish,
              publicLikes: ranked.dish.publicLikes + (direction === 'right' ? 1 : 0),
              publicPasses: ranked.dish.publicPasses + (direction === 'left' ? 1 : 0)
            }
          };
        })
      );
    }

    if (direction === 'right') {
      this.sessionCravings.update((items) => {
        const next = [current, ...items.filter((item) => item.id !== current.id)];
        return next.slice(0, 3);
      });
    }

    this.undoHistory.update((history) =>
      [{ dish: current, event }, ...history].slice(0, 3)
    );
    this.enqueue(event);
    this.cardIndex.update((index) => index + 1);
    this.swipeCount.update((count) => {
      const next = count + 1;
      if (next > 0 && next % 12 === 0) {
        this.showRecap.set(true);
      }
      return next;
    });

    return event;
  }

  undo(): boolean {
    const history = this.undoHistory();
    if (history.length === 0 || this.cardIndex() === 0) {
      return false;
    }

    const [entry, ...remaining] = history;
    this.cardIndex.update((index) => Math.max(0, index - 1));
    this.undoHistory.set(remaining);
    this.swipeCount.update((count) => Math.max(0, count - 1));

    if (entry.event.direction === 'right') {
      this.sessionCravings.update((items) =>
        items.filter((item) => item.id !== entry.dish.id)
      );
    }

    return true;
  }

  dismissRecap(): void {
    this.showRecap.set(false);
  }

  expandRadius(): void {
    this.showRecap.set(false);
  }

  flushQueue(): number {
    const queue = this.offlineQueue();
    if (queue.length === 0) {
      return 0;
    }

    const unique = new Map(queue.map((event) => [event.swipeEventId, event]));
    this.offlineQueue.set([]);
    this.queueIds.clear();
    localStorage.removeItem(QUEUE_KEY);
    return unique.size;
  }

  private enqueue(event: SwipeEvent): void {
    if (this.queueIds.has(event.swipeEventId)) {
      return;
    }

    this.queueIds.add(event.swipeEventId);
    this.offlineQueue.update((queue) => {
      const next = [...queue, event];
      localStorage.setItem(QUEUE_KEY, JSON.stringify(next));
      return next;
    });
  }

  private readQueue(): readonly SwipeEvent[] {
    if (typeof localStorage === 'undefined') {
      return [];
    }

    try {
      const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as SwipeEvent[];
      parsed.forEach((event) => this.queueIds.add(event.swipeEventId));
      return parsed;
    } catch {
      return [];
    }
  }
}
