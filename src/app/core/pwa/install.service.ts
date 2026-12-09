import { Injectable, signal } from '@angular/core';

/** Evento de Chrome/Android para ofrecer la instalación (no está en los tipos de TypeScript). */
interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export type InstallPlatform = 'installed' | 'prompt' | 'ios' | 'other';

/** Detecta si la app corre instalada (pantalla de inicio) y si el navegador ofrece instalarla. */
export function detectPlatform(nav: { userAgent: string; maxTouchPoints?: number; standalone?: boolean }, standaloneMedia: boolean): Exclude<InstallPlatform, 'prompt'> {
  if (standaloneMedia || nav.standalone) return 'installed';
  // iPadOS se presenta como Mac: se reconoce por la pantalla táctil.
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && (nav.maxTouchPoints ?? 0) > 1);
  return ios ? 'ios' : 'other';
}

@Injectable({ providedIn: 'root' })
export class InstallService {
  private deferred: InstallPromptEvent | null = null;
  readonly platform = signal<InstallPlatform>(
    typeof window === 'undefined'
      ? 'other'
      : detectPlatform(navigator as Navigator & { standalone?: boolean }, window.matchMedia?.('(display-mode: standalone)').matches ?? false),
  );

  constructor() {
    if (typeof window === 'undefined') return;
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferred = event as InstallPromptEvent;
      if (this.platform() !== 'installed') this.platform.set('prompt');
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.platform.set('installed');
    });
  }

  /** Abre el diálogo de instalación de Chrome/Android. */
  async install(): Promise<boolean> {
    const event = this.deferred;
    if (!event) return false;
    this.deferred = null;
    await event.prompt();
    const { outcome } = await event.userChoice;
    if (outcome === 'accepted') this.platform.set('installed');
    return outcome === 'accepted';
  }
}
