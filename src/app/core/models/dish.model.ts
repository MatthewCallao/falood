export type DishMode = 'discover' | 'review';

export type ConfidenceBadge = 'new' | 'trending' | 'verified';

export interface Dish {
  id: string;
  name: string;
  restaurant: string;
  neighborhood: string;
  distanceKm: number;
  imageUrl: string;
  imageAspectRatio: '4:5';
  openStatus: 'open' | 'closed';
  confidence: ConfidenceBadge;
  reorderPercent: number;
  microTags: readonly string[];
  publicLikes: number;
  publicPasses: number;
  discoverAffinity: number;
  dietaryTags: readonly string[];
  venuePlaceId?: string;
  venueName?: string;
  areaHint?: string;
  needsPlaceIdResolution?: boolean;
  source?: 'curated' | 'user';
  pricePhp?: number;
  priceTier?: 1 | 2 | 3 | 4;
}

export type SwipeDirection = 'left' | 'right' | 'up' | 'down';

export interface SwipeEvent {
  swipeEventId: string;
  dishId: string;
  mode: DishMode;
  direction: SwipeDirection;
  occurredAt: number;
}
