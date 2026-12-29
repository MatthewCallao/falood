import { Injectable, Optional, computed, signal } from '@angular/core';
import {
  MOCK_DISHES,
  MOCK_DISH_SCORES,
  MOCK_RECENTLY_REVIEWED_DISH_IDS
} from '../../../core/data/mock-dishes';
import {
  DishCandidate,
  DishScoreSummary,
  PartialScoringConfig,
  ReviewSwipeEvent,
  SwipeDirection,
  SwipeMode,
  UserTasteProfile,
  computeDishScore,
  rankDeckCandidates
} from '../../../core/scoring/dish-ranking';
import { OfflineQueueService } from '../../../core/sync/offline-queue.service';

const MAX_UNDO_STACK = 3;
const VISIBLE_WINDOW_SIZE = 3;
const RECAP_SWIPE_THRESHOLD = 12;
const MAX_SESSION_CRAVINGS = 3;

export interface UndoStackEntry {
  readonly event: ReviewSwipeEvent;
  readonly previousProfile: UserTasteProfile;
  readonly previousShortlistIds: readonly string[];
  readonly previousScoreSummary: DishScoreSummary | undefined;
  readonly previousDishEvents: readonly ReviewSwipeEvent[];
  readonly previousSessionSwipes: readonly ReviewSwipeEvent[];
  readonly previousSessionSeenIds: readonly string[];
}

export interface DeckStoreSeed {
  readonly mode?: SwipeMode;
  readonly candidates?: readonly DishCandidate[];
  readonly scoresByDishId?: Readonly<Record<string, DishScoreSummary>>;
  readonly eventsByDishId?: Readonly<Record<string, readonly ReviewSwipeEvent[]>>;
  readonly profile?: UserTasteProfile;
  readonly shortlistIds?: readonly string[];
  readonly sessionSwipes?: readonly ReviewSwipeEvent[];
  readonly scoringConfig?: PartialScoringConfig;
  readonly jitterFn?: (candidate: DishCandidate, index: number) => number;
  readonly nowFn?: () => number;
}

const DEFAULT_PROFILE: UserTasteProfile = {
  tagWeights: {},
  blockedDietaryTags: [],
  maxPriceTier: 4,
  maxDistanceKm: 6,
  excludedDishIds: [],
  recentlyReviewedDishIds: MOCK_RECENTLY_REVIEWED_DISH_IDS
};

function mapMockDishesToCandidates(): readonly DishCandidate[] {
  return MOCK_DISHES.map((dish) => ({
    id: dish.id,
    name: dish.name,
    restaurant: dish.restaurant,
    neighborhood: dish.neighborhood,
    distanceKm: dish.distanceKm,
    priceTier: dish.priceTier ?? 2,
    cuisineTags: dish.microTags,
    dietaryTags: dish.dietaryTags,
    isOpenNow: dish.openStatus === 'open',
    imageUrl: dish.imageUrl,
    reorderPercent: dish.reorderPercent,
    venuePlaceId: dish.venuePlaceId,
    venueName: dish.venueName ?? dish.restaurant,
    areaHint: dish.areaHint,
    needsPlaceIdResolution: dish.needsPlaceIdResolution,
    source: dish.source ?? 'curated'
  }));
}

function createInitialScores(
  candidates: readonly DishCandidate[],
  nowMs: number
): Readonly<Record<string, DishScoreSummary>> {
  const scores: Record<string, DishScoreSummary> = {};
  for (const candidate of candidates) {
    scores[candidate.id] = MOCK_DISH_SCORES[candidate.id] ?? computeDishScore(candidate.id, [], nowMs);
  }
  return scores;
}

function createEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function applyDiscoverTagDelta(
  tagWeights: Readonly<Record<string, number>>,
  tags: readonly string[],
  delta: number
): Readonly<Record<string, number>> {
  if (tags.length === 0 || delta === 0) {
    return tagWeights;
  }

  const next: Record<string, number> = { ...tagWeights };
  for (const tag of tags) {
    next[tag] = (next[tag] ?? 0) + delta;
  }
  return next;
}

@Injectable({ providedIn: 'root' })
export class DeckStore {
  private nowFn: () => number = () => Date.now();
  private scoringConfig: PartialScoringConfig | undefined;
  private jitterFn: ((candidate: DishCandidate, index: number) => number) | undefined;

  constructor(@Optional() private readonly offlineQueue?: OfflineQueueService) {}

