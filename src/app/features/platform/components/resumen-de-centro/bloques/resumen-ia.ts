import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { IAIntegradaPlataformaService } from '../../../../../api/generated/api/ia-integrada-plataforma.service';
import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { PlatformOrganizationResponse } from '../../../../../api/generated/model/platform-organization-response';
import { mensajeDeError } from '../../../../../core/models/mensaje-de-error';
import { BarraDeUso } from '../../../../../shared/components/barra-de-uso/barra-de-uso';
import { BloqueDeResumen } from '../bloque-de-resumen';
import { LecturaDelBloque, SeccionDelPanel } from '../resumen-de-centro.model';
import { atajoDeIa, contenidoDeIa, necesitaLecturaDeIa, porcentajeDeLaBarra } from './frases-de-ia';

type Lectura =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'error'; readonly mensaje: string }
  | { readonly tipo: 'listo'; readonly ia: IaDePlataforma | null };

/**
 * Bloque "IA" del acordeón de un centro: solo lectura. Con IA integrada pide la ficha a la
 * plataforma; con su propia clave o sin IA alcanza con la fila del listado y no pide nada.
 */
@Component({
  selector: 'app-resumen-ia',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BloqueDeResumen, BarraDeUso],
  template: `
    <app-bloque-de-resumen
      titulo="IA"
      [idDelBloque]="idDelBloque()"
      [lectura]="lecturaDelBloque()"
      [atajo]="atajo()"
      (irA)="irA.emit($event)"
      (reintentar)="reintentar()"
    >
      @let porcentaje = porcentajeDeLaBarra();
      @if (porcentaje !== null) {
        <app-barra-de-uso [porcentaje]="porcentaje" etiqueta="Cupo de IA usado" [compacta]="true" />
      }
    </app-bloque-de-resumen>
  `,
})
export class ResumenIa {
  private readonly api = inject(IAIntegradaPlataformaService);

  readonly centro = input.required<PlatformOrganizationResponse>();
  readonly idDelBloque = input.required<string>();
  readonly irA = output<SeccionDelPanel>();

  private readonly lectura = signal<Lectura>({ tipo: 'cargando' });
  private readonly intento = signal(0);

  private readonly ia = computed(() => {
    const l = this.lectura();
    return l.tipo === 'listo' ? l.ia : null;
  });

  protected readonly lecturaDelBloque = computed<LecturaDelBloque>(() => {
    const l = this.lectura();
    return l.tipo === 'listo'
      ? { tipo: 'listo', contenido: contenidoDeIa(this.centro(), l.ia) }
      : l;
  });
  /** El id a leer; `undefined` si la fila alcanza. Una fila nueva del mismo centro no relee. */
  private readonly orgIdALeer = computed(() => {
    const centro = this.centro();
    return necesitaLecturaDeIa(centro) ? centro.id : undefined;
  });
  protected readonly atajo = computed(() => atajoDeIa(this.centro(), this.ia()));
  protected readonly porcentajeDeLaBarra = computed(() => porcentajeDeLaBarra(this.ia()));

  constructor() {
    effect((alLimpiar) => {
      const orgId = this.orgIdALeer();
      this.intento();
      if (orgId === undefined) {
        this.lectura.set({ tipo: 'listo', ia: null });
        return;
      }
      this.lectura.set({ tipo: 'cargando' });
      const pedido = this.api.getIaDePlataforma({ orgId }).subscribe({
        next: (ia) => this.lectura.set({ tipo: 'listo', ia }),
        error: (error: unknown) =>
          this.lectura.set({ tipo: 'error', mensaje: mensajeDeError(error) }),
      });
      alLimpiar(() => pedido.unsubscribe());
    });
  }

  protected reintentar(): void {
    this.intento.update((n) => n + 1);
  }
}
