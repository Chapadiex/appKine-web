import { Location } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { PlataformaService } from '../../../../api/generated';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { IaDelCentro } from '../../components/ia-del-centro/ia-del-centro';
import { RUTA_SUSCRIPCIONES_DE_PLATAFORMA } from '../../models/rutas-de-plataforma';

/**
 * Plataforma → Centros y suscripciones → IA del centro: la pantalla propia de la IA de un centro.
 * El contenido es `app-ia-del-centro`; acá van el título con el nombre y el "Volver", que deja al
 * usuario en el mismo lugar del listado (filtros, página y fila abierta viven en su URL).
 */
@Component({
  selector: 'app-ia-de-centro-page',
  imports: [Alerta, CabeceraDePagina, IaDelCentro],
  templateUrl: './ia-de-centro-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IaDeCentroPage {
  private readonly plataforma = inject(PlataformaService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly destroyRef = inject(DestroyRef);

  /** Ruta `centros/:orgId/inteligencia-artificial`, por `withComponentInputBinding`. */
  readonly orgId = input.required<string>();
  /** `?nombre=` opcional, solo para el título. */
  readonly nombre = input<string>();

  /** `null` si la dirección no identifica a un centro. */
  protected readonly id = computed(() => {
    const valor = Number(this.orgId());
    return Number.isInteger(valor) && valor > 0 ? valor : null;
  });

  private readonly nombreLeido = signal<string | null>(null);
  protected readonly titulo = computed(() => {
    const nombre = this.nombre() || this.nombreLeido();
    return nombre ? `Inteligencia artificial · ${nombre}` : 'Inteligencia artificial del centro';
  });

  /** Destino real del enlace (para abrirlo en otra pestaña o ver su dirección). */
  protected readonly rutaDelListado = RUTA_SUSCRIPCIONES_DE_PLATAFORMA;
  private readonly parametrosDelListado = computed(() => ({ abierto: this.id() ?? undefined }));
  /** `href` real: `routerLink` navegaría también al hacer "atrás", así que se arma a mano. */
  protected readonly hrefDelListado = computed(() =>
    this.router.serializeUrl(
      this.router.createUrlTree([this.rutaDelListado], {
        queryParams: this.parametrosDelListado(),
      }),
    ),
  );

  constructor() {
    effect(() => {
      const id = this.id();
      const conNombre = !!this.nombre();
      untracked(() => {
        this.nombreLeido.set(null);
        if (id == null || conNombre) return;
        this.plataforma
          .getDatosDeCentroEnPlataforma({ orgId: id })
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (centro) => this.nombreLeido.set(centro.name ?? null),
            // Sin nombre el título genérico alcanza: no es motivo para tapar la pantalla.
            error: () => undefined,
          });
      });
    });
  }

  /** Con navegación previa en la app, vuelve atrás; con link directo, va al listado con la fila abierta. */
  protected volver(evento: MouseEvent): void {
    // Ctrl/Cmd/Shift o botón del medio: que el navegador abra el listado en otra pestaña.
    if (evento.ctrlKey || evento.metaKey || evento.shiftKey || evento.button !== 0) return;
    evento.preventDefault();
    // Solo "atrás" si se vino del listado: desde el historial, atrás volvería al historial.
    const previa = this.router.lastSuccessfulNavigation()?.previousNavigation;
    if (
      previa &&
      this.router.serializeUrl(previa.finalUrl ?? previa.initialUrl).startsWith(this.rutaDelListado)
    ) {
      this.location.back();
      return;
    }
    this.router
      .navigate([this.rutaDelListado], { queryParams: this.parametrosDelListado() })
      .catch(() => undefined);
  }
}
