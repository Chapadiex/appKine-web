import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';

import { IAIntegradaPlataformaService } from '../../../../api/generated/api/ia-integrada-plataforma.service';
import { IaDePlataforma } from '../../../../api/generated/model/ia-de-plataforma';
import {
  BarraDeUso,
  porcentajeEntero,
} from '../../../../shared/components/barra-de-uso/barra-de-uso';
import { formatearCupo, formatearDolares } from '../../../../shared/utils/dolares';
import { marcaDeIa } from '../../models/marca-de-ia';
import { MODELOS_DE_IA } from '../../models/modelos-de-ia';
import { mensajeDeError } from '../../../../core/models/mensaje-de-error';

type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly ia: IaDePlataforma }
  | { readonly tipo: 'error'; readonly mensaje: string };

/**
 * Consumo de IA del mes de un centro, desplegado debajo de su fila en el listado de Suscripciones.
 * Es solo lectura: la clave, el modelo y el cupo se operan en la pestaña "Inteligencia artificial"
 * del panel. Con la key del centro o sin IA la plataforma no ve consumo.
 */
@Component({
  selector: 'app-consumo-de-ia-de-centro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BarraDeUso],
  template: `
    <section class="consumo" aria-label="Consumo de IA del mes" data-testid="consumo-de-ia">
      <h3>Consumo de IA del mes</h3>
      @let e = estado();
      @if (e.tipo === 'cargando') {
        <p class="estado estado--cargando" role="status">Leyendo el consumo…</p>
      } @else if (e.tipo === 'error') {
        <p role="alert">No pudimos leer el consumo: {{ e.mensaje }}</p>
      } @else if (e.tipo === 'listo') {
        @if (e.ia.nivelIa === 'PROPIA') {
          <p>Usa IA con su key. Por privacidad, AKINE no ve su consumo.</p>
        } @else if (e.ia.nivelIa === 'NINGUNA') {
          <p>No contrató IA.</p>
        } @else if (e.ia.estado === 'FALTA_CLAVE') {
          @let m = marca('FALTA_LA_CLAVE');
          <p>
            <span class="marca-estado marca-estado--{{ m.clase }}">{{ m.texto }}</span>
            La IA de este centro no funciona todavía.
          </p>
        } @else if (e.ia.consumo; as c) {
          <div class="tabla-scroll" tabindex="0" role="region" aria-label="Detalle del consumo">
            <table class="tabla">
              <thead>
                <tr>
                  <th scope="col">Modelo</th>
                  <th scope="col" class="tabla__num">Consultas</th>
                  <th scope="col" class="tabla__num">Estimado AKINE</th>
                  <th scope="col" class="tabla__num">Oficial Anthropic</th>
                  <th scope="col" class="tabla__num">Cupo</th>
                  <th scope="col">Uso</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{{ modelo(e.ia.modelo) }}</td>
                  <td class="tabla__num">{{ c.consultas }}</td>
                  <td class="tabla__num">{{ dolares(c.costoEstimadoUsd) }}</td>
                  <td class="tabla__num">{{ dolares(c.costoOficialUsd) || '—' }}</td>
                  <td class="tabla__num">{{ cupo(c.cupoUsd) }}</td>
                  <td class="uso">
                    <span>{{ porcentaje(c.porcentajeDelCupo) }} %</span>
                    <app-barra-de-uso
                      [porcentaje]="c.porcentajeDelCupo ?? 0"
                      etiqueta="Cupo usado"
                    />
                  </td>
                  <td>
                    @let m =
                      marca(
                        e.ia.estado === 'NO_FUNCIONA'
                          ? 'NO_FUNCIONA'
                          : c.agotado
                            ? 'CUPO_AGOTADO'
                            : c.superoAviso
                              ? 'CERCA_DEL_CUPO'
                              : 'ACTIVO'
                      );
                    <span class="marca-estado marca-estado--{{ m.clase }}">{{ m.texto }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        } @else if (e.ia.estado === 'NO_FUNCIONA') {
          @let m = marca('NO_FUNCIONA');
          <p>
            <span class="marca-estado marca-estado--{{ m.clase }}">{{ m.texto }}</span>
            La IA de este centro no está funcionando.
          </p>
        } @else {
          <p>Todavía no hay consumo registrado.</p>
        }
      }
    </section>
  `,
  styles: `
    .consumo {
      display: grid;
      gap: var(--esp-3);
      padding-block: var(--esp-3);
    }
    h3 {
      margin: 0;
      font-size: 1.0625rem;
    }
    p {
      margin: 0;
    }
    .tabla__num {
      text-align: end;
      font-variant-numeric: tabular-nums;
    }
    .uso {
      min-inline-size: 8rem;
      font-variant-numeric: tabular-nums;
    }
  `,
})
export class ConsumoDeIaDeCentro {
  private readonly api = inject(IAIntegradaPlataformaService);

  readonly orgId = input.required<number | undefined>();

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  protected readonly dolares = formatearDolares;
  protected readonly cupo = formatearCupo;
  protected readonly marca = marcaDeIa;
  protected readonly porcentaje = porcentajeEntero;

  constructor() {
    effect((alLimpiar) => {
      const orgId = this.orgId();
      if (orgId === undefined) return;
      this.estado.set({ tipo: 'cargando' });
      const pedido = this.api.getIaDePlataforma({ orgId }).subscribe({
        next: (ia) => this.estado.set({ tipo: 'listo', ia }),
        error: (error: unknown) =>
          this.estado.set({
            tipo: 'error',
            mensaje: mensajeDeError(error),
          }),
      });
      alLimpiar(() => pedido.unsubscribe());
    });
  }

  protected modelo(id: string | undefined): string {
    return id ? (MODELOS_DE_IA[id]?.nombre ?? id) : '—';
  }
}
