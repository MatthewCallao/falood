import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import {
  IonContent,
  IonLabel,
  IonModal,
  IonSegment,
  IonSegmentButton
} from '@ionic/angular';
import {
  DishCandidate,
  RankedDishCandidate,
  SwipeDirection,
  SwipeMode
} from '../../core/scoring/dish-ranking';
import {
  OfflineQueueService,
  OutboxDishSubmissionPayload
} from '../../core/sync/offline-queue.service';
import { GeolocationService } from '../../platform/geolocation.service';
import { HapticsService } from '../../platform/haptics.service';
import { NetworkService } from '../../platform/network.service';
import { AddDishModalComponent } from '../review-composer/add-dish-modal.component';
import { DishDetailModalComponent } from './components/dish-detail-modal.component';
import { EmptyDeckComponent } from './components/empty-deck.component';
import { MicroTagBarComponent } from './components/micro-tag-bar.component';
import { SessionRecapComponent } from './components/session-recap.component';
import { SwipeDeckComponent } from './components/swipe-deck.component';
import { DeckStore } from './state/deck.store';

interface ActiveMicroTagState {
  readonly swipeEventId: string;
  readonly tags: readonly string[];
  readonly direction: 'left' | 'right';
}

const DEFAULT_REVIEW_TAGS_RIGHT = ['crispy', 'savory', 'worth the price', 'would reorder'] as const;
const DEFAULT_REVIEW_TAGS_LEFT = ['too pricey', 'too salty', 'not hungry', 'small portion'] as const;
const SESSION_TARGET = 12;

