import { Component, input, signal } from '@angular/core';
import { browserDecimalSeparator, downloadGroupXlsx, groupTsv, type ExportableGroup } from './group-export';

/** Botones "Excel" y "Google Sheets" de un grupo de gastos. */
@Component({
  selector: 'app-group-export-buttons',
  template: `
    <div class="d-flex flex-wrap gap-2">
      <button type="button" class="btn btn-outline-primary" (click)="excel()" [disabled]="busy()">
        <i class="fa-solid fa-file-excel me-1" aria-hidden="true"></i>Descargar Excel
      </button>
      <button type="button" class="btn btn-outline-primary" (click)="sheets()" [disabled]="busy()">
        <i class="fa-solid fa-table me-1" aria-hidden="true"></i>Abrir en Google Sheets
      </button>
    </div>
    @if (message(); as m) {
      <p class="small mt-2 mb-0" [class.text-danger]="m.kind === 'error'" role="status">
        {{ m.text }}
        @if (m.link) {
          <a href="https://sheets.new" target="_blank" rel="noopener">Abrir una planilla nueva</a>
        }
      </p>
    }
  `,
})
export class GroupExportButtons {
  readonly data = input.required<ExportableGroup>();

  protected readonly busy = signal(false);
  protected readonly message = signal<{ kind: 'info' | 'error'; text: string; link?: boolean } | null>(null);

  protected async excel(): Promise<void> {
    this.busy.set(true);
    this.message.set(null);
    try {
      await downloadGroupXlsx(this.data());
    } catch {
      this.message.set({ kind: 'error', text: 'No pudimos armar el Excel. Inténtalo de nuevo.' });
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Copia el grupo como tabla y abre una planilla nueva de Google Sheets para pegarlo.
   * No se envía nada a Google: lo pega la persona en su propia cuenta.
   */
  protected async sheets(): Promise<void> {
    this.message.set(null);
    try {
      // Primero se copia (exige que la página tenga el foco) y después se abre la pestaña.
      await navigator.clipboard.writeText(groupTsv(this.data(), browserDecimalSeparator()));
    } catch {
      this.message.set({ kind: 'error', text: 'No pudimos copiar. Descarga el Excel y ábrelo en Google Sheets con Archivo → Importar.' });
      return;
    }
    const tab = window.open('https://sheets.new', '_blank');
    if (tab) tab.opener = null;
    this.message.set({
      kind: 'info',
      text: tab
        ? 'Copiamos el grupo. En la planilla nueva, pega con Ctrl+V (⌘V en Mac).'
        : 'Copiamos el grupo. Abre una planilla nueva y pega con Ctrl+V (⌘V en Mac):',
      link: !tab,
    });
  }
}