  private readonly _mode = signal<SwipeMode>('discover');
  private readonly _candidates = signal<readonly DishCandidate[]>(
    mapMockDishesToCandidates()
  );
  private readonly _scoresByDishId = signal<Readonly<Record<string, DishScoreSummary>>>(
    createInitialScores(this._candidates(), this.nowFn())
  );
  private readonly _eventsByDishId = signal<Readonly<Record<string, readonly ReviewSwipeEvent[]>>>({});
  private readonly _profile = signal<UserTasteProfile>(DEFAULT_PROFILE);
  private readonly _sessionSwipes = signal<readonly ReviewSwipeEvent[]>([]);
  private readonly _sessionSeenIds = signal<readonly string[]>([]);
  private readonly _undoStack = signal<readonly UndoStackEntry[]>([]);
  private readonly _shortlistIds = signal<readonly string[]>([]);

  readonly mode = this._mode.asReadonly();
  readonly candidates = this._candidates.asReadonly();
  readonly scoresByDishId = this._scoresByDishId.asReadonly();
  readonly profile = this._profile.asReadonly();
  readonly sessionSwipes = this._sessionSwipes.asReadonly();
  readonly undoStack = this._undoStack.asReadonly();
  readonly shortlistIds = this._shortlistIds.asReadonly();

  readonly rankedDeck = computed(() => {
    const profile = this._profile();
    const seenIds = this._sessionSeenIds();
    const effectiveProfile: UserTasteProfile =
      seenIds.length > 0
        ? {
            ...profile,
            excludedDishIds: [...profile.excludedDishIds, ...seenIds]
          }
        : profile;

    return rankDeckCandidates(
      this._candidates(),
      this._scoresByDishId(),
      effectiveProfile,
      {
        mode: this._mode(),
        nowMs: this.nowFn(),
        config: this.scoringConfig,
        jitterFn: this.jitterFn
      }
    );
  });

  readonly visibleWindow = computed(() =>
    this.rankedDeck().slice(0, VISIBLE_WINDOW_SIZE)
  );

  readonly activeCard = computed(() => this.rankedDeck()[0] ?? null);

  readonly sessionCount = computed(() => this._sessionSwipes().length);

  readonly isRecapReady = computed(() => this.sessionCount() >= RECAP_SWIPE_THRESHOLD);

  readonly topSessionCravings = computed<readonly DishCandidate[]>(() => {
    const candidateMap = new Map(
      this._candidates().map((candidate) => [candidate.id, candidate])
    );
    const seen = new Set<string>();
    const cravings: DishCandidate[] = [];
    const swipes = this._sessionSwipes();

    for (let i = swipes.length - 1; i >= 0; i -= 1) {
      const swipe = swipes[i];
      if (swipe.direction !== 'right' || seen.has(swipe.dishId)) {
        continue;
      }

      const candidate = candidateMap.get(swipe.dishId);
      if (!candidate) {
        continue;
      }

      seen.add(swipe.dishId);
      cravings.push(candidate);
      if (cravings.length >= MAX_SESSION_CRAVINGS) {
        break;
      }
    }

    return cravings;
  });

  readonly isEmpty = computed(() => this.rankedDeck().length === 0);

  seed(state: DeckStoreSeed): void {
    if (state.nowFn) {
      this.nowFn = state.nowFn;
    }
    if (state.scoringConfig !== undefined) {
      this.scoringConfig = state.scoringConfig;
    }
    if (state.jitterFn !== undefined) {
      this.jitterFn = state.jitterFn;
    }
    if (state.mode !== undefined) {
      this._mode.set(state.mode);
    }
    if (state.candidates !== undefined) {
      this._candidates.set(state.candidates);
    }
    if (state.eventsByDishId !== undefined) {
      this._eventsByDishId.set(state.eventsByDishId);
    }
    if (state.scoresByDishId !== undefined) {
      this._scoresByDishId.set(state.scoresByDishId);
    } else if (state.candidates !== undefined) {
      this._scoresByDishId.set(createInitialScores(state.candidates, this.nowFn()));
    }
    if (state.profile !== undefined) {
      this._profile.set(state.profile);
    }
    if (state.shortlistIds !== undefined) {
      this._shortlistIds.set(state.shortlistIds);
    }
    if (state.sessionSwipes !== undefined) {
      this._sessionSwipes.set(state.sessionSwipes);
    }
    this._sessionSeenIds.set([]);
    this._undoStack.set([]);
  }

  setMode(mode: SwipeMode): void {
    this._mode.set(mode);
  }

