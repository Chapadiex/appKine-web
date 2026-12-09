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
import { Subscription, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { ContratacionService } from '../../../../../api/generated/api/contratacion.service';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { nivelDeIa } from '../../../models/contratacion';
import { mensajeDeError } from '../../../../../core/models/mensaje-de-error';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { AtajoDelBloque, LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';
import { contenidoDeContratado } from './frases-de-contratado';

/**
 * Bloque "Contratado" del acordeón de un centro: plan, servicios, IA y cambio programado. Solo
 * lee; si falla la lectura del cambio programado se arma igual, sin ese dato.
 */
@Component({
  selector: 'app-resumen-contratado',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen],
  template: `
    <app-bloque-de-resumen
      titulo="Contratado"
      [idDelBloque]="idDelBloque()"
      [lectura]="lectura()"
      [atajo]="atajo"
      (irA)="irA.emit($event)"
      (reintentar)="leer()"
    />
  `,
})
export class ResumenContratado {
  protected readonly atajo: AtajoDelBloque = {
    texto: 'Cambiar',
    seccion: 'suscripcion',
    etiqueta: 'Cambiar la contratación',
  };
  private readonly api = inject(ContratacionService);
  private readonly destruccion = inject(DestroyRef);

  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  protected readonly lectura = signal<LecturaDelBloque>({ tipo: 'cargando' });
  private pedido: Subscription | null = null;

  constructor() {
    effect(() => {
      this.centro();
      this.leer();
    });
  }

  protected leer(): void {
    const centro = this.centro();
    const orgId = centro.id;
    this.pedido?.unsubscribe();
    if (orgId === undefined) return;
    this.lectura.set({ tipo: 'cargando' });
    this.pedido = forkJoin({
      contratacion: this.api.getContratacionDeCentroEnPlataforma({ orgId }),
      ajustes: this.api.getAjustesDeContratacion({ orgId }).pipe(
        map((a) => ({ leido: true, cambio: a.cambioProgramado ?? null })),
        catchError(() => of({ leido: false, cambio: null })),
      ),
    })
      .pipe(takeUntilDestroyed(this.destruccion))
      .subscribe({
        next: ({ contratacion: c, ajustes }) =>
          this.lectura.set({
            tipo: 'listo',
            contenido: contenidoDeContratado({
              planCode: c.planCode ?? centro.planCode,
              planName: c.planNombre ?? centro.planName,
              servicios: c.servicios ?? centro.servicios,
              nivelIa: c.adicionales
                ? nivelDeIa(c.adicionales)
                : centro.iaPropia
                  ? 'propia'
                  : centro.ia
                    ? 'integrada'
                    : 'no',
              soloLectura: c.soloLectura,
              cambioProgramado: ajustes.cambio,
              ajustesLeidos: ajustes.leido,
            }),
          }),
        error: (error: unknown) =>
          this.lectura.set({ tipo: 'error', mensaje: mensajeDeError(error) }),
      });
  }
}
