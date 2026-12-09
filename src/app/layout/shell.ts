import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map } from 'rxjs';
import { AuthService } from '../core/auth/auth.service';
import { ProfileService } from '../core/profile/profile.service';
import { apiErrorMessage } from '../core/http-errors';
import { NAV_ITEMS, SETTINGS_ITEM, urlInSection } from './navigation';
import { ChatService } from '../features/personas/chat.service';

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, NgbDropdownModule],
  templateUrl: './shell.html',
  styleUrl: './shell.scss',
  host: { '(document:keydown.escape)': 'moreOpen.set(false)' },
})
export class Shell {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly profile = inject(ProfileService);

  protected readonly navItems = NAV_ITEMS;
  protected readonly settingsItem = SETTINGS_ITEM;
  protected readonly mobileItems = NAV_ITEMS.filter((item) => item.mobile);
  protected readonly moreItems = [...NAV_ITEMS.filter((item) => !item.mobile), SETTINGS_ITEM];

  protected readonly chat = inject(ChatService);
  protected readonly moreOpen = signal(false);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
    ),
    { initialValue: this.router.url },
  );
  /** "Más" queda marcado si estás en una de sus pantallas (Salud, Ajustes…). */
  protected readonly moreActive = computed(() => urlInSection(this.url(), this.moreItems.map((item) => item.path)));
  protected readonly loadError = signal<string | null>(null);
  protected readonly displayName = computed(() => this.profile.me()?.displayName ?? this.auth.email() ?? '');
  protected readonly initials = computed(() => {
    const source = this.profile.me()?.displayName ?? this.auth.email() ?? '?';
    return source
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join('');
  });

  constructor() {
    void this.loadProfile();
    this.chat.watchUnread(inject(DestroyRef));
    this.router.events.pipe(filter((event) => event instanceof NavigationEnd)).subscribe(() => this.moreOpen.set(false));
  }

  protected async loadProfile(): Promise<void> {
    this.loadError.set(null);
    try {
      await this.profile.load();
    } catch (error) {
      this.loadError.set(apiErrorMessage(error, 'No pudimos cargar tu perfil.'));
    }
  }

  protected async signOut(): Promise<void> {
    await this.auth.signOut();
    this.profile.clear();
    this.chat.clear();
    await this.router.navigateByUrl('/auth/ingresar');
  }
}
