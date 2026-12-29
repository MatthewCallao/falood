import {
  DEFAULT_SCORING_CONFIG,
  DishCandidate,
  ReviewSwipeEvent,
  UserTasteProfile,
  computeDishScore,
  rankDeckCandidates
} from './dish-ranking';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);

function makeEvent(
  index: number,
  overrides: Partial<ReviewSwipeEvent> = {}
): ReviewSwipeEvent {
  return {
    id: `evt-${index}`,
    dishId: 'dish-a',
    mode: 'review',
    direction: 'right',
    timestampMs: NOW,
    ...overrides
  };
}

function makeCandidate(overrides: Partial<DishCandidate> = {}): DishCandidate {
  return {
    id: 'dish-a',
    name: 'Dish A',
    restaurant: 'Kitchen A',
    neighborhood: 'Old Town',
    distanceKm: 1.5,
    priceTier: 2,
    cuisineTags: ['spicy'],
    dietaryTags: [],
    isOpenNow: true,
    venuePlaceId: 'place-kitchen-a',
    source: 'curated',
    ...overrides
  };
}

function makeProfile(overrides: Partial<UserTasteProfile> = {}): UserTasteProfile {
  return {
    tagWeights: {},
    blockedDietaryTags: [],
    maxPriceTier: 4,
    maxDistanceKm: 10,
    excludedDishIds: [],
    recentlyReviewedDishIds: {},
    ...overrides
  };
}

