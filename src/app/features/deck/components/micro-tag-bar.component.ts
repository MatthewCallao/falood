import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  effect,
  input,
  output,
  signal
} from '@angular/core';

const AUTO_DISMISS_MS = 4000;

@Component({
  selector: 'app-micro-tag-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="micro-tag-wrapper"
      aria-live="polite"
      aria-label="Quick taste tags"
    >
      <div class="micro-tag-bar" [attr.data-direction]="direction()">
        <span class="micro-tag-lead">{{ direction() === 'right' ? 'Why crave?' : 'Why skip?' }}</span>
        <div class="micro-tag-chips">
          @for (tag of tags(); track tag) {
            <button
              type="button"
              class="micro-chip"
              [class.selected]="selectedTags().includes(tag)"
              (click)="toggleTag(tag)"
            >
              {{ tag }}
            </button>
          }
        </div>
        @for (token of [swipeEventId()]; track token) {
          <div class="micro-tag-progress" aria-hidden="true"></div>
        }
      </div>
    </div>
  `
})
export class MicroTagBarComponent implements OnDestroy {
  readonly swipeEventId = input.required<string>();
  readonly tags = input<readonly string[]>([]);
  readonly direction = input<'left' | 'right'>('right');

  readonly tagsChanged = output<{
    readonly swipeEventId: string;
    readonly tags: readonly string[];
  }>();
  readonly dismissed = output<void>();

  readonly selectedTags = signal<readonly string[]>([]);

  private dismissTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    effect(() => {
      // Re-run whenever a new swipeEventId arrives so rapid swiping resets cleanly
      this.swipeEventId();
      this.selectedTags.set([]);
      this.scheduleAutoDismiss();
    });
  }

  ngOnDestroy(): void {
    this.clearTimer();
  }

  toggleTag(tag: string): void {
    const next = this.selectedTags().includes(tag)
      ? this.selectedTags().filter((item) => item !== tag)
      : [...this.selectedTags(), tag];
    this.selectedTags.set(next);
    this.tagsChanged.emit({
      swipeEventId: this.swipeEventId(),
      tags: next
    });
  }

  private scheduleAutoDismiss(): void {
    this.clearTimer();
    this.dismissTimer = setTimeout(() => {
      this.dismissed.emit();
    }, AUTO_DISMISS_MS);
  }

  private clearTimer(): void {
    if (this.dismissTimer) {
      clearTimeout(this.dismissTimer);
      this.dismissTimer = null;
    }
  }
}
