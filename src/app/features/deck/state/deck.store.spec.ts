import { DishCandidate } from '../../../core/scoring/dish-ranking';
import { DeckStore } from './deck.store';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeCandidates(count: number, baseDistanceKm = 1): DishCandidate[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `dish-${i + 1}`,
    name: `Dish ${i + 1}`,
    restaurant: `Spot ${i + 1}`,
    neighborhood: 'Center',
    distanceKm: baseDistanceKm + i * 0.1,
    priceTier: 2,
    cuisineTags: ['savory'],
    dietaryTags: [],
    isOpenNow: true,
    venuePlaceId: `place-spot-${i + 1}`,
    source: 'curated'
  }));
}

describe('DeckStore (Slice 2)', () => {
  it('isolates discover swipes and up/down swipes from public scores', () => {
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const store = new DeckStore();
    store.seed({
      mode: 'discover',
      candidates: makeCandidates(4),
      nowFn: () => now
    });

    const first = store.activeCard()!;
    const initialScore = store.scoresByDishId()[first.candidate.id];

    store.swipe('right');
    expect(store.scoresByDishId()[first.candidate.id]).toEqual(initialScore);

    store.setMode('review');
    const second = store.activeCard()!;
    store.swipe('up');
    expect(store.scoresByDishId()[second.candidate.id].rawVoteCount).toBe(0);

    const third = store.activeCard()!;
    store.swipe('down');
    expect(store.scoresByDishId()[third.candidate.id].rawVoteCount).toBe(0);
  });

  it('enforces 30-day review cooldown after review right/left swipe', () => {
    let now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const store = new DeckStore();
    store.seed({
      mode: 'review',
      candidates: makeCandidates(2),
      nowFn: () => now
    });

    const swipedId = store.activeCard()!.candidate.id;
    store.swipe('right');

    expect(store.profile().recentlyReviewedDishIds[swipedId]).toBe(now);
    expect(store.scoresByDishId()[swipedId].rawVoteCount).toBe(1);

    store.continueNextRound();
    expect(store.rankedDeck().map((entry) => entry.candidate.id)).not.toContain(swipedId);

    now += 31 * DAY_MS;
    store.seed({
      nowFn: () => now
    });
    expect(store.rankedDeck().map((entry) => entry.candidate.id)).toContain(swipedId);
  });

  it('supports 3-step undo rollback across shortlist, exclusion, cooldown, and session state', () => {
    const now = Date.UTC(2026, 11, 28, 12, 0, 0);
    const store = new DeckStore();
    store.seed({
      mode: 'review',
      candidates: makeCandidates(5),
      nowFn: () => now
    });

    const firstId = store.activeCard()!.candidate.id;
    store.swipe('right');

    const secondId = store.activeCard()!.candidate.id;
    store.swipe('up');

    const thirdId = store.activeCard()!.candidate.id;
    store.swipe('down');

    expect(store.undoStack().length).toBe(3);
    expect(store.shortlistIds()).toContain(secondId);
    expect(store.profile().excludedDishIds).toContain(thirdId);
    expect(store.profile().recentlyReviewedDishIds[firstId]).toBe(now);
    expect(store.sessionCount()).toBe(3);

    // Undo step 1: revert exclusion
    expect(store.undo()?.event.dishId).toBe(thirdId);
    expect(store.profile().excludedDishIds).not.toContain(thirdId);
    expect(store.activeCard()?.candidate.id).toBe(thirdId);

    // Undo step 2: revert shortlist
    expect(store.undo()?.event.dishId).toBe(secondId);
    expect(store.shortlistIds()).not.toContain(secondId);
    expect(store.activeCard()?.candidate.id).toBe(secondId);

    // Undo step 3: revert review score & cooldown
    expect(store.undo()?.event.dishId).toBe(firstId);
    expect(store.profile().recentlyReviewedDishIds[firstId]).toBeUndefined();
    expect(store.scoresByDishId()[firstId].rawVoteCount).toBe(0);
    expect(store.sessionCount()).toBe(0);

    // Undo stack is capped at 3
    expect(store.undo()).toBeNull();
  });

  it('triggers recap at 12 swipes and tracks top 3 right-swipe cravings', () => {
    const store = new DeckStore();
    store.seed({
      mode: 'discover',
      candidates: makeCandidates(14),
      nowFn: () => Date.UTC(2026, 11, 28, 12, 0, 0)
    });

    const rightIds: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      const current = store.activeCard()!.candidate.id;
      if (i % 2 === 0) {
        rightIds.push(current);
        store.swipe('right');
      } else {
        store.swipe('left');
      }
    }

    expect(store.sessionCount()).toBe(11);
    expect(store.isRecapReady()).toBeFalse();

    const twelfth = store.activeCard()!.candidate.id;
    rightIds.push(twelfth);
    store.swipe('right');

    expect(store.sessionCount()).toBe(12);
    expect(store.isRecapReady()).toBeTrue();
    expect(store.topSessionCravings().map((c) => c.id)).toEqual(
      rightIds.slice(-3).reverse()
    );
    expect(store.visibleWindow().length).toBeLessThanOrEqual(5);

    store.continueNextRound();
    expect(store.sessionCount()).toBe(0);
    expect(store.isRecapReady()).toBeFalse();
  });

  it('expands search radius by 2 km by default and reveals further dishes', () => {
    const store = new DeckStore();
    const candidates: DishCandidate[] = [
      { ...makeCandidates(1)[0], id: 'near', distanceKm: 2 },
      { ...makeCandidates(1)[0], id: 'far', distanceKm: 4.5 }
    ];

    store.seed({
      mode: 'discover',
      candidates,
      profile: {
        tagWeights: {},
        blockedDietaryTags: [],
        maxPriceTier: 4,
        maxDistanceKm: 3,
        excludedDishIds: [],
        recentlyReviewedDishIds: {}
      },
      nowFn: () => Date.UTC(2026, 11, 28, 12, 0, 0)
    });

    expect(store.rankedDeck().map((entry) => entry.candidate.id)).toEqual(['near']);

    store.expandRadius(2);
    expect(store.profile().maxDistanceKm).toBe(5);
    expect(store.rankedDeck().map((entry) => entry.candidate.id)).toEqual(['near', 'far']);
  });
});