describe('dish-ranking', () => {
  it('isolates discover mode and up/down swipes from public score', () => {
    const events: ReviewSwipeEvent[] = [
      makeEvent(1, { mode: 'discover', direction: 'right' }),
      makeEvent(2, { mode: 'discover', direction: 'left' }),
      makeEvent(3, { mode: 'review', direction: 'up' }),
      makeEvent(4, { mode: 'review', direction: 'down' }),
      makeEvent(5, { dishId: 'dish-other', mode: 'review', direction: 'right' })
    ];

    const summary = computeDishScore('dish-a', events, NOW);

    expect(summary.rawVoteCount).toBe(0);
    expect(summary.weightedLikes).toBe(0);
    expect(summary.weightedPasses).toBe(0);
    expect(summary.score).toBeCloseTo(
      DEFAULT_SCORING_CONFIG.priorAlpha /
        (DEFAULT_SCORING_CONFIG.priorAlpha + DEFAULT_SCORING_CONFIG.priorBeta),
      6
    );
    expect(summary.badge).toBe('new');
  });

  it('applies Beta smoothing with priorAlpha=6 and priorBeta=4', () => {
    const empty = computeDishScore('dish-a', [], NOW);
    expect(empty.score).toBeCloseTo(0.6, 6);

    const singleLike = computeDishScore('dish-a', [makeEvent(1, { direction: 'right' })], NOW);
    expect(singleLike.score).toBeCloseTo(7 / 11, 6);

    const singlePass = computeDishScore('dish-a', [makeEvent(1, { direction: 'left' })], NOW);
    expect(singlePass.score).toBeCloseTo(6 / 11, 6);
  });

  it('applies exponential recency decay with 60-day half-life and optional verificationWeight', () => {
    const events: ReviewSwipeEvent[] = [
      makeEvent(1, { direction: 'right', timestampMs: NOW - 60 * DAY_MS }),
      makeEvent(2, {
        direction: 'left',
        timestampMs: NOW - 120 * DAY_MS,
        verificationWeight: 2
      })
    ];

    const summary = computeDishScore('dish-a', events, NOW);

    expect(summary.weightedLikes).toBeCloseTo(0.5, 6);
    expect(summary.weightedPasses).toBeCloseTo(0.5, 6);
    expect(summary.score).toBeCloseTo((6 + 0.5) / (10 + 1), 6);
  });

  it('assigns confidence badges at exact thresholds', () => {
    const newEvents = Array.from({ length: 9 }, (_, i) =>
      makeEvent(i, { direction: 'right', timestampMs: NOW - DAY_MS })
    );
    expect(computeDishScore('dish-a', newEvents, NOW).badge).toBe('new');

    const trendingEvents: ReviewSwipeEvent[] = [
      ...Array.from({ length: 7 }, (_, i) =>
        makeEvent(i, { direction: 'right', timestampMs: NOW - 5 * DAY_MS })
      ),
      ...Array.from({ length: 3 }, (_, i) =>
        makeEvent(10 + i, { direction: 'left', timestampMs: NOW - 5 * DAY_MS })
      )
    ];
    const trending = computeDishScore('dish-a', trendingEvents, NOW);
    expect(trending.rawVoteCount).toBe(10);
    expect(trending.recentVelocity21d).toBeCloseTo(0.7, 6);
    expect(trending.badge).toBe('trending');

    const lowVelocityEvents: ReviewSwipeEvent[] = [
      ...Array.from({ length: 6 }, (_, i) =>
        makeEvent(i, { direction: 'right', timestampMs: NOW - 5 * DAY_MS })
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        makeEvent(10 + i, { direction: 'left', timestampMs: NOW - 5 * DAY_MS })
      )
    ];
    expect(computeDishScore('dish-a', lowVelocityEvents, NOW).badge).toBe('new');

    const verifiedEvents = Array.from({ length: 50 }, (_, i) =>
      makeEvent(i, { direction: 'left', timestampMs: NOW - 10 * DAY_MS })
    );
    expect(computeDishScore('dish-a', verifiedEvents, NOW).badge).toBe('verified');
  });

  it('filters excluded dishes, dietary blocks, price tier, distance, and 30-day review cooldown', () => {
    const candidates: DishCandidate[] = [
      makeCandidate({ id: 'keep', distanceKm: 2, priceTier: 2, dietaryTags: ['vegetarian'] }),
      makeCandidate({ id: 'excluded' }),
      makeCandidate({ id: 'blocked-diet', dietaryTags: ['shellfish'] }),
      makeCandidate({ id: 'too-expensive', priceTier: 4 }),
      makeCandidate({ id: 'too-far', distanceKm: 7 }),
      makeCandidate({ id: 'in-cooldown' }),
      makeCandidate({ id: 'cooldown-expired' })
    ];

    const profile = makeProfile({
      excludedDishIds: ['excluded'],
      blockedDietaryTags: ['shellfish'],
      maxPriceTier: 3,
      maxDistanceKm: 5,
      recentlyReviewedDishIds: {
        'in-cooldown': NOW - 10 * DAY_MS,
        'cooldown-expired': NOW - 31 * DAY_MS
      }
    });

    const reviewRanked = rankDeckCandidates(candidates, {}, profile, {
      mode: 'review',
      nowMs: NOW
    });
    expect(reviewRanked.map((entry) => entry.candidate.id)).toEqual([
      'cooldown-expired',
      'keep'
    ]);

    const discoverRanked = rankDeckCandidates(candidates, {}, profile, {
      mode: 'discover',
      nowMs: NOW
    });
    expect(discoverRanked.map((entry) => entry.candidate.id)).toContain('in-cooldown');
  });

  it('caps sponsored boost at 0.15 and applies injectable jitterFn', () => {
    const candidates: DishCandidate[] = [
      makeCandidate({ id: 'sponsored', sponsoredBoost: 0.9, distanceKm: 2 }),
      makeCandidate({ id: 'organic', sponsoredBoost: 0, distanceKm: 2 })
    ];

    const ranked = rankDeckCandidates(candidates, {}, makeProfile(), {
      mode: 'discover',
      nowMs: NOW,
      jitterFn: (candidate) => (candidate.id === 'organic' ? 0.2 : 0)
    });

    const sponsoredEntry = ranked.find((item) => item.candidate.id === 'sponsored');
    const organicEntry = ranked.find((item) => item.candidate.id === 'organic');

    expect(sponsoredEntry?.breakdown.sponsoredBoost).toBe(0.15);
    expect(organicEntry?.breakdown.jitter).toBe(0.2);
    expect(ranked[0].candidate.id).toBe('organic');
  });
});
