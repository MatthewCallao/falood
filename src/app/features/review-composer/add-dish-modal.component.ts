import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonModal } from '@ionic/angular';
import {
  OfflineQueueService,
  OutboxDishSubmissionPayload
} from '../../core/sync/offline-queue.service';
import { HapticsService } from '../../platform/haptics.service';

const DIETARY_OPTIONS = [
  'vegetarian',
  'vegan',
  'gluten-free',
  'pescatarian',
  'spicy',
  'halal'
] as const;

function createSubmissionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sub-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

@Component({
  selector: 'app-add-dish-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, IonModal],
  template: `
    <ion-modal
      class="falood-sheet-modal"
      [isOpen]="isOpen()"
      [breakpoints]="[0, 0.9, 0.96]"
      [initialBreakpoint]="0.9"
      (didDismiss)="handleDismiss()"
    >
      <ng-template>
        <section
          class="sheet-body add-dish-body"
          [attr.aria-label]="isNewVenue() ? 'Add new spot and dish' : 'Add missing dish'"
        >
          <div class="sheet-header">
            <div>
              <span class="add-dish-kicker">
                {{ isNewVenue() ? 'Unlisted spot · no map pin required' : venueName() || 'Venue submission' }}
              </span>
              <h2>{{ isNewVenue() ? 'Add spot & dish' : 'Add missing dish' }}</h2>
            </div>
            <button
              class="sheet-close-btn"
              type="button"
              aria-label="Close add dish modal"
              (click)="handleDismiss()"
            >
              ×
            </button>
          </div>

          <form class="add-dish-form" (ngSubmit)="submit()">
            <label class="photo-crop-frame" aria-label="Pick dish photo">
              <input
                type="file"
                accept="image/*"
                class="sr-only"
                (change)="onPhotoSelected($event)"
              />
              @if (photoPreviewUrl(); as url) {
                <img [src]="url" alt="Selected dish preview" class="photo-preview-img" />
                <span class="photo-replace-hint">Change photo</span>
              } @else {
                <div class="photo-placeholder">
                  <strong>Upload dish photo</strong>
                  <span>4:5 portrait crop</span>
                </div>
              }
            </label>

            @if (isNewVenue()) {
              <div class="field-group">
                <label for="new-venue-name">Spot / restaurant name</label>
                <input
                  id="new-venue-name"
                  name="venueName"
                  type="text"
                  required
                  placeholder="e.g. Matcha Corner Stall"
                  [ngModel]="venueNameInput()"
                  (ngModelChange)="venueNameInput.set($event)"
                />
              </div>

              <div class="field-group">
                <label for="venue-area-hint">Mall or area hint (optional)</label>
                <input
                  id="venue-area-hint"
                  name="areaHint"
                  type="text"
                  placeholder="e.g. North Wing Food Hall, 2F"
                  [ngModel]="areaHintInput()"
                  (ngModelChange)="areaHintInput.set($event)"
                />
              </div>
            }

            <div class="field-group">
              <label for="raw-dish-name">Dish name</label>
              <input
                id="raw-dish-name"
                name="rawDishName"
                type="text"
                required
                placeholder="e.g. Smoked Garlic Sisig"
                [ngModel]="dishName()"
                (ngModelChange)="dishName.set($event)"
              />
            </div>

            <div class="field-group">
              <label for="dish-price-php">Price in PHP (optional)</label>
              <input
                id="dish-price-php"
                name="pricePhp"
                type="number"
                min="0"
                step="1"
                inputmode="numeric"
                placeholder="e.g. 285"
                [ngModel]="priceInput()"
                (ngModelChange)="priceInput.set($event)"
              />
            </div>

            <div class="field-group">
              <span>Dietary tags (optional)</span>
              <div class="dietary-selector">
                @for (tag of dietaryOptions; track tag) {
                  <button
                    type="button"
                    class="diet-chip"
                    [class.selected]="selectedDietary().includes(tag)"
                    (click)="toggleDietary(tag)"
                  >
                    {{ tag }}
                  </button>
                }
              </div>
            </div>

            <div class="sheet-actions-grid">
              <button
                class="sheet-btn sheet-btn-secondary"
                type="button"
                (click)="handleDismiss()"
              >
                Cancel
              </button>
              <button
                class="sheet-btn sheet-btn-vermilion"
                type="submit"
                [disabled]="!canSubmit()"
              >
                {{ isNewVenue() ? 'Submit spot & dish' : 'Submit dish' }}
              </button>
            </div>
          </form>
        </section>
      </ng-template>
    </ion-modal>
  `
})
export class AddDishModalComponent {
  private readonly offlineQueue = inject(OfflineQueueService);
  private readonly haptics = inject(HapticsService);

