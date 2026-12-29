import {
  ChangeDetectionStrategy,
  Component,
  input,
  output
} from '@angular/core';

@Component({
  selector: 'app-empty-deck',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="deck-empty-card" role="status" aria-live="polite">
      <span class="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 3c2.5 3.2 5 5.6 5 9.2a5 5 0 1 1-10 0C7 8.6 9.5 6.2 12 3Z"/>
        </svg>
      </span>
      <h2>You cleared the deck.</h2>
      <p>
        No more dishes inside {{ maxDistanceKm() }} km right now. Expand your radius, add an unlisted spot here, or relax your filters.
      </p>
      <div class="empty-actions-stack">
        <button
          class="sheet-btn sheet-btn-vermilion"
          type="button"
          (click)="expandRequested.emit()"
        >
          Expand radius (+2 km)
        </button>
        <button
          class="sheet-btn sheet-btn-primary"
          type="button"
          (click)="addSpotRequested.emit()"
        >
          Add spot here
        </button>
        <button
          class="sheet-btn sheet-btn-secondary"
          type="button"
          (click)="relaxRequested.emit()"
        >
          Relax filters
        </button>
      </div>
    </div>
  `
})
export class EmptyDeckComponent {
  readonly maxDistanceKm = input<number>(6);

  readonly expandRequested = output<void>();
  readonly addSpotRequested = output<void>();
  readonly relaxRequested = output<void>();
}
