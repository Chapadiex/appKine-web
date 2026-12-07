import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { Alerta } from '../../../../shared/components/alerta/alerta';

/**
 * Consumo de IA de un centro (06/12/2026), en la pestaña "Consumo de IA" del panel de Gestionar.
 *
 * DATOS DE EJEMPLO: el backend todavía no mide las llamadas al modelo (modelo, consultas,
 * costo, cupo). El usuario sube esos cambios aparte; mientras tanto la pantalla muestra una fila
 * de ejemplo derivada del id del centro, marcada como tal, para revisar el diseño. Cuando exista
 * la operación del contrato, `consumo` pasa a venir del cliente generado y este mock se borra.
 */
interface ConsumoDeEjemplo {
  readonly modelo: string;
  readonly consultas: number;
  readonly estimadoAkine: number;
  readonly oficialAnthropic: number;
  readonly cupo: number;
  readonly pidioMasCupo: boolean;
}

const MODELOS = ['Sonnet 5.5', 'Haiku 5.5', 'Opus 5.5'] as const;

function consumoDeEjemplo(orgId: number): ConsumoDeEjemplo {
  const semilla = Math.abs(orgId * 2654435761) % 1000;
  const modelo = MODELOS[semilla % MODELOS.length];
  const cupo = [10, 20, 50][semilla % 3];
  const uso = ((semilla * 7) % 95) / 100 + 0.05;
  const estimadoAkine = Math.round(cupo * uso * 100) / 100;
  return {
    modelo,
    consultas: 120 + ((semilla * 13) % 1400),
    estimadoAkine,
    oficialAnthropic: Math.round(estimadoAkine * 0.9 * 100) / 100,
    cupo,
    pidioMasCupo: semilla % 4 === 0,
  };
}

const MONEDA = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const ENTERO = new Intl.NumberFormat('es-AR');

@Component({
  selector: 'app-consumo-de-ia-de-centro',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta],
  template: `
    <section class="consumo" aria-labelledby="consumo-titulo" data-testid="consumo-de-ia">
      <h3 id="consumo-titulo">Consumo de IA del mes</h3>
      <app-alerta tipo="info" titulo="Datos de ejemplo">
        <p>
          AKINE todavía no mide el uso de la IA por centro. Estos números son de muestra para
          revisar la pantalla.
        </p>
      </app-alerta>
      @let c = consumo();
      <div class="tabla-scroll">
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
              <td>{{ c.modelo }}</td>
              <td class="tabla__num">{{ entero(c.consultas) }}</td>
              <td class="tabla__num">US$ {{ moneda(c.estimadoAkine) }}</td>
              <td class="tabla__num">US$ {{ moneda(c.oficialAnthropic) }}</td>
              <td class="tabla__num">US$ {{ entero(c.cupo) }}</td>
              <td>
                <span class="uso">
                  <span class="uso__numero">{{ porcentaje() }} %</span>
                  <span
                    class="uso__barra"
                    role="meter"
                    aria-label="Uso del cupo"
                    aria-valuemin="0"
                    aria-valuemax="100"
                    [attr.aria-valuenow]="porcentaje()"
                  >
                    <span
                      class="uso__relleno"
                      [class.uso__relleno--alto]="porcentaje() >= 80"
                      [style.width.%]="porcentaje()"
                    ></span>
                  </span>
                </span>
              </td>
              <td>
                @if (c.pidioMasCupo) {
                  <span class="marca-estado marca-estado--suspendida">Pidió más cupo</span>
                } @else if (porcentaje() >= 80) {
                  <span class="marca-estado marca-estado--suspendida">Cerca del tope</span>
                } @else {
                  <span class="marca-estado marca-estado--activa">Activo</span>
                }
              </td>
            </tr>
          </tbody>
        </table>
      </div>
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
    .tabla__num {
      text-align: end;
      font-variant-numeric: tabular-nums;
    }
    .uso {
      display: inline-flex;
      align-items: center;
      gap: var(--esp-2);
      min-inline-size: 8rem;
    }
    .uso__numero {
      font-variant-numeric: tabular-nums;
      min-inline-size: 3ch;
    }
    .uso__barra {
      flex: 1;
      block-size: 0.5rem;
      border-radius: 999px;
      background: var(--color-borde-sutil);
      overflow: hidden;
    }
    .uso__relleno {
      display: block;
      block-size: 100%;
      border-radius: inherit;
      background: var(--color-marca-fondo);
    }
    .uso__relleno--alto {
      background: var(--color-aviso-vivo);
    }
  `,
})
export class ConsumoDeIaDeCentro {
  readonly orgId = input.required<number | undefined>();

  protected readonly consumo = computed(() => consumoDeEjemplo(this.orgId() ?? 0));
  protected readonly porcentaje = computed(() => {
    const c = this.consumo();
    return Math.min(100, Math.round((c.estimadoAkine / c.cupo) * 100));
  });

  protected moneda(valor: number): string {
    return MONEDA.format(valor);
  }

  protected entero(valor: number): string {
    return ENTERO.format(valor);
  }
}
