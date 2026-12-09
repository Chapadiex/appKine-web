import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, catchError, forkJoin, of } from 'rxjs';

import { ContratacionService } from '../../../../../api/generated/api/contratacion.service';
import { PagosService } from '../../../../../api/generated/api/pagos.service';
import { PlataformaService } from '../../../../../api/generated/api/plataforma.service';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';
import { contenidoDeSuscripcion } from './frases-de-suscripcion';

/** Una lectura secundaria que falla (o 404) no rompe el bloque: la frase simplemente no va. */
function opcional<T>(lectura: Observable<T>): Observable<T | null> {
  return lectura.pipe(catchError(() => of(null)));
}

/**
 * Bloque "Suscripción" del acordeón de un centro: plazo, débito automático, último cobro y cargos
 * pendientes. Solo lee; los textos salen de `contenidoDeSuscripcion`.
 */
@Component({
  selector: 'app-resumen-suscripcion',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen],
  template: `
    <app-bloque-de-resumen
      titulo="Suscripción"
      [idDelBloque]="idDelBloque()"
      [lectura]="lectura()"
      [atajo]="atajo"
      (irA)="irA.emit($event)"
      (reintentar)="leer()"
    />
  `,
})
export class ResumenSuscripcion {
  private readonly pagos = inject(PagosService);
  private readonly plataforma = inject(PlataformaService);
  private readonly contratacion = inject(ContratacionService);
  private readonly destroyRef = inject(DestroyRef);

  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  protected readonly atajo: AtajoDelBloque = {
    texto: 'Cobros',
    seccion: 'cobros',
    etiqueta: 'Ver los cobros y la suscripción',
  };

  protected readonly lectura = signal<LecturaDelBloque>({ tipo: 'cargando' });

  /** Lectura vigente: cada pedido nuevo cancela el anterior. */
  private numeroDePedido = 0;

  constructor() {
    effect(() => {
      this.centro();
      this.leer();
    });
  }

  protected leer(): void {
    const centro = this.centro();
    const orgId = centro.id;
    const pedido = ++this.numeroDePedido;
    if (orgId === undefined) {
      this.lectura.set({
        tipo: 'listo',
        contenido: contenidoDeSuscripcion({
          centro,
          debito: null,
          ultimoCobro: null,
          cargosPendientes: null,
        }),
      });
      return;
    }
    this.lectura.set({ tipo: 'cargando' });
    forkJoin({
      debito: opcional(this.pagos.verDebitoAutomaticoDePlataforma({ orgId })),
      cobros: opcional(this.plataforma.listCobrosDeSuscripcion({ orgId })),
      ajustes: opcional(this.contratacion.getAjustesDeContratacion({ orgId })),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ debito, cobros, ajustes }) => {
        if (pedido !== this.numeroDePedido) return;
        // El más nuevo no anulado: el servidor devuelve primero los últimos, pero no se confía.
        const ultimoCobro =
          (cobros ?? [])
            .filter((c) => !c.anuladoEn)
            .sort((a, b) => (b.registradoEn ?? '').localeCompare(a.registradoEn ?? ''))[0] ?? null;
        this.lectura.set({
          tipo: 'listo',
          contenido: contenidoDeSuscripcion({
            centro,
            debito,
            ultimoCobro,
            sinCobros: cobros !== null && ultimoCobro === null,
            cargosPendientes: ajustes
              ? (ajustes.cargos ?? []).filter((c) => c.estado === 'PENDIENTE').length
              : null,
          }),
        });
      });
  }
}
