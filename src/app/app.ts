import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { IonApp } from '@ionic/angular';

@Component({
  selector: 'app-root',
  imports: [IonApp, RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: { 'attr.aria-label': 'Falood' }
})
export class App {
  protected readonly title = signal('Falood');
}
