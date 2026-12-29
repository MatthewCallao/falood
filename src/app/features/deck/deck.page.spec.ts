import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OfflineQueueService, OutboxItem, SYNC_TRANSPORT } from '../../core/sync/offline-queue.service';
import { NetworkReconnectListener, NetworkService } from '../../platform/network.service';
import { AddDishModalComponent } from '../review-composer/add-dish-modal.component';
import { DeckPage } from './deck.page';
import { DeckStore } from './state/deck.store';

class StubNetworkService {
  private readonly _isOnline = signal(false);
  private readonly listeners = new Set<NetworkReconnectListener>();
  readonly isOnline = this._isOnline.asReadonly();

  onReconnect(listener: NetworkReconnectListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

describe('DeckPage & Slice 4 UI', () => {
  let fixture: ComponentFixture<DeckPage>;
  let page: DeckPage;
  let store: DeckStore;
  let queue: OfflineQueueService;

  beforeEach(async () => {
    localStorage.clear();

    await TestBed.configureTestingModule({
      imports: [DeckPage],
      providers: [
        DeckStore,
        OfflineQueueService,
        { provide: NetworkService, useClass: StubNetworkService },
        {
          provide: SYNC_TRANSPORT,
          useValue: {
            flush: async (items: readonly OutboxItem[]) => ({
              succeededKeys: items.map((i) => i.idempotencyKey),
              failedKeys: []
            })
          }
        }
      ]
    }).compileComponents();

    store = TestBed.inject(DeckStore);
    queue = TestBed.inject(OfflineQueueService);
    fixture = TestBed.createComponent(DeckPage);
    page = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('switches mode between discover and review', () => {
    page.setMode('review');
    fixture.detectChanges();
    expect(store.mode()).toBe('review');

    page.setMode('discover');
    fixture.detectChanges();
    expect(store.mode()).toBe('discover');
  });

  it('disables undo initially and restores state on undo after swipe', () => {
    const host = fixture.nativeElement as HTMLElement;
    const undoBtn = host.querySelector('.btn-undo') as HTMLButtonElement;
    expect(undoBtn.disabled).toBeTrue();

    const firstCandidate = store.activeCard()!.candidate;
    page.onCardSwiped({ direction: 'right', candidate: firstCandidate });
    fixture.detectChanges();

    expect(store.sessionCount()).toBe(1);
    expect(undoBtn.disabled).toBeFalse();

    page.onUndo();
    fixture.detectChanges();
    expect(store.sessionCount()).toBe(0);
    expect(undoBtn.disabled).toBeTrue();
  });

  it('shows micro-tag bar after review swipe and attaches tags to queued swipeEventId', () => {
    page.setMode('review');
    const candidate = store.activeCard()!.candidate;
    page.onCardSwiped({ direction: 'right', candidate });
    fixture.detectChanges();

    const microState = page.activeMicroTag();
    expect(microState).not.toBeNull();
    expect(microState!.direction).toBe('right');

    page.onMicroTagsChanged({
      swipeEventId: microState!.swipeEventId,
      tags: ['crispy', 'would reorder']
    });

    const queued = queue.items().find((i) => i.idempotencyKey === microState!.swipeEventId);
    expect(queued?.kind).toBe('swipe');
    if (queued?.kind === 'swipe') {
      expect(queued.payload.tags).toEqual(['crispy', 'would reorder']);
    }
  });

  it('enqueues crowdsourced dish submission anchored to venuePlaceId', () => {
    const addFixture = TestBed.createComponent(AddDishModalComponent);
    addFixture.componentRef.setInput('venuePlaceId', 'place-test-venue');
    addFixture.componentRef.setInput('venueName', 'Test Kitchen');
    addFixture.detectChanges();

    const comp = addFixture.componentInstance;
    comp.dishName.set('Crispy Pork Belly');
    comp.priceInput.set('340');
    comp.toggleDietary('spicy');
    comp.submit();

    const item = queue.items().find((entry) => entry.kind === 'submission');
    expect(item).toBeDefined();
    if (item?.kind === 'submission') {
      expect(item.idempotencyKey).toBe(item.payload.submissionEventId);
      expect(item.payload.venuePlaceId).toBe('place-test-venue');
      expect(item.payload.rawDishName).toBe('Crispy Pork Belly');
      expect(item.payload.pricePhp).toBe(340);
      expect(item.payload.dietaryTags).toEqual(['spicy']);
      expect(item.payload.source).toBe('user');
    }
  });

  it('seeds 20 Mandaue dishes with matching score summaries and fallback dishes beyond 2 km and 6 km', async () => {
    const { MOCK_DISHES, MOCK_DISH_SCORES } = await import('../../core/data/mock-dishes');
    expect(MOCK_DISHES.length).toBe(20);
    expect(MOCK_DISHES.every((d) => d.imageAspectRatio === '4:5' && d.source === 'curated' && !!d.venuePlaceId)).toBeTrue();
    expect(MOCK_DISHES.some((d) => d.distanceKm > 6)).toBeTrue();
    expect(MOCK_DISHES.every((d) => Boolean(MOCK_DISH_SCORES[d.id]))).toBeTrue();
    const badges = new Set(MOCK_DISHES.map((d) => MOCK_DISH_SCORES[d.id].badge));
    expect(badges.has('new')).toBeTrue();
    expect(badges.has('trending')).toBeTrue();
    expect(badges.has('verified')).toBeTrue();
  });

  it('handles SessionRecapComponent Enter/Escape shortcuts and Share to Group Chat', async () => {
    const { SessionRecapComponent } = await import('./components/session-recap.component');
    const recapFixture = TestBed.createComponent(SessionRecapComponent);
    const recap = recapFixture.componentInstance;
    const continued = jasmine.createSpy('continued');
    const dismissed = jasmine.createSpy('dismissed');
    recap.continueRequested.subscribe(continued);
    recap.dismissed.subscribe(dismissed);
    recapFixture.componentRef.setInput('topCravings', [store.activeCard()!.candidate]);
    recapFixture.detectChanges();

    recap.onKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(continued).toHaveBeenCalledTimes(1);

    recap.onKeyDown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dismissed).toHaveBeenCalledTimes(1);

    await recap.shareToGroupChat();
    expect(recap.shareFeedback()).not.toBeNull();
  });

  it('emits expand and relax actions from EmptyDeckComponent and relaxes store filters', async () => {
    const { EmptyDeckComponent } = await import('./components/empty-deck.component');
    const emptyFixture = TestBed.createComponent(EmptyDeckComponent);
    const empty = emptyFixture.componentInstance;
    const expanded = jasmine.createSpy('expanded');
    const relaxed = jasmine.createSpy('relaxed');
    empty.expandRequested.subscribe(expanded);
    empty.relaxRequested.subscribe(relaxed);
    emptyFixture.detectChanges();

    const buttons = Array.from(
      (emptyFixture.nativeElement as HTMLElement).querySelectorAll('button')
    );
    buttons[0].click();
    buttons[1].click();
    expect(expanded).toHaveBeenCalledTimes(1);
    expect(relaxed).toHaveBeenCalledTimes(1);

    const beforeCount = store.rankedDeck().length;
    store.expandRadius(2);
    expect(store.rankedDeck().length).toBeGreaterThan(beforeCount);

    store.relaxFilters();
    expect(store.profile().blockedDietaryTags.length).toBe(0);
    expect(store.profile().maxPriceTier).toBe(4);
    expect(store.profile().maxDistanceKm).toBeGreaterThanOrEqual(12);
  });
});
