import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  computed,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IonContent } from '@ionic/angular';
import { DishMode, SwipeDirection } from '../../core/models/dish.model';
import { DeckStore } from './deck-store';

@Component({
  selector: 'app-deck-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonContent, CommonModule],
  templateUrl: './deck-page.component.html',
  styleUrl: './deck-page.component.scss'
})
export class DeckPageComponent implements OnDestroy {
  readonly dragX = signal(0);
  readonly dragY = signal(0);
  readonly dragging = signal(false);
  readonly leavingDirection = signal<SwipeDirection | null>(null);
  readonly detailsOpen = signal(false);
  readonly profileOpen = signal(false);
  readonly microTagVisible = signal(false);
  readonly selectedTags = signal<readonly string[]>([]);
  readonly failedImageIds = signal<readonly string[]>([]);
  readonly toastMessage = signal<string | null>(null);

  private pointerId: number | null = null;
  private pointerStart: { x: number; y: number } | null = null;
  private microTagTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private swipeTimer: ReturnType<typeof setTimeout> | null = null;

  readonly cardTransform = computed(() => {
    const leaving = this.leavingDirection();
    if (leaving === 'right') {
      return 'translate3d(135%, -24px, 0) rotate(18deg)';
    }
    if (leaving === 'left') {
      return 'translate3d(-135%, -24px, 0) rotate(-18deg)';
    }
    if (leaving === 'up') {
      return 'translate3d(0, -135%, 0) rotate(-4deg)';
    }
    if (leaving === 'down') {
      return 'translate3d(0, 125%, 0) rotate(4deg)';
    }

    const x = this.dragX();
    const y = this.dragY();
    const rotation = Math.max(-16, Math.min(16, x / 20));
    return `translate3d(${x}px, ${y}px, 0) rotate(${rotation}deg)`;
  });

  readonly stampOpacity = computed(() => {
    const leaving = this.leavingDirection();
    if (leaving) {
      return 1;
    }
    const distance = Math.max(Math.abs(this.dragX()), Math.abs(this.dragY()));
    return Math.min(1, Math.max(0, (distance - 24) / 84));
  });

  readonly stampDirection = computed<SwipeDirection | null>(() => {
    const leaving = this.leavingDirection();
    if (leaving) {
      return leaving;
    }
    const x = this.dragX();
    const y = this.dragY();
    if (Math.abs(x) < 28 && Math.abs(y) < 28) {
      return null;
    }
    return Math.abs(x) > Math.abs(y)
      ? x > 0 ? 'right' : 'left'
      : y > 0 ? 'down' : 'up';
  });

  readonly deckProgressPercent = computed(() => {
    const total = this.store.cards().length;
    if (total === 0) {
      return 0;
    }
    return Math.min(100, Math.round((this.store.cardIndex() / total) * 100));
  });

  readonly remainingCount = computed(() =>
    Math.max(0, this.store.cards().length - this.store.cardIndex())
  );

  constructor(protected readonly store: DeckStore) {}

