import { DeckStore } from './deck-store';

describe('DeckStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does not count Discover swipes in public score fields', () => {
    const store = new DeckStore();
    const swipedDish = store.currentCard()?.dish;
    const beforeLikes = swipedDish?.publicLikes ?? 0;
    const beforePasses = swipedDish?.publicPasses ?? 0;

    store.setMode('discover');
    store.swipe('right');

    expect(store.undoHistory()[0].dish.publicLikes).toBe(beforeLikes);
    expect(store.undoHistory()[0].dish.publicPasses).toBe(beforePasses);
  });

  it('can undo up to three previous cards', () => {
    const store = new DeckStore();
    store.swipe('right');
    store.swipe('left');
    store.swipe('up');

    expect(store.undo()).toBeTrue();
    expect(store.undo()).toBeTrue();
    expect(store.undo()).toBeTrue();
    expect(store.undo()).toBeFalse();
  });

  it('deduplicates identical queue events', () => {
    const store = new DeckStore();
    store.swipe('right');

    expect(store.queueCount()).toBe(1);
    expect(store.flushQueue()).toBe(1);
    expect(store.queueCount()).toBe(0);
  });
});