  swipe(direction: SwipeDirection, tags?: readonly string[]): ReviewSwipeEvent | null {
    const active = this.activeCard();
    if (!active) {
      return null;
    }

    const candidate = active.candidate;
    const dishId = candidate.id;
    const mode = this._mode();
    const timestampMs = this.nowFn();

    const event: ReviewSwipeEvent = {
      id: createEventId(),
      dishId,
      mode,
      direction,
      timestampMs,
      tags
    };

    const previousProfile = this._profile();
    const previousShortlistIds = this._shortlistIds();
    const previousScoreSummary = this._scoresByDishId()[dishId];
    const previousDishEvents = this._eventsByDishId()[dishId] ?? [];
    const previousSessionSwipes = this._sessionSwipes();
    const previousSessionSeenIds = this._sessionSeenIds();

    const undoEntry: UndoStackEntry = {
      event,
      previousProfile,
      previousShortlistIds,
      previousScoreSummary,
      previousDishEvents,
      previousSessionSwipes,
      previousSessionSeenIds
    };

    const uniqueTags = Array.from(
      new Set([...candidate.cuisineTags, ...(tags ?? [])])
    );

    let nextProfile: UserTasteProfile = previousProfile;
    let nextShortlistIds = previousShortlistIds;

    if (direction === 'up') {
      if (!previousShortlistIds.includes(dishId)) {
        nextShortlistIds = [...previousShortlistIds, dishId];
      }
      if (mode === 'discover') {
        nextProfile = {
          ...nextProfile,
          tagWeights: applyDiscoverTagDelta(nextProfile.tagWeights, uniqueTags, 0.15)
        };
      }
    } else if (direction === 'down') {
      if (!previousProfile.excludedDishIds.includes(dishId)) {
        nextProfile = {
          ...nextProfile,
          excludedDishIds: [...nextProfile.excludedDishIds, dishId]
        };
      }
    } else if (mode === 'discover') {
      const delta = direction === 'right' ? 0.25 : -0.15;
      nextProfile = {
        ...nextProfile,
        tagWeights: applyDiscoverTagDelta(nextProfile.tagWeights, uniqueTags, delta)
      };
    } else {
      const nextDishEvents = [...previousDishEvents, event];
      const nextScore = computeDishScore(
        dishId,
        nextDishEvents,
        timestampMs,
        this.scoringConfig
      );

      this._eventsByDishId.update((map) => ({
        ...map,
        [dishId]: nextDishEvents
      }));
      this._scoresByDishId.update((map) => ({
        ...map,
        [dishId]: nextScore
      }));

      nextProfile = {
        ...nextProfile,
        recentlyReviewedDishIds: {
          ...nextProfile.recentlyReviewedDishIds,
          [dishId]: timestampMs
        }
      };
    }

    this._profile.set(nextProfile);
    this._shortlistIds.set(nextShortlistIds);
    this._sessionSwipes.set([...previousSessionSwipes, event]);
    this._sessionSeenIds.set([...previousSessionSeenIds, dishId]);
    this._undoStack.update((stack) => [undoEntry, ...stack].slice(0, MAX_UNDO_STACK));

    this.offlineQueue?.enqueueSwipe({
      swipeEventId: event.id,
      dishId: event.dishId,
      mode: event.mode,
      direction: event.direction,
      tags: event.tags,
      createdAt: new Date(event.timestampMs).toISOString()
    });

    return event;
  }

  undo(): UndoStackEntry | null {
    const stack = this._undoStack();
    if (stack.length === 0) {
      return null;
    }

    const [entry, ...remaining] = stack;
    const dishId = entry.event.dishId;

    this._profile.set(entry.previousProfile);
    this._shortlistIds.set(entry.previousShortlistIds);
    this._sessionSwipes.set(entry.previousSessionSwipes);
    this._sessionSeenIds.set(entry.previousSessionSeenIds);

    this._eventsByDishId.update((map) => ({
      ...map,
      [dishId]: entry.previousDishEvents
    }));

    this._scoresByDishId.update((map) => {
      const next = { ...map };
      if (entry.previousScoreSummary === undefined) {
        delete next[dishId];
      } else {
        next[dishId] = entry.previousScoreSummary;
      }
      return next;
    });

    this._undoStack.set(remaining);
    return entry;
  }

  continueNextRound(): void {
    this._sessionSwipes.set([]);
    this._sessionSeenIds.set([]);
    this._undoStack.set([]);
  }

  expandRadius(deltaKm = 2): void {
    this._profile.update((profile) => ({
      ...profile,
      maxDistanceKm: Math.max(0, profile.maxDistanceKm + deltaKm)
    }));
  }

  relaxFilters(): void {
    this._sessionSeenIds.set([]);
    this._profile.update((profile) => ({
      ...profile,
      blockedDietaryTags: [],
      maxPriceTier: 4,
      maxDistanceKm: Math.max(profile.maxDistanceKm, 12),
      excludedDishIds: [],
      recentlyReviewedDishIds: {}
    }));
  }
}