@Component({
  selector: 'app-deck-page-v2',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    IonContent,
    IonModal,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    SwipeDeckComponent,
    EmptyDeckComponent,
    SessionRecapComponent,
    MicroTagBarComponent,
    DishDetailModalComponent,
    AddDishModalComponent
  ],
  template: `
    <ion-content class="deck-content" [fullscreen]="true" [scrollY]="false">
      <div class="ambient-aura" [class.review-aura]="store.mode() === 'review'" aria-hidden="true"></div>

      <main class="app-layout">
        <!-- Desktop editorial rail (collapses cleanly on mobile) -->
        <aside class="desktop-rail" aria-label="Deck overview">
          <div class="brand-lockup">
            <span class="brand-glyph" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3c2.5 3.2 5 5.6 5 9.2a5 5 0 1 1-10 0C7 8.6 9.5 6.2 12 3Z"/>
              </svg>
            </span>
            <span class="brand-word">falood</span>
          </div>

          <div class="rail-intro">
            <h2>Taste what hits next.</h2>
            <p>Swipe dishes around you to sharpen your cravings or leave verified taste calls.</p>
          </div>

          <div class="rail-progress">
            <div class="rail-progress-meta">
              <span>Session progress</span>
              <strong>{{ store.sessionCount() }} / {{ sessionTarget }}</strong>
            </div>
            <div class="progress-track">
              <div class="progress-fill" [style.width.%]="sessionProgressPercent()"></div>
            </div>
            @if (offlineQueue.pendingCount() > 0 || !network.isOnline()) {
              <span
                class="sync-badge rail-sync"
                [class.is-offline]="!network.isOnline()"
                [title]="network.isOnline() ? 'Queued changes waiting to sync' : 'Offline — changes queued locally'"
              >
                {{ network.isOnline() ? offlineQueue.pendingCount() + ' queued to sync' : 'Offline · ' + offlineQueue.pendingCount() + ' queued' }}
              </span>
            }
          </div>

          <div class="rail-cravings">
            <span class="section-label">Session cravings</span>
            @if (store.topSessionCravings().length > 0) {
              <div class="cravings-list">
                @for (dish of store.topSessionCravings(); track dish.id; let i = $index) {
                  <div class="craving-row">
                    <span class="craving-index">0{{ i + 1 }}</span>
                    <div class="craving-copy">
                      <strong>{{ dish.name }}</strong>
                      <small>{{ dish.restaurant }} · {{ dish.distanceKm | number:'1.1-1' }} km</small>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <p class="rail-empty">Swipe right on dishes you would order tonight.</p>
            }
          </div>

          <div class="keyboard-hints" aria-label="Keyboard shortcuts">
            <span><kbd>←</kbd> Skip</span>
            <span><kbd>↑</kbd> Save</span>
            <span><kbd>→</kbd> Crave</span>
            <span><kbd>↓</kbd> Hide</span>
            <span><kbd>Z</kbd> Undo</span>
          </div>
        </aside>

        <!-- Primary deck shell -->
        <section class="deck-page-shell">
          <header class="deck-topbar">
            <div class="deck-brand mobile-only">
              <span class="brand-glyph brand-glyph-sm" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 3c2.5 3.2 5 5.6 5 9.2a5 5 0 1 1-10 0C7 8.6 9.5 6.2 12 3Z"/>
                </svg>
              </span>
              <span class="brand-word">falood</span>
            </div>

            <ion-segment
              class="mode-toggle"
              [value]="store.mode()"
              (ionChange)="onSegmentChange($event)"
              aria-label="Deck mode"
            >
              <ion-segment-button value="discover">
                <ion-label>Discover</ion-label>
              </ion-segment-button>
              <ion-segment-button value="review">
                <ion-label>Review</ion-label>
              </ion-segment-button>
            </ion-segment>

            <div class="topbar-actions" aria-live="polite">
              <div class="topbar-status">
                <span class="session-counter">{{ store.sessionCount() }} / {{ sessionTarget }}</span>
                @if (offlineQueue.pendingCount() > 0 || !network.isOnline()) {
                  <span
                    class="sync-badge"
                    [class.is-offline]="!network.isOnline()"
                    [title]="network.isOnline() ? 'Queued changes waiting to sync' : 'Offline — changes queued locally'"
                  >
                    {{ network.isOnline() ? offlineQueue.pendingCount() + ' queued' : 'Offline · ' + offlineQueue.pendingCount() }}
                  </span>
                }
              </div>
              <button
                class="profile-button"
                type="button"
                (click)="openProfile()"
                aria-label="Open taste profile"
              >
                <span>AM</span>
              </button>
            </div>
          </header>

          <p
            class="mode-hint"
            [class.is-review]="store.mode() === 'review'"
            aria-live="polite"
          >
            {{ store.mode() === 'review' ? 'Reviewing · affects public score' : 'Discovering for your taste' }}
          </p>

          <section class="deck-stage-wrap">
            @if (!store.isEmpty()) {
              <app-swipe-deck
                [cards]="store.visibleWindow()"
                [mode]="store.mode()"
                (swiped)="onCardSwiped($event)"
                (cardTapped)="onCardTapped($event)"
              />
            } @else {
              <app-empty-deck
                [maxDistanceKm]="store.profile().maxDistanceKm"
                (expandRequested)="onExpandRadius()"
                (addSpotRequested)="onOpenAddSpot()"
                (relaxRequested)="onRelaxFilters()"
              />
            }

            @if (activeMicroTag(); as tagState) {
              <app-micro-tag-bar
                [swipeEventId]="tagState.swipeEventId"
                [tags]="tagState.tags"
                [direction]="tagState.direction"
                (tagsChanged)="onMicroTagsChanged($event)"
                (dismissed)="dismissMicroTagBar()"
              />
            }
          </section>

          <nav class="squircle-action-bar" aria-label="Swipe actions">
            <button
              class="squircle-btn squircle-btn-sm btn-undo"
              type="button"
              [disabled]="store.undoStack().length === 0"
              (click)="onUndo()"
              aria-label="Undo last swipe"
            >
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M3 7v6h6"/>
                <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>
              </svg>
              <small>Undo</small>
            </button>

            <button
              class="squircle-btn squircle-btn-md btn-skip"
              type="button"
              [disabled]="store.isEmpty()"
              (click)="onActionButton('left')"
              [attr.aria-label]="store.mode() === 'review' ? 'Pass dish' : 'Skip dish'"
            >
              <svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M18 6 6 18"/>
                <path d="m6 6 12 12"/>
              </svg>
              <small>{{ store.mode() === 'review' ? 'Pass' : 'Skip' }}</small>
            </button>

            <button
              class="squircle-btn squircle-btn-lg btn-crave"
              [class.is-review]="store.mode() === 'review'"
              type="button"
              [disabled]="store.isEmpty()"
              (click)="onActionButton('right')"
              [attr.aria-label]="store.mode() === 'review' ? 'Reorder dish' : 'Crave dish'"
            >
              <svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
              </svg>
              <small>{{ store.mode() === 'review' ? 'Reorder' : 'Crave' }}</small>
            </button>

            <button
              class="squircle-btn squircle-btn-md btn-save"
              type="button"
              [disabled]="store.isEmpty()"
              (click)="onActionButton('up')"
              aria-label="Save dish to shortlist"
            >
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>
              </svg>
              <small>Save</small>
            </button>

            <button
              class="squircle-btn squircle-btn-sm btn-hide"
              type="button"
              [disabled]="store.isEmpty()"
              (click)="onActionButton('down')"
              aria-label="Not Relevant"
            >
              <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 5v14"/>
                <path d="m19 12-7 7-7-7"/>
              </svg>
              <small>Hide</small>
            </button>
          </nav>
        </section>
      </main>

      @if (store.isRecapReady() && !recapDismissed()) {
        <app-session-recap
          [swipeCount]="store.sessionCount()"
          [topCravings]="store.topSessionCravings()"
          (continueRequested)="onContinueNextRound()"
          (dismissed)="recapDismissed.set(true)"
        />
      }

      @if (toastMessage(); as message) {
        <div class="deck-toast" role="status">{{ message }}</div>
      }

      <!-- Profile & Taste Session sheet -->
      <ion-modal
        class="falood-sheet-modal"
        [isOpen]="profileModalOpen()"
        [breakpoints]="[0, 0.58, 0.82]"
        [initialBreakpoint]="0.58"
        (didDismiss)="profileModalOpen.set(false)"
      >
        <ng-template>
          <section class="sheet-body" aria-label="Taste profile">
            <div class="sheet-header">
              <div>
                <span class="add-dish-kicker">Your taste session</span>
                <h2>Alex Mercer</h2>
                <p class="sheet-venue">
                  {{ store.rankedDeck().length }} dishes ready · {{ store.sessionCount() }} swiped
                  @if (offlineQueue.pendingCount() > 0 || !network.isOnline()) {
                    · {{ offlineQueue.pendingCount() }} queued
                  }
                </p>
              </div>
              <button
                class="sheet-close-btn"
                type="button"
                aria-label="Close taste profile"
                (click)="profileModalOpen.set(false)"
              >
                ×
              </button>
            </div>

            <div class="sheet-metrics">
              <div class="metric-cell">
                <strong>{{ store.rankedDeck().length }}</strong>
                <span>Left in deck</span>
              </div>
              <div class="metric-cell">
                <strong>{{ store.shortlistIds().length }}</strong>
                <span>Saved</span>
              </div>
              <div class="metric-cell">
                <strong>{{ offlineQueue.pendingCount() }}</strong>
                <span>{{ network.isOnline() ? 'Queued' : 'Offline' }}</span>
              </div>
            </div>

            @if (store.topSessionCravings().length > 0) {
              <div class="recap-items">
                @for (dish of store.topSessionCravings(); track dish.id; let i = $index) {
                  <div class="recap-item">
                    <span class="recap-num">0{{ i + 1 }}</span>
                    <div>
                      <strong>{{ dish.name }}</strong>
                      <small>{{ dish.restaurant }} · {{ dish.neighborhood }}</small>
                    </div>
                  </div>
                }
              </div>
            } @else {
              <p class="recap-empty-text">No cravings saved this session yet. Swipe right on something that stands out.</p>
            }

            <div class="sheet-actions-grid">
              <button class="sheet-btn sheet-btn-primary" type="button" (click)="onExpandRadius(); profileModalOpen.set(false)">
                Expand (+2 km)
              </button>
              <button class="sheet-btn sheet-btn-secondary" type="button" (click)="profileModalOpen.set(false)">
                Keep swiping
              </button>
            </div>
          </section>
        </ng-template>
      </ion-modal>

      <app-dish-detail-modal
        [isOpen]="detailModalOpen()"
        [entry]="selectedEntry()"
        (closed)="detailModalOpen.set(false)"
        (addDishRequested)="onOpenAddDish($event)"
      />

      <app-add-dish-modal
        [isOpen]="addDishModalOpen()"
        [venuePlaceId]="addDishVenue().venuePlaceId"
        [venueName]="addDishVenue().venueName"
        [createVenueMode]="addDishVenue().createVenueMode"
        (closed)="addDishModalOpen.set(false)"
        (submitted)="onDishSubmitted($event)"
      />
    </ion-content>
  `
})
export class DeckPage implements OnInit {
  protected readonly store = inject(DeckStore);
  protected readonly offlineQueue = inject(OfflineQueueService);
  protected readonly network = inject(NetworkService);
  private readonly haptics = inject(HapticsService);
  private readonly geolocation = inject(GeolocationService);

