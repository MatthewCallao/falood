import { Dish, SwipeDirection } from '../models/dish.model';

export interface RankedDish {
  dish: Dish;
  score: number;
  groupMatch: number;
}

export function bayesianDishScore(likes: number, passes: number, priorStrength = 12): number {
  const impressions = likes + passes;
  if (impressions === 0) {
    return 0.5;
  }

  return (likes + priorStrength * 0.5) / (impressions + priorStrength);
}

export function rankDishes(dishes: readonly Dish[]): readonly RankedDish[] {
  return [...dishes]
    .map((dish) => {
      const score = bayesianDishScore(dish.publicLikes, dish.publicPasses);
      const match = Math.round(
        55 + dish.discoverAffinity * 35 - Math.max(0, dish.distanceKm - 2) * 2
      );

      return {
        dish,
        score,
        groupMatch: Math.max(0, Math.min(100, match))
      };
    })
    .sort((a, b) => b.score - a.score || b.groupMatch - a.groupMatch);
}

export function applyDiscoverSignal(
  dish: Dish,
  direction: SwipeDirection
): Pick<Dish, 'discoverAffinity'> {
  const delta: Record<SwipeDirection, number> = {
    left: -0.04,
    right: 0.06,
    up: 0.08,
    down: 0
  };

  return {
    discoverAffinity: Math.max(0, Math.min(1, dish.discoverAffinity + delta[direction]))
  };
}
