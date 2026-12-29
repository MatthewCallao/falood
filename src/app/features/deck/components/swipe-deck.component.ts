import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  inject,
  input,
  output,
  signal
} from '@angular/core';
import {
  DishCandidate,
  RankedDishCandidate,
  SwipeDirection,
  SwipeMode
} from '../../../core/scoring/dish-ranking';
import { HapticsService } from '../../../platform/haptics.service';

const SWIPE_THRESHOLD_PX = 82;
const TAP_TOLERANCE_PX = 10;
const EXIT_ANIMATION_MS = 185;

@Component({
  selector: 'app-swipe-deck',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <div class="swipe-stack" role="region" aria-label="Dish card deck">
      @for (entry of cards(); track entry.candidate.id; let i = $index) {
        <article
          class="swipe-card"
          [class.is-top]="i === 0"
          [class.is-dragging]="i === 0 && dragging()"
          [class.is-leaving]="i === 0 && leavingDirection() !== null"
          [style.z-index]="cards().length - i"
          [style.opacity]="i === 0 ? 1 : i === 1 ? 0.94 : 0.86"
          [style.transform]="cardStyleTransform(i)"
          (pointerdown)="i === 0 ? onPointerDown($event) : null"
          (pointermove)="i === 0 ? onPointerMove($event) : null"
          (pointerup)="i === 0 ? onPointerUp($event) : null"
          (pointercancel)="i === 0 ? resetDrag() : null"
        >
          <!-- Evict off-screen images: mount image only for top 2 cards -->
          @if (i < 2 && entry.candidate.imageUrl && !hasImageFailed(entry.candidate.id)) {
            <img
              [src]="entry.candidate.imageUrl"
              [alt]="entry.candidate.name + ' from ' + entry.candidate.restaurant"
              referrerpolicy="no-referrer"
              draggable="false"
              loading="eager"
              (error)="onImageError(entry.candidate.id)"
            />
          } @else {
            <div class="swipe-card-fallback" aria-hidden="true">
              <span>{{ entry.candidate.restaurant }}</span>
            </div>
          }

          <div class="swipe-scrim-top"></div>
          <div class="swipe-scrim-bottom"></div>

          <div class="swipe-card-top">
            <span class="meta-inline">
              {{ entry.candidate.distanceKm | number: '1.1-1' }} km
              <span class="meta-sep" aria-hidden="true">·</span>
              {{ entry.candidate.isOpenNow ? 'Open now' : 'Opens later' }}
            </span>
            <span class="meta-inline meta-confidence" [attr.data-badge]="entry.scoreSummary.badge">
              {{ entry.scoreSummary.badge }}
            </span>
          </div>

          @if (i === 0) {
            <div
              class="swipe-stamp stamp-crave"
              [style.opacity]="stampDirection() === 'right' ? stampOpacity() : 0"
            >
              CRAVE
            </div>
            <div
              class="swipe-stamp stamp-skip"
              [style.opacity]="stampDirection() === 'left' ? stampOpacity() : 0"
            >
              SKIP
            </div>
            <div
              class="swipe-stamp stamp-save"
              [style.opacity]="stampDirection() === 'up' ? stampOpacity() : 0"
            >
              SAVE
            </div>
            <div
              class="swipe-stamp stamp-hide"
              [style.opacity]="stampDirection() === 'down' ? stampOpacity() : 0"
            >
              HIDE
            </div>
          }

          <div class="swipe-card-meta">
            <p class="swipe-kicker">
              <strong class="reorder-num">{{ reorderPercent(entry) }}% reorder</strong>
              <span class="meta-sep" aria-hidden="true">·</span>
              <span>{{ entry.candidate.restaurant }}</span>
            </p>
            <h2>{{ entry.candidate.name }}</h2>
            <p class="swipe-tags">
              <span>{{ entry.candidate.neighborhood }}</span>
              @for (tag of entry.candidate.cuisineTags.slice(0, 2); track tag) {
                <span class="meta-sep" aria-hidden="true">·</span>
                <span>{{ tag }}</span>
              }
            </p>
          </div>

          @if (i === 0) {
            <button
              class="details-trigger"
              type="button"
              (pointerdown)="$event.stopPropagation()"
              (pointerup)="$event.stopPropagation()"
              (click)="cardTapped.emit(entry)"
              aria-label="View dish details"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/>
                <path d="M12 16v-4"/>
                <path d="M12 8h.01"/>
              </svg>
            </button>
          }
        </article>
      }
    </div>
  `
})
export class SwipeDeckComponent implements OnDestroy {
  private readonly haptics = inject(HapticsService);

  readonly cards = input.required<readonly RankedDishCandidate[]>();
  readonly mode = input<SwipeMode>('discover');

  readonly swiped = output<{
    readonly direction: SwipeDirection;
    readonly candidate: DishCandidate;
  }>();
  readonly cardTapped = output<RankedDishCandidate>();

  readonly dragX = signal(0);
  readonly dragY = signal(0);
  readonly dragging = signal(false);
  readonly leavingDirection = signal<SwipeDirection | null>(null);
  readonly failedImageIds = signal<readonly string[]>([]);

  private pointerId: number | null = null;
  private pointerStart: { x: number; y: number } | null = null;
  private thresholdCrossed = false;
  private exitTimer: ReturnType<typeof setTimeout> | null = null;

  readonly stampOpacity = computed(() => {
    if (this.leavingDirection() !== null) {
      return 1;
    }
    const distance = Math.max(Math.abs(this.dragX()), Math.abs(this.dragY()));
    return Math.min(1, Math.max(0, (distance - 20) / 80));
  });

  readonly stampDirection = computed<SwipeDirection | null>(() => {
    const leaving = this.leavingDirection();
    if (leaving) {
      return leaving;
    }
    const x = this.dragX();
    const y = this.dragY();
    if (Math.abs(x) < 24 && Math.abs(y) < 24) {
      return null;
    }
    return Math.abs(x) > Math.abs(y)
      ? x > 0
        ? 'right'
        : 'left'
      : y > 0
        ? 'down'
        : 'up';
  });

  ngOnDestroy(): void {
    if (this.exitTimer) {
      clearTimeout(this.exitTimer);
    }
  }

  cardStyleTransform(index: number): string {
    if (index > 0) {
      const offsetY = Math.min(index, 4) * 11;
      const scale = Math.max(0.86, 1 - index * 0.042);
      return `translate3d(0, ${offsetY}px, 0) scale(${scale})`;
    }

    const leaving = this.leavingDirection();
    if (leaving === 'right') {
      return 'translate3d(135%, -20px, 0) rotate(16deg)';
    }
    if (leaving === 'left') {
      return 'translate3d(-135%, -20px, 0) rotate(-16deg)';
    }
    if (leaving === 'up') {
      return 'translate3d(0, -135%, 0) rotate(-3deg)';
    }
    if (leaving === 'down') {
      return 'translate3d(0, 125%, 0) rotate(3deg)';
    }

    const x = this.dragX();
    const y = this.dragY();
    const rotate = Math.max(-16, Math.min(16, x / 18));
    return `translate3d(${x}px, ${y}px, 0) rotate(${rotate}deg)`;
  }

  onPointerDown(event: PointerEvent): void {
    if (this.leavingDirection() !== null) {
      return;
    }
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

    const target = event.currentTarget as HTMLElement | null;
    target?.setPointerCapture?.(event.pointerId);

    this.pointerId = event.pointerId;
    this.pointerStart = { x: event.clientX, y: event.clientY };
    this.thresholdCrossed = false;
    this.dragging.set(true);
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.dragging() || this.pointerId !== event.pointerId || !this.pointerStart) {
      return;
    }

    const dx = event.clientX - this.pointerStart.x;
    const dy = event.clientY - this.pointerStart.y;
    this.dragX.set(dx);
    this.dragY.set(dy);

    const crossed = Math.abs(dx) > SWIPE_THRESHOLD_PX || Math.abs(dy) > SWIPE_THRESHOLD_PX;
    if (crossed && !this.thresholdCrossed) {
      this.thresholdCrossed = true;
      void this.haptics.impactLight();
    } else if (!crossed && this.thresholdCrossed) {
      this.thresholdCrossed = false;
    }
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.dragging() || this.pointerId !== event.pointerId) {
      return;
    }

    const dx = this.dragX();
    const dy = this.dragY();
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    this.dragging.set(false);
    this.pointerId = null;
    this.pointerStart = null;
    this.thresholdCrossed = false;

    if (absX > SWIPE_THRESHOLD_PX || absY > SWIPE_THRESHOLD_PX) {
      const direction: SwipeDirection =
        absX > absY ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      this.commitSwipe(direction);
      return;
    }

    this.resetDrag();
    if (absX < TAP_TOLERANCE_PX && absY < TAP_TOLERANCE_PX) {
      const top = this.cards()[0];
      if (top) {
        this.cardTapped.emit(top);
      }
    }
  }

  triggerSwipe(direction: SwipeDirection): void {
    this.commitSwipe(direction);
  }

  resetDrag(): void {
    this.dragging.set(false);
    this.pointerId = null;
    this.pointerStart = null;
    this.thresholdCrossed = false;
    this.dragX.set(0);
    this.dragY.set(0);
  }

  onImageError(dishId: string): void {
    this.failedImageIds.update((ids) => (ids.includes(dishId) ? ids : [...ids, dishId]));
  }

  hasImageFailed(dishId: string): boolean {
    return this.failedImageIds().includes(dishId);
  }

  reorderPercent(entry: RankedDishCandidate): number {
    return entry.candidate.reorderPercent ?? Math.round(entry.scoreSummary.score * 100);
  }

  private commitSwipe(direction: SwipeDirection): void {
    const top = this.cards()[0];
    if (!top || this.leavingDirection() !== null) {
      return;
    }

    this.leavingDirection.set(direction);

    if (direction === 'up') {
      void this.haptics.notificationSuccess();
    } else {
      void this.haptics.impactMedium();
    }

    if (this.exitTimer) {
      clearTimeout(this.exitTimer);
    }

    this.exitTimer = setTimeout(() => {
      this.leavingDirection.set(null);
      this.resetDrag();
      this.swiped.emit({ direction, candidate: top.candidate });
    }, EXIT_ANIMATION_MS);
  }
}
