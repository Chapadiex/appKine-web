import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** STUB: lo reemplaza el worker de la página de IA. */
@Component({
  selector: 'app-ia-de-centro-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p>Inteligencia artificial del centro {{ orgId() }}</p>`,
})
export class IaDeCentroPage {
  /** Ruta `centros/:orgId/inteligencia-artificial`, por `withComponentInputBinding`. */
  readonly orgId = input.required<string>();
}
