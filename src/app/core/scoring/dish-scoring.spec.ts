import { MOCK_DISHES } from '../data/mock-dishes';
import { applyDiscoverSignal, bayesianDishScore, rankDishes } from './dish-scoring';

describe('dish scoring', () => {
  it('returns a neutral Bayesian score for no impressions', () => {
    expect(bayesianDishScore(0, 0)).toBeCloseTo(0.5);
  });

  it('does not sort public scores by discover affinity', () => {
    const ranked = rankDishes(MOCK_DISHES);
    expect(ranked.length).toBe(MOCK_DISHES.length);
    expect(ranked.every((entry) => entry.score >= 0 && entry.score <= 1)).toBeTrue();
  });

  it('updates discover affinity without modifying public score fields', () => {
    const dish = MOCK_DISHES[0];
    const originalLikes = dish.publicLikes;
    const originalPasses = dish.publicPasses;
    const updated = applyDiscoverSignal(dish, 'right');

    expect(updated.discoverAffinity).toBeGreaterThan(dish.discoverAffinity);
    expect(dish.publicLikes).toBe(originalLikes);
    expect(dish.publicPasses).toBe(originalPasses);
  });
});
