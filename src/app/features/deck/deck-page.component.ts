import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { IonContent } from '@ionic/angular';
import { CommonModule } from '@angular/common';
import { DishMode, SwipeDirection } from '../../core/models/dish.model';
import { DeckStore } from './deck-store';

@Component({
  selector: 'app-deck-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IonContent, CommonModule],
  templateUrl: './deck-page.component.html',
  styleUrl: './deck-page.component.scss'
})
export class DeckPageComponent {
  readonly dragX = signal(0);
  readonly dragY = signal(0);
  readonly dragging = signal(false);
  readonly detailsOpen = signal(false);
  readonly microTagVisible = signal(false);

  private pointerId: number | null = null;
  private pointerStart: { x: number; y: number } | null = null;
  private microTagTimer: ReturnType<typeof setTimeout> | null = null;

  readonly cardTransform = computed(() => {
    const x = this.dragX();
    const y = this.dragY();
    const rotation = x / 18;
    return `translate3d(${x}px, ${y}px, 0) rotate(${rotation}deg)`;
  });

  readonly stampOpacity = computed(() => {
    if (Math.abs(this.dragX()) > Math.abs(this.dragY())) {
      return Math.min(1, Math.abs(this.dragX()) / 110);
    }
    return Math.min(1, Math.abs(this.dragY()) / 110);
  });

  readonly stampDirection = computed<SwipeDirection | null>(() => {
    const x = this.dragX();
    const y = this.dragY();
    if (Math.abs(x) < 28 && Math.abs(y) < 28) {
      return null;
    }
    return Math.abs(x) > Math.abs(y)
      ? x > 0 ? 'right' : 'left'
      : y > 0 ? 'down' : 'up';
  });

  constructor(protected readonly store: DeckStore) {}

  setMode(mode: DishMode): void {
    this.store.setMode(mode);
  }

  onPointerDown(event: PointerEvent): void {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }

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
    const threshold = 82;
    let direction: SwipeDirection | null = null;

    if (Math.abs(x) > threshold || Math.abs(y) > threshold) {
      direction = Math.abs(x) > Math.abs(y)
        ? x > 0 ? 'right' : 'left'
        : y > 0 ? 'down' : 'up';
    }

    this.resetDrag();

    if (direction) {
      this.performSwipe(direction);
    } else if (Math.abs(x) < 8 && Math.abs(y) < 8) {
      this.detailsOpen.set(true);
    }
  }

  performSwipe(direction: SwipeDirection): void {
    const event = this.store.swipe(direction);
    if (!event) {
      return;
    }

    if (this.store.mode() === 'review' && (direction === 'left' || direction === 'right')) {
      this.microTagVisible.set(true);
      if (this.microTagTimer) {
        clearTimeout(this.microTagTimer);
      }
      this.microTagTimer = setTimeout(() => this.microTagVisible.set(false), 4000);
    }
  }

  undo(): void {
    if (this.store.undo()) {
      this.dragX.set(0);
      this.dragY.set(0);
    }
  }

  closeDetails(): void {
    this.detailsOpen.set(false);
  }

  resetDrag(): void {
    this.dragging.set(false);
    this.pointerId = null;
    this.pointerStart = null;
    this.dragX.set(0);
    this.dragY.set(0);
  }
}
