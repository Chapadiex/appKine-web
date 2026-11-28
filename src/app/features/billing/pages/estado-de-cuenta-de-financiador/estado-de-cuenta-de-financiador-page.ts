import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { EstadoDeCuentaDeFinanciador } from '../../../../api/generated/model/estado-de-cuenta-de-financiador';
import { LiquidacionConSaldo } from '../../../../api/generated/model/liquidacion-con-saldo';
import { RegistrarIngresoDeFinanciadorMedioEnum } from '../../../../api/generated/model/registrar-ingreso-de-financiador';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { publicarMigas } from '../../../../core/services/migas.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { nuevaClaveDeIntento } from '../../../../shared/utils/clave-de-intento';
import { medioEnPalabras } from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import {
  MEDIOS_DE_PAGO_DE_FINANCIADOR,
  destinoDelPago,
  estadoDePresentacionEnPalabras,
  fechaIsoEnPalabras,
  tramoEnPalabras,
} from '../../models/etiquetas-de-presentacion';
import { errorSinContexto, traducirErrorPresentacion } from '../../models/presentacion-errors';
import { PresentacionesApi } from '../../services/presentaciones-api';

type Carga = { tipo: 'cargando' } | { tipo: 'listo' } | { tipo: 'error'; mensaje: string };

/** Centavos enteros: sumar importes con decimales en coma flotante da 0.30000000000000004. */
function enCentavos(valor: number): number {
  return Math.round(valor * 100);
}

/**
 * Cuanto debe una obra social y desde cuando, y el lugar donde se registra la plata que entra
 * (RQ-LIQ-01, 02 y 07).
 *
 * <h2>Un ingreso, varias liquidaciones</h2>
 *
 * <p>Una transferencia suele pagar mas de una liquidacion. Aca se marcan las que paga y cuanto a cada
 * una; el total del ingreso es la suma, asi que no puede quedar plata sin destino. El servidor lo
 * registra todo o nada. El pago va a la liquidacion, no al renglon: cada sesion queda paga al cerrarla.
 *
 * <p>El estado de cuenta es de toda la organizacion; el ingreso, de la sede en la que se esta. Por eso
 * una liquidacion de otra sede se ve y no se puede marcar.
 */
@Component({
  selector: 'app-estado-de-cuenta-de-financiador-page',
  imports: [CabeceraDePagina, Alerta, Ayuda, EstadoVacio, RouterLink],
  templateUrl: './estado-de-cuenta-de-financiador-page.html',
  styleUrls: [
    '../../billing.css',
    '../../economia.css',
    './estado-de-cuenta-de-financiador-page.css',
  ],
})
export class EstadoDeCuentaDeFinanciadorPage {
  private readonly migasDeLaBarra = publicarMigas(() => [
    { etiqueta: 'Presentaciones', ruta: '/presentaciones' },
  ]);

  private readonly api = inject(PresentacionesApi);
  private readonly tenant = inject(TenantContextStore);
  private readonly dia = inject(DiaDeLaSede);
  private readonly avisos = inject(AvisosStore);

  /** De la ruta. `withComponentInputBinding` lo liga solo. */
  readonly financiadorId = input.required<string>();

  protected readonly fecha = fechaIsoEnPalabras;
  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly estadoEnPalabras = estadoDePresentacionEnPalabras;
  protected readonly tramoEnPalabras = tramoEnPalabras;
  protected readonly destinoDelPago = destinoDelPago;
  protected readonly medios = MEDIOS_DE_PAGO_DE_FINANCIADOR;

  protected readonly carga = signal<Carga>({ tipo: 'cargando' });
  protected readonly cuenta = signal<EstadoDeCuentaDeFinanciador | null>(null);

  /** Lo que se le imputa a cada liquidacion marcada, por id. Sin entrada, no esta marcada. */
  protected readonly imputaciones = signal<ReadonlyMap<number, number>>(new Map());
  protected readonly medio = signal<string>(RegistrarIngresoDeFinanciadorMedioEnum.TRANSFERENCIA);
  protected readonly fechaPago = signal(this.dia.hoy());
  protected readonly comprobante = signal('');
  protected readonly registrando = signal(false);
  protected readonly errorDelIngreso = signal('');
  private claveDelIngreso = nuevaClaveDeIntento();

  protected readonly sedeId = computed(() => this.tenant.consultorioId());
  protected readonly liquidaciones = computed(() => this.cuenta()?.liquidaciones ?? []);
  protected readonly hayDeOtraSede = computed(() =>
    this.liquidaciones().some((l) => !this.esDeEstaSede(l)),
  );

  protected readonly totalDelIngreso = computed(() => {
    let centavos = 0;
    for (const importe of this.imputaciones().values()) {
      centavos += enCentavos(importe);
    }
    return centavos / 100;
  });