  ngOnDestroy(): void {
    if (this.microTagTimer) clearTimeout(this.microTagTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.swipeTimer) clearTimeout(this.swipeTimer);
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      this.detailsOpen.set(false);
      this.profileOpen.set(false);
      return;
    }
    if (this.detailsOpen() || this.profileOpen() || this.store.showRecap()) {
      return;
    }

    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        this.performSwipe('right');
        break;
      case 'ArrowLeft':
        event.preventDefault();
        this.performSwipe('left');
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.performSwipe('up');
        break;
      case 'ArrowDown':
        event.preventDefault();
        this.performSwipe('down');
        break;
      case 'z':
      case 'Z':
        event.preventDefault();
        this.undo();
        break;
    }
  }

  setMode(mode: DishMode): void {
    this.store.setMode(mode);
    this.showToast(mode === 'discover' ? 'Discover feed' : 'Review mode');
  }

  onHomeClick(): void {
    this.detailsOpen.set(false);
    this.profileOpen.set(false);
    this.resetDrag();
  }

  openProfile(): void {
    this.detailsOpen.set(false);
    this.profileOpen.set(true);
  }

  closeProfile(): void {
    this.profileOpen.set(false);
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
    this.dragging.set(true);
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.dragging() || this.pointerId !== event.pointerId || !this.pointerStart) {
      return;
    }

    this.dragX.set(event.clientX - this.pointerStart.x);
    this.dragY.set(event.clientY - this.pointerStart.y);
  }

  onPointerUp(event: PointerEvent): void {
    if (!this.dragging() || this.pointerId !== event.pointerId) {
      return;
    }

    const x = this.dragX();
    const y = this.dragY();
    const threshold = 78;
    let direction: SwipeDirection | null = null;

    if (Math.abs(x) > threshold || Math.abs(y) > threshold) {
      direction = Math.abs(x) > Math.abs(y)
        ? x > 0 ? 'right' : 'left'
        : y > 0 ? 'down' : 'up';
    }

    if (direction) {
      this.dragging.set(false);
      this.pointerId = null;
      this.pointerStart = null;
      this.performSwipe(direction);
    } else {
      this.resetDrag();
      if (Math.abs(x) < 10 && Math.abs(y) < 10) {
        this.detailsOpen.set(true);
      }
    }
  }

  performSwipe(direction: SwipeDirection): void {
    if (this.leavingDirection() !== null || !this.store.currentCard()) {
      return;
    }

    this.leavingDirection.set(direction);

    if (this.swipeTimer) {
      clearTimeout(this.swipeTimer);
    }

    this.swipeTimer = setTimeout(() => {
      const event = this.store.swipe(direction);
      this.leavingDirection.set(null);
      this.resetDrag();

      if (!event) {
        return;
      }

      if (direction === 'up') {
        this.showToast('Saved to shortlist');
      } else if (direction === 'down') {
        this.showToast('Hidden from future decks');
      }

      if (this.store.mode() === 'review' && (direction === 'left' || direction === 'right')) {
        this.selectedTags.set([]);
        this.microTagVisible.set(true);
        if (this.microTagTimer) {
          clearTimeout(this.microTagTimer);
        }
        this.microTagTimer = setTimeout(() => this.microTagVisible.set(false), 4000);
      }
    }, 185);
  }

  toggleMicroTag(tag: string): void {
    this.selectedTags.update((tags) =>
      tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag]
    );
    this.showToast(`Tagged "${tag}"`);
  }

  undo(): void {
    if (this.leavingDirection() !== null) {
      return;
    }
    if (this.store.undo()) {
      this.resetDrag();
      this.showToast('Undid last swipe');
    }
  }

  closeDetails(): void {
    this.detailsOpen.set(false);
  }

  openDetails(): void {
    if (this.store.currentCard()) {
      this.detailsOpen.set(true);
    }
  }

  onImageError(dishId: string): void {
    this.failedImageIds.update((ids) =>
      ids.includes(dishId) ? ids : [...ids, dishId]
    );
  }

  hasImageFailed(dishId: string): boolean {
    return this.failedImageIds().includes(dishId);
  }

  async copyDishLocation(name: string, restaurant: string, neighborhood: string): Promise<void> {
    const text = `${restaurant} · ${neighborhood} (${name})`;
    try {
      await navigator.clipboard?.writeText(text);
      this.showToast('Location copied');
    } catch {
      this.showToast(text);
    }
  }

  async shareDish(name: string, restaurant: string): Promise<void> {
    const text = `Craving ${name} from ${restaurant} on Falood`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: name, text });
      } else {
        await navigator.clipboard?.writeText(text);
        this.showToast('Dish link copied');
      }
    } catch {
      this.showToast('Ready to share');
    }
  }

  resetDeck(): void {
    while (this.store.undo()) {
      // rewind to top of session history
    }
    this.store.dismissRecap();
    this.showToast('Deck rewound');
  }

  expandRadius(): void {
    this.store.expandRadius();
    this.profileOpen.set(false);
    this.showToast('Search radius expanded (+2 km)');
  }

  resetDrag(): void {
    this.dragging.set(false);
    this.pointerId = null;
    this.pointerStart = null;
    this.dragX.set(0);
    this.dragY.set(0);
  }

  private showToast(message: string): void {
    this.toastMessage.set(message);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => this.toastMessage.set(null), 1900);
  }
}