  readonly isOpen = input<boolean>(false);
  readonly venuePlaceId = input<string | undefined>(undefined);
  readonly venueName = input<string>('');
  readonly areaHint = input<string>('');
  readonly createVenueMode = input<boolean>(false);

  readonly closed = output<void>();
  readonly submitted = output<OutboxDishSubmissionPayload>();

  readonly dietaryOptions = DIETARY_OPTIONS;
  readonly venueNameInput = signal('');
  readonly areaHintInput = signal('');
  readonly dishName = signal('');
  readonly priceInput = signal<string | number | null>(null);
  readonly selectedDietary = signal<readonly string[]>([]);
  readonly photoPreviewUrl = signal<string | null>(null);

  readonly isNewVenue = computed(
    () => this.createVenueMode() || !this.venuePlaceId()?.trim()
  );

  readonly resolvedVenueName = computed(() =>
    this.isNewVenue() ? this.venueNameInput().trim() : this.venueName().trim()
  );

  readonly canSubmit = computed(() => {
    const dishOk = this.dishName().trim().length >= 2;
    if (!dishOk) {
      return false;
    }
    return this.isNewVenue() ? this.venueNameInput().trim().length >= 2 : true;
  });

  constructor() {
    effect(() => {
      if (this.isOpen()) {
        this.venueNameInput.set(this.isNewVenue() ? this.venueName() : '');
        this.areaHintInput.set(this.areaHint());
      }
    });
  }

  onPhotoSelected(event: Event): void {
    const inputEl = event.target as HTMLInputElement | null;
    const file = inputEl?.files?.[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        this.photoPreviewUrl.set(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  toggleDietary(tag: string): void {
    this.selectedDietary.update((current) =>
      current.includes(tag)
        ? current.filter((item) => item !== tag)
        : [...current, tag]
    );
  }

  submit(): void {
    const rawDishName = this.dishName().trim();
    const trimmedVenueName = this.resolvedVenueName();
    if (rawDishName.length < 2) {
      return;
    }
    if (this.isNewVenue() && trimmedVenueName.length < 2) {
      return;
    }

    const placeId = this.venuePlaceId()?.trim();
    const trimmedAreaHint = this.areaHintInput().trim();
    const needsPlaceIdResolution = !placeId;

    const parsedPrice = Number(this.priceInput());
    const hasValidPrice =
      this.priceInput() !== null &&
      this.priceInput() !== '' &&
      Number.isFinite(parsedPrice) &&
      parsedPrice >= 0;

    const payload: OutboxDishSubmissionPayload = {
      submissionEventId: createSubmissionId(),
      ...(placeId ? { venuePlaceId: placeId } : {}),
      venueName: trimmedVenueName || 'Unlisted spot',
      ...(trimmedAreaHint ? { areaHint: trimmedAreaHint } : {}),
      ...(needsPlaceIdResolution ? { needsPlaceIdResolution: true } : {}),
      rawDishName,
      ...(hasValidPrice ? { pricePhp: parsedPrice } : {}),
      ...(this.selectedDietary().length > 0
        ? { dietaryTags: this.selectedDietary() }
        : {}),
      source: 'user',
      createdAt: new Date().toISOString()
    };

    this.offlineQueue.enqueueSubmission(payload);
    void this.haptics.notificationSuccess();
    this.submitted.emit(payload);
    this.resetForm();
  }

  handleDismiss(): void {
    this.resetForm();
    this.closed.emit();
  }

  private resetForm(): void {
    this.venueNameInput.set('');
    this.areaHintInput.set('');
    this.dishName.set('');
    this.priceInput.set(null);
    this.selectedDietary.set([]);
    this.photoPreviewUrl.set(null);
  }
}