  protected readonly sessionTarget = SESSION_TARGET;

  @ViewChild(SwipeDeckComponent) private swipeDeck?: SwipeDeckComponent;

  readonly detailModalOpen = signal(false);
  readonly profileModalOpen = signal(false);
  readonly selectedEntry = signal<RankedDishCandidate | null>(null);
  readonly addDishModalOpen = signal(false);
  readonly addDishVenue = signal<{
    readonly venuePlaceId?: string;
    readonly venueName: string;
    readonly createVenueMode: boolean;
  }>({
    venuePlaceId: undefined,
    venueName: '',
    createVenueMode: false
  });
  readonly activeMicroTag = signal<ActiveMicroTagState | null>(null);
  readonly recapDismissed = signal(false);
  readonly toastMessage = signal<string | null>(null);

  readonly isModalOpen = computed(
    () => this.detailModalOpen() || this.addDishModalOpen() || this.profileModalOpen()
  );

  readonly sessionProgressPercent = computed(() =>
    Math.min(100, Math.round((this.store.sessionCount() / SESSION_TARGET) * 100))
  );

  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    // Non-blocking warm-up of geolocation facade with safe web fallback
    void this.geolocation.getCurrentPosition();
  }

  openProfile(): void {
    this.profileModalOpen.set(true);
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    const recapVisible = this.store.isRecapReady() && !this.recapDismissed();

    if (event.key === 'Escape') {
      if (this.addDishModalOpen()) {
        this.addDishModalOpen.set(false);
      } else if (this.detailModalOpen()) {
        this.detailModalOpen.set(false);
      } else if (this.profileModalOpen()) {
        this.profileModalOpen.set(false);
      }
      return;
    }

    if (this.isModalOpen() || recapVisible) {
      return;
    }

    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        this.onActionButton('right');
        break;
      case 'ArrowLeft':
        event.preventDefault();
        this.onActionButton('left');
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.onActionButton('up');
        break;
      case 'ArrowDown':
        event.preventDefault();
        this.onActionButton('down');
        break;
      case 'z':
      case 'Z':
        event.preventDefault();
        this.onUndo();
        break;
    }
  }

  onSegmentChange(event: CustomEvent<{ value?: string | number }>): void {
    const raw = event.detail?.value;
    if (raw === 'discover' || raw === 'review') {
      this.setMode(raw);
    }
  }

  setMode(mode: SwipeMode): void {
    this.store.setMode(mode);
    if (mode !== 'review') {
      this.activeMicroTag.set(null);
    }
    void this.haptics.impactLight();
  }

  onActionButton(direction: SwipeDirection): void {
    if (this.store.isEmpty()) {
      return;
    }
    if (this.swipeDeck) {
      this.swipeDeck.triggerSwipe(direction);
    } else {
      this.commitSwipe(direction);
    }
  }

  onCardSwiped(payload: { readonly direction: SwipeDirection; readonly candidate: DishCandidate }): void {
    this.commitSwipe(payload.direction, payload.candidate);
  }

  onCardTapped(entry: RankedDishCandidate): void {
    this.selectedEntry.set(entry);
    this.detailModalOpen.set(true);
  }

  onUndo(): void {
    const undone = this.store.undo();
    if (!undone) {
      return;
    }
    this.activeMicroTag.set(null);
    this.recapDismissed.set(false);
    void this.haptics.impactLight();
    this.showToast('Undid last swipe');
  }

  onMicroTagsChanged(payload: { readonly swipeEventId: string; readonly tags: readonly string[] }): void {
    this.offlineQueue.attachSwipeTags(payload.swipeEventId, payload.tags);
  }

  dismissMicroTagBar(): void {
    this.activeMicroTag.set(null);
  }

  onOpenAddDish(venue: { readonly venuePlaceId?: string; readonly venueName: string }): void {
    this.detailModalOpen.set(false);
    this.addDishVenue.set({
      venuePlaceId: venue.venuePlaceId,
      venueName: venue.venueName,
      createVenueMode: !venue.venuePlaceId
    });
    this.addDishModalOpen.set(true);
  }

  onOpenAddSpot(): void {
    this.detailModalOpen.set(false);
    this.addDishVenue.set({
      venuePlaceId: undefined,
      venueName: '',
      createVenueMode: true
    });
    this.addDishModalOpen.set(true);
  }

  onDishSubmitted(payload: OutboxDishSubmissionPayload): void {
    this.addDishModalOpen.set(false);
    const label = payload.needsPlaceIdResolution
      ? `Queued "${payload.rawDishName}" at ${payload.venueName}`
      : `Queued "${payload.rawDishName}"`;
    this.showToast(label);
  }

  onContinueNextRound(): void {
    this.store.continueNextRound();
    this.recapDismissed.set(false);
    this.activeMicroTag.set(null);
  }

  onExpandRadius(): void {
    this.store.expandRadius(2);
    this.recapDismissed.set(true);
    this.showToast('Radius expanded (+2 km)');
  }

  onRelaxFilters(): void {
    this.store.relaxFilters();
    this.recapDismissed.set(true);
    this.showToast('Filters relaxed');
  }

  private commitSwipe(direction: SwipeDirection, candidateOverride?: DishCandidate): void {
    const candidate = candidateOverride ?? this.store.activeCard()?.candidate;
    const event = this.store.swipe(direction);
    if (!event) {
      return;
    }

    if (event.mode === 'review' && (direction === 'left' || direction === 'right')) {
      const defaults = direction === 'right' ? DEFAULT_REVIEW_TAGS_RIGHT : DEFAULT_REVIEW_TAGS_LEFT;
      const mergedTags = Array.from(
        new Set([...(candidate?.cuisineTags ?? []), ...defaults])
      ).slice(0, 4);

      this.activeMicroTag.set({
        swipeEventId: event.id,
        tags: mergedTags,
        direction
      });
    } else if (direction === 'up') {
      this.showToast('Saved to shortlist');
    } else if (direction === 'down') {
      this.showToast('Hidden from future decks');
    }

    if (this.store.sessionCount() === SESSION_TARGET) {
      this.recapDismissed.set(false);
    }
  }

  private showToast(message: string): void {
    this.toastMessage.set(message);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => this.toastMessage.set(null), 1900);
  }
}
