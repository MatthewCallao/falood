import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/deck/deck.page').then((m) => m.DeckPage)
  },
  { path: '**', redirectTo: '' }
];
