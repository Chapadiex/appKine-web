import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { EstadoDeCuentaDeFinanciador } from '../../../../api/generated/model/estado-de-cuenta-de-financiador';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { RepartoDeIngreso } from '../../components/reparto-de-ingreso/reparto-de-ingreso';
import { medioEnPalabras } from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import {
  destinoDelPago,
  fechaIsoEnPalabras,
  tramoEnPalabras,
} from '../../models/etiquetas-de-presentacion';
import { errorSinContexto, traducirErrorPresentacion } from '../../models/presentacion-errors';
import { PresentacionesApi } from '../../services/presentaciones-api';

type Carga = { tipo: 'cargando' } | { tipo: 'listo' } | { tipo: 'error'; mensaje: string };

/**
 * Cuanto debe una obra social y desde cuando, y el lugar donde se registra la plata que entra
 * (RQ-LIQ-01, 02 y 07).
 *
 * <p>El reparto del ingreso entre liquidaciones vive en `app-reparto-de-ingreso`, que también usa la
 * pantalla de Movimientos. El estado de cuenta es de toda la organizacion; el ingreso, de la sede en
 * la que se esta. Por eso una liquidacion de otra sede se ve y no se puede marcar.
 */
@Component({
  selector: 'app-estado-de-cuenta-de-financiador-page',
  imports: [CabeceraDePagina, Alerta, Ayuda, EstadoVacio, RouterLink, RepartoDeIngreso],
  templateUrl: './estado-de-cuenta-de-financiador-page.html',
  styleUrls: ['../../billing.css', '../../economia.css'],
})
export class EstadoDeCuentaDeFinanciadorPage {
  private readonly migasDeLaBarra = publicarMigas(() => [
    { etiqueta: 'Presentaciones', ruta: '/presentaciones' },
  ]);

  private readonly api = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);

  /** De la ruta. `withComponentInputBinding` lo liga solo. */
  readonly financiadorId = input.required<string>();

  protected readonly fecha = fechaIsoEnPalabras;
  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly tramoEnPalabras = tramoEnPalabras;
  protected readonly destinoDelPago = destinoDelPago;

  protected readonly carga = signal<Carga>({ tipo: 'cargando' });
  protected readonly cuenta = signal<EstadoDeCuentaDeFinanciador | null>(null);

  protected readonly sedeId = computed(() => this.tenant.consultorioId());
  protected readonly liquidaciones = computed(() => this.cuenta()?.liquidaciones ?? []);
  protected readonly financiadorNumerico = computed(() => {
    const id = Number(this.financiadorId());
    return Number.isFinite(id) && id > 0 ? id : null;
  });

  constructor() {
    effect(() => {
      // Depende de la ruta y de la sede: al cambiar cualquiera de las dos se vuelve a leer.
      this.financiadorId();
      this.sedeId();
      untracked(() => this.cargar());
    });
  }

  protected cargar(): void {
    const consultorioId = this.sedeId();
    const financiadorId = this.financiadorNumerico();
    if (consultorioId === null || financiadorId === null) {
      this.carga.set({ tipo: 'error', mensaje: errorSinContexto().mensaje });
      return;
    }
    this.carga.set({ tipo: 'cargando' });
    this.api.estadoDeCuenta(consultorioId, financiadorId).subscribe({
      next: (cuenta) => {
        this.cuenta.set(cuenta);
        this.carga.set({ tipo: 'listo' });
      },
      error: (error: unknown) => {
        this.cuenta.set(null);
        this.carga.set({ tipo: 'error', mensaje: traducirErrorPresentacion(error).mensaje });
      },
    });
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }
}
