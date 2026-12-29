import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/deck/deck-page.component').then((m) => m.DeckPageComponent)
  },
  { path: '**', redirectTo: '' }
];
