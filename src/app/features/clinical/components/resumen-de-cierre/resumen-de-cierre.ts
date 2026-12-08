import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { CuentaDeLaAtencion } from '../../services/clinical-api';

/** Importe con la moneda, sin decimales si es entero. Vacio si no hay valor. */
function importe(valor: number | undefined, moneda: string | undefined): string {
  if (valor === undefined || !Number.isFinite(valor)) {
    return '';
  }
  const decimales = Number.isInteger(valor) ? 0 : 2;
  try {
    return new Intl.NumberFormat('es-AR', {
      style: 'currency',
      currency: moneda || 'ARS',
      minimumFractionDigits: decimales,
      maximumFractionDigits: decimales,
    }).format(valor);
  } catch {
    return `${valor.toFixed(decimales)} ${moneda ?? ''}`.trim();
  }
}

/**
 * Los dos bloques del cierre (turno por práctica, contrato 0.222.0):
 *
 * <ul>
 *   <li><b>Se hizo:</b> las técnicas registradas en el tratamiento aplicado. No se cobran.</li>
 *   <li><b>Se cobra:</b> la práctica del turno con su arancel, lo que paga la obra social y el
 *       coseguro, con la misma cuenta que muestra la recepción. Sin cotización (atención sin
 *       turno, por ejemplo) se muestra sólo la práctica.</li>
 * </ul>
 *
 * <p>Es sólo lectura: cerrar no cobra (DP-06), la deuda la devenga el servidor al cerrar.
 */
@Component({
  selector: 'app-resumen-de-cierre',
  templateUrl: './resumen-de-cierre.html',
  styleUrl: './resumen-de-cierre.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResumenDeCierre {
  /** Nombres de las técnicas registradas, en orden. */
  readonly tecnicas = input<readonly string[]>([]);
  readonly cuenta = input<CuentaDeLaAtencion | null>(null);
  readonly cargando = input(false);

  protected readonly arancel = computed(() =>
    importe(this.cuenta()?.arancel, this.cuenta()?.moneda),
  );
  protected readonly cobertura = computed(() =>
    importe(this.cuenta()?.cobertura, this.cuenta()?.moneda),
  );
  protected readonly paciente = computed(() =>
    importe(this.cuenta()?.paciente, this.cuenta()?.moneda),
  );
  protected readonly cero = computed(() => importe(0, this.cuenta()?.moneda));
  protected readonly conCobertura = computed(() => this.cuenta()?.cobertura !== undefined);
}