  /** Lo que impide registrar. El boton lo dice en vez de quedar mudo. */
  protected readonly faltante = computed(() => {
    const imputaciones = this.imputaciones();
    if (imputaciones.size === 0) {
      return 'Marcá a qué liquidaciones corresponde el ingreso.';
    }
    for (const liquidacion of this.liquidaciones()) {
      const importe = imputaciones.get(liquidacion.presentacionId ?? 0);
      if (importe === undefined) {
        continue;
      }
      if (!Number.isFinite(importe) || importe <= 0) {
        return `Falta el importe de la liquidación N.º ${liquidacion.numero}.`;
      }
      if (enCentavos(importe) > enCentavos(liquidacion.saldo ?? 0)) {
        return `A la liquidación N.º ${liquidacion.numero} no se le puede imputar más que su saldo.`;
      }
    }
    if (this.fechaPago() === '') {
      return 'Falta la fecha del pago.';
    }
    return '';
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
    const ids = this.ids();
    if (ids === null) {
      this.carga.set({ tipo: 'error', mensaje: errorSinContexto().mensaje });
      return;
    }
    this.carga.set({ tipo: 'cargando' });
    this.api.estadoDeCuenta(ids.consultorioId, ids.financiadorId).subscribe({
      next: (cuenta) => {
        this.cuenta.set(cuenta);
        this.imputaciones.set(new Map());
        this.carga.set({ tipo: 'listo' });
      },
      error: (error: unknown) => {
        this.cuenta.set(null);
        this.carga.set({ tipo: 'error', mensaje: traducirErrorPresentacion(error).mensaje });
      },
    });
  }

  protected esDeEstaSede(liquidacion: LiquidacionConSaldo): boolean {
    return liquidacion.consultorioId === this.sedeId();
  }

  protected marcada(liquidacion: LiquidacionConSaldo): boolean {
    return this.imputaciones().has(liquidacion.presentacionId ?? 0);
  }

  protected imputado(liquidacion: LiquidacionConSaldo): number | '' {
    const importe = this.imputaciones().get(liquidacion.presentacionId ?? 0);
    return importe === undefined || !Number.isFinite(importe) ? '' : importe;
  }

  /** Al marcarla se propone todo su saldo: es lo mas comun, y se corrige si el pago fue parcial. */
  protected alternar(liquidacion: LiquidacionConSaldo, marcar: boolean): void {
    const nuevas = new Map(this.imputaciones());
    const id = liquidacion.presentacionId ?? 0;
    if (marcar) {
      nuevas.set(id, liquidacion.saldo ?? 0);
    } else {
      nuevas.delete(id);
    }
    this.imputaciones.set(nuevas);
    this.errorDelIngreso.set('');
  }

  protected cambiarImputado(liquidacion: LiquidacionConSaldo, valor: string): void {
    const nuevas = new Map(this.imputaciones());
    nuevas.set(liquidacion.presentacionId ?? 0, valor.trim() === '' ? Number.NaN : Number(valor));
    this.imputaciones.set(nuevas);
    this.errorDelIngreso.set('');
  }

  protected registrarIngreso(evento: Event): void {
    evento.preventDefault();
    const ids = this.ids();
    if (ids === null || this.registrando() || this.faltante() !== '') {
      return;
    }
    const comprobante = this.comprobante().trim();
    const total = this.totalDelIngreso();
    this.registrando.set(true);
    this.errorDelIngreso.set('');
    this.api
      .registrarIngreso(ids.consultorioId, ids.financiadorId, {
        importe: total,
        medio: this.medio() as RegistrarIngresoDeFinanciadorMedioEnum,
        fechaPago: this.fechaPago(),
        referencia: comprobante === '' ? undefined : comprobante,
        idempotencyKey: this.claveDelIngreso,
        imputaciones: [...this.imputaciones()].map(([presentacionId, importe]) => ({
          presentacionId,
          importe,
        })),
      })
      .subscribe({
        next: (ingreso) => {
          this.registrando.set(false);
          this.claveDelIngreso = nuevaClaveDeIntento();
          this.comprobante.set('');
          const partes = ingreso.pagos?.length ?? 0;
          this.avisos.exito('Ingreso registrado', {
            descripcion:
              `${this.importe(total)} en ` +
              (partes === 1 ? '1 liquidación' : `${partes} liquidaciones`) +
              '. Cada sesión queda paga al cerrar su liquidación.',
          });
          this.cargar();
        },
        error: (error: unknown) => {
          this.registrando.set(false);
          this.errorDelIngreso.set(traducirErrorPresentacion(error).mensaje);
        },
      });
  }

  protected importe(valor: number | undefined): string {
    return importeEnPalabras(valor, 'ARS');
  }

  protected antiguedad(dias: number | undefined): string {
    const n = dias ?? 0;
    return n === 0 ? 'hoy' : n === 1 ? 'hace 1 día' : `hace ${n} días`;
  }

  private ids(): { consultorioId: number; financiadorId: number } | null {
    const consultorioId = this.sedeId();
    const financiadorId = Number(this.financiadorId());
    if (consultorioId === null || !Number.isFinite(financiadorId) || financiadorId <= 0) {
      return null;
    }
    return { consultorioId, financiadorId };
  }
}
