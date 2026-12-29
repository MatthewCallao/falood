export type SwipeMode = 'discover' | 'review';

export type SwipeDirection = 'right' | 'left' | 'up' | 'down';

export type ConfidenceBadge = 'new' | 'trending' | 'verified';

export interface ReviewSwipeEvent {
  readonly id: string;
  readonly dishId: string;
  readonly mode: SwipeMode;
  readonly direction: SwipeDirection;
  readonly timestampMs: number;
  readonly tags?: readonly string[];
  readonly verificationWeight?: number;
}

export interface DishCandidate {
  readonly id: string;
  readonly name: string;
  readonly restaurant: string;
  readonly neighborhood: string;
  readonly distanceKm: number;
  readonly priceTier: 1 | 2 | 3 | 4;
  readonly cuisineTags: readonly string[];
  readonly dietaryTags: readonly string[];
  readonly isOpenNow: boolean;
  readonly sponsoredBoost?: number;
  readonly imageUrl?: string;
  readonly reorderPercent?: number;
  readonly venuePlaceId?: string;
  readonly venueName?: string;
  readonly areaHint?: string;
  readonly needsPlaceIdResolution?: boolean;
  readonly source: 'curated' | 'user';
}

export interface UserTasteProfile {
  readonly tagWeights: Readonly<Record<string, number>>;
  readonly blockedDietaryTags: readonly string[];
  readonly maxPriceTier: number;
  readonly maxDistanceKm: number;
  readonly excludedDishIds: readonly string[];
  readonly recentlyReviewedDishIds: Readonly<Record<string, number>>;
}

export interface DishScoreSummary {
  readonly dishId: string;
  readonly score: number;
  readonly rawVoteCount: number;
  readonly weightedLikes: number;
  readonly weightedPasses: number;
  readonly recentVelocity21d: number;
  readonly recentVoteCount21d: number;
  readonly badge: ConfidenceBadge;
}

export interface ScoringWeights {
  readonly publicScore: number;
  readonly tagAffinity: number;
  readonly distance: number;
}

export interface ScoringConfig {
  readonly priorAlpha: number;
  readonly priorBeta: number;
  readonly halfLifeDays: number;
  readonly verifiedMinVotes: number;
  readonly trendingMinVotes: number;
  readonly trendingWindowDays: number;
  readonly trendingMinVelocity: number;
  readonly cooldownDays: number;
  readonly maxSponsoredBoost: number;
  readonly weights: ScoringWeights;
}

export type PartialScoringConfig = Omit<Partial<ScoringConfig>, 'weights'> & {
  readonly weights?: Partial<ScoringWeights>;
};

export interface RankedDishCandidate {
  readonly candidate: DishCandidate;
  readonly scoreSummary: DishScoreSummary;
  readonly rankScore: number;
  readonly breakdown: {
    readonly publicScore: number;
    readonly tagAffinity: number;
    readonly distanceScore: number;
    readonly sponsoredBoost: number;
    readonly jitter: number;
  };
}

