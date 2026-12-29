import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  input,
  output,
  signal
} from '@angular/core';
import { DishCandidate } from '../../../core/scoring/dish-ranking';

@Component({
  selector: 'app-session-recap',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <div class="recap-overlay" role="dialog" aria-modal="true" aria-label="Session recap">
      <div class="recap-panel">
        <span class="recap-eyebrow">Session recap · {{ swipeCount() }} swipes</span>
        <h2>Top cravings this round</h2>

        @if (topCravings().length > 0) {
          <div class="recap-list-unboxed">
            @for (dish of topCravings().slice(0, 3); track dish.id; let i = $index) {
              <div class="recap-row-unboxed">
                <span class="recap-num">0{{ i + 1 }}</span>
                <div class="recap-row-copy">
                  <strong>{{ dish.name }}</strong>
                  <small>
                    {{ dish.restaurant }}
                    <span class="meta-sep" aria-hidden="true">·</span>
                    {{ dish.distanceKm | number: '1.1-1' }} km
                    @if (dish.neighborhood) {
                      <span class="meta-sep" aria-hidden="true">·</span>
                      {{ dish.neighborhood }}
                    }
                  </small>
                </div>
              </div>
            }
          </div>
        } @else {
          <p class="recap-empty-text">
            No right swipes yet this round. Keep going or widen your radius to surface more Mandaue spots.
          </p>
        }

        @if (shareFeedback(); as feedback) {
          <p class="sheet-feedback recap-feedback" role="status">{{ feedback }}</p>
        }

        <div class="recap-actions-stack">
          <button
            class="sheet-btn sheet-btn-vermilion"
            type="button"
            (click)="continueRequested.emit()"
          >
            Keep Swiping (Next 12)
          </button>
          <button
            class="sheet-btn sheet-btn-secondary"
            type="button"
            (click)="shareToGroupChat()"
          >
            Share to Group Chat
          </button>
        </div>

        <p class="recap-shortcut-hint" aria-hidden="true">
          <kbd>Enter</kbd> continue · <kbd>Esc</kbd> dismiss
        </p>
      </div>
    </div>
  `
})
export class SessionRecapComponent {
  readonly swipeCount = input<number>(12);
  readonly topCravings = input<readonly DishCandidate[]>([]);

  readonly continueRequested = output<void>();
  readonly dismissed = output<void>();

  readonly shareFeedback = signal<string | null>(null);

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.continueRequested.emit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.dismissed.emit();
    }
  }

  async shareToGroupChat(): Promise<void> {
    const picks = this.topCravings().slice(0, 3);
    const lines =
      picks.length > 0
        ? picks.map(
            (dish, index) =>
              `${index + 1}. ${dish.name} — ${dish.restaurant} (${dish.distanceKm.toFixed(1)} km)`
          )
        : ['Checking out food spots around Mandaue on Falood!'];

    const text = `My Falood cravings right now:\n${lines.join('\n')}`;

    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title: 'Falood Top Cravings', text });
        this.shareFeedback.set('Shared to group chat');
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        this.shareFeedback.set('Copied picks for your group chat');
        return;
      }

      this.shareFeedback.set('Ready to paste into your group chat');
    } catch {
      this.shareFeedback.set('Share cancelled');
    }
  }
}
