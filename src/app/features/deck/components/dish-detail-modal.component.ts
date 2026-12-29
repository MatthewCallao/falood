import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal
} from '@angular/core';
import { IonModal } from '@ionic/angular';
import { RankedDishCandidate } from '../../../core/scoring/dish-ranking';

@Component({
  selector: 'app-dish-detail-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IonModal],
  template: `
    <ion-modal
      class="falood-sheet-modal"
      [isOpen]="isOpen()"
      [breakpoints]="[0, 0.72, 0.9]"
      [initialBreakpoint]="0.72"
      (didDismiss)="closed.emit()"
    >
      <ng-template>
        @if (entry(); as item) {
          <section class="sheet-body" aria-label="Dish details">
            <div class="sheet-header">
              <div>
                <div class="sheet-status-row">
                  <span class="badge-chip" [attr.data-badge]="item.scoreSummary.badge">
                    {{ item.scoreSummary.badge }}
                  </span>
                  <span class="open-label" [class.is-open]="item.candidate.isOpenNow">
                    {{ item.candidate.isOpenNow ? 'Open now' : 'Closed' }}
                  </span>
                </div>
                <h2>{{ item.candidate.name }}</h2>
                <p class="sheet-venue">
                  {{ item.candidate.restaurant }} · {{ item.candidate.neighborhood }}
                </p>
              </div>
              <button
                class="sheet-close-btn"
                type="button"
                aria-label="Close dish details"
                (click)="closed.emit()"
              >
                ×
              </button>
            </div>

            <div class="sheet-metrics">
              <div class="metric-cell">
                <strong>{{ reorderPercent(item) }}%</strong>
                <span>Reorder rate</span>
              </div>
              <div class="metric-cell">
                <strong>{{ item.candidate.distanceKm | number: '1.1-1' }} km</strong>
                <span>Distance</span>
              </div>
              <div class="metric-cell">
                <strong>{{ item.scoreSummary.rawVoteCount }}</strong>
                <span>Reviews</span>
              </div>
            </div>

            @if (item.candidate.cuisineTags.length > 0 || item.candidate.dietaryTags.length > 0) {
              <div class="sheet-tag-row">
                @for (tag of item.candidate.cuisineTags; track tag) {
                  <span class="meta-tag">{{ tag }}</span>
                }
                @for (diet of item.candidate.dietaryTags; track diet) {
                  <span class="meta-tag meta-diet">{{ diet }}</span>
                }
              </div>
            }

            @if (feedback(); as msg) {
              <p class="sheet-feedback" role="status">{{ msg }}</p>
            }

            <div class="sheet-actions-grid">
              <button
                class="sheet-btn sheet-btn-secondary"
                type="button"
                (click)="onDirections(item)"
              >
                Directions
              </button>
              <button
                class="sheet-btn sheet-btn-secondary"
                type="button"
                (click)="onShare(item)"
              >
                Share
              </button>
            </div>

            <button
              class="sheet-btn sheet-btn-primary sheet-btn-full"
              type="button"
              (click)="onAddMissingDish(item)"
            >
              Add missing dish
            </button>
          </section>
        }
      </ng-template>
    </ion-modal>
  `
})
export class DishDetailModalComponent {
  readonly isOpen = input<boolean>(false);
  readonly entry = input<RankedDishCandidate | null>(null);

  readonly closed = output<void>();
  readonly addDishRequested = output<{
    readonly venuePlaceId?: string;
    readonly venueName: string;
  }>();

  readonly feedback = signal<string | null>(null);

  reorderPercent(item: RankedDishCandidate): number {
    return item.candidate.reorderPercent ?? Math.round(item.scoreSummary.score * 100);
  }

  async onDirections(item: RankedDishCandidate): Promise<void> {
    const query = `${item.candidate.restaurant}, ${item.candidate.neighborhood}`;
    try {
      await navigator.clipboard?.writeText(query);
      this.feedback.set(`Copied address: ${query}`);
    } catch {
      this.feedback.set(`Directions ready for ${query}`);
    }
  }

  async onShare(item: RankedDishCandidate): Promise<void> {
    const text = `Check out ${item.candidate.name} at ${item.candidate.restaurant} on Falood`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: item.candidate.name, text });
        this.feedback.set('Shared dish');
      } else {
        await navigator.clipboard?.writeText(text);
        this.feedback.set('Share text copied');
      }
    } catch {
      this.feedback.set('Share ready');
    }
  }

  onAddMissingDish(item: RankedDishCandidate): void {
    this.feedback.set(null);
    this.addDishRequested.emit({
      ...(item.candidate.venuePlaceId ? { venuePlaceId: item.candidate.venuePlaceId } : {}),
      venueName: item.candidate.venueName ?? item.candidate.restaurant
    });
  }
}