export interface RankDeckOptions {
  readonly mode: SwipeMode;
  readonly nowMs?: number;
  readonly config?: PartialScoringConfig;
  readonly jitterFn?: (candidate: DishCandidate, index: number) => number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_SCORING_CONFIG: ScoringConfig = {
  priorAlpha: 6,
  priorBeta: 4,
  halfLifeDays: 60,
  verifiedMinVotes: 50,
  trendingMinVotes: 10,
  trendingWindowDays: 21,
  trendingMinVelocity: 0.65,
  cooldownDays: 30,
  maxSponsoredBoost: 0.15,
  weights: {
    publicScore: 0.55,
    tagAffinity: 0.3,
    distance: 0.15
  }
};

function mergeConfig(overrides?: PartialScoringConfig): ScoringConfig {
  if (!overrides) {
    return DEFAULT_SCORING_CONFIG;
  }

  return {
    ...DEFAULT_SCORING_CONFIG,
    ...overrides,
    weights: {
      ...DEFAULT_SCORING_CONFIG.weights,
      ...overrides.weights
    }
  };
}

function sigmoid(value: number): number {
  return 1 / (1 + Math.exp(-value));
}

function resolveBadge(
  rawVoteCount: number,
  recentVelocity21d: number,
  cfg: ScoringConfig
): ConfidenceBadge {
  if (rawVoteCount >= cfg.verifiedMinVotes) {
    return 'verified';
  }

  if (
    rawVoteCount >= cfg.trendingMinVotes &&
    recentVelocity21d >= cfg.trendingMinVelocity
  ) {
    return 'trending';
  }

  return 'new';
}

export function computeDishScore(
  dishId: string,
  events: readonly ReviewSwipeEvent[],
  nowMs: number,
  config?: PartialScoringConfig
): DishScoreSummary {
  const cfg = mergeConfig(config);
  let rawVoteCount = 0;
  let weightedLikes = 0;
  let weightedPasses = 0;
  let recentVoteCount21d = 0;
  let recentWeightedLikes21d = 0;
  let recentWeightedTotal21d = 0;

  for (const event of events) {
    if (event.dishId !== dishId) {
      continue;
    }

    if (event.mode !== 'review') {
      continue;
    }

    if (event.direction !== 'right' && event.direction !== 'left') {
      continue;
    }

    const ageDays = Math.max(0, (nowMs - event.timestampMs) / MS_PER_DAY);
    const decay = Math.pow(0.5, ageDays / cfg.halfLifeDays);
    const verificationWeight = Math.max(0, event.verificationWeight ?? 1);
    const weight = decay * verificationWeight;

    rawVoteCount += 1;
    if (event.direction === 'right') {
      weightedLikes += weight;
    } else {
      weightedPasses += weight;
    }

    if (event.timestampMs <= nowMs && ageDays <= cfg.trendingWindowDays) {
      recentVoteCount21d += 1;
      recentWeightedTotal21d += weight;
      if (event.direction === 'right') {
        recentWeightedLikes21d += weight;
      }
    }
  }

  const score =
    (cfg.priorAlpha + weightedLikes) /
    (cfg.priorAlpha + cfg.priorBeta + weightedLikes + weightedPasses);

  const recentVelocity21d =
    recentWeightedTotal21d > 0 ? recentWeightedLikes21d / recentWeightedTotal21d : 0;

  return {
    dishId,
    score,
    rawVoteCount,
    weightedLikes,
    weightedPasses,
    recentVelocity21d,
    recentVoteCount21d,
    badge: resolveBadge(rawVoteCount, recentVelocity21d, cfg)
  };
}

export function rankDeckCandidates(
  candidates: readonly DishCandidate[],
  scoresByDishId: Readonly<Record<string, DishScoreSummary>>,
  profile: UserTasteProfile,
  options: RankDeckOptions
): readonly RankedDishCandidate[] {
  const cfg = mergeConfig(options.config);
  const nowMs = options.nowMs ?? Date.now();
  const cooldownMs = cfg.cooldownDays * MS_PER_DAY;

  const excludedSet = new Set(profile.excludedDishIds);
  const blockedDietarySet = new Set(
    profile.blockedDietaryTags.map((tag) => tag.toLowerCase())
  );

  const eligible = candidates.filter((candidate) => {
    if (excludedSet.has(candidate.id)) {
      return false;
    }

    if (candidate.priceTier > profile.maxPriceTier) {
      return false;
    }

    if (candidate.distanceKm > profile.maxDistanceKm) {
      return false;
    }

    if (
      candidate.dietaryTags.some((tag) => blockedDietarySet.has(tag.toLowerCase()))
    ) {
      return false;
    }

    if (options.mode === 'review') {
      const reviewedAt = profile.recentlyReviewedDishIds[candidate.id];
      if (reviewedAt !== undefined && nowMs - reviewedAt < cooldownMs) {
        return false;
      }
    }

    return true;
  });

  const ranked = eligible.map((candidate, index): RankedDishCandidate => {
    const scoreSummary =
      scoresByDishId[candidate.id] ??
      computeDishScore(candidate.id, [], nowMs, cfg);

    const tagWeightSum = candidate.cuisineTags.reduce(
      (sum, tag) => sum + (profile.tagWeights[tag] ?? 0),
      0
    );
    const tagAffinity = sigmoid(tagWeightSum);

    const distanceScore =
      profile.maxDistanceKm > 0
        ? Math.max(0, Math.min(1, 1 - candidate.distanceKm / profile.maxDistanceKm))
        : 0;

    const sponsoredBoost = Math.max(
      0,
      Math.min(cfg.maxSponsoredBoost, candidate.sponsoredBoost ?? 0)
    );

    const jitter = options.jitterFn ? options.jitterFn(candidate, index) : 0;

    const rankScore =
      cfg.weights.publicScore * scoreSummary.score +
      cfg.weights.tagAffinity * tagAffinity +
      cfg.weights.distance * distanceScore +
      sponsoredBoost +
      jitter;

    return {
      candidate,
      scoreSummary,
      rankScore,
      breakdown: {
        publicScore: scoreSummary.score,
        tagAffinity,
        distanceScore,
        sponsoredBoost,
        jitter
      }
    };
  });

  return ranked.sort(
    (a, b) =>
      b.rankScore - a.rankScore ||
      b.scoreSummary.score - a.scoreSummary.score ||
      a.candidate.distanceKm - b.candidate.distanceKm ||
      a.candidate.id.localeCompare(b.candidate.id)
  );
}
