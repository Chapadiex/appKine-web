import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { forkJoin } from 'rxjs';

import { ContratacionService } from '../../../../api/generated/api/contratacion.service';
import { PlanesService } from '../../../../api/generated/api/planes.service';
import { CargarPreciosRequest } from '../../../../api/generated/model/cargar-precios-request';
import { PrecioACargarConceptoEnum } from '../../../../api/generated/model/precio-a-cargar';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Icono } from '../../../../shared/components/icono/icono';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  formatearImporte,
  leerImporte,
  reformatearImporte,
} from '../../../../shared/utils/importe-en-texto';
import { aInstanteUtc, formatearInstante } from '../../../../shared/utils/instantes';
import { planesOfrecidos } from '../../models/contratacion';
import { ErrorContratacion, traducirErrorContratacion } from '../../models/contratacion-errors';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_CATALOGO_DE_PLATAFORMA,
} from '../../models/pestanas-de-plataforma';

type Concepto = `${PrecioACargarConceptoEnum}`;

/** Una fila del formulario de precios: el monto se tipea como texto con formato argentino. */
interface FilaDePrecio {
  readonly concepto: Concepto;
  readonly codigo: string | undefined;
  readonly rotulo: string;
  readonly monto: string;
}

interface FilaDeEscalon {
  readonly mesesDesde: string;
  readonly porcentaje: string;
}

type Estado =
  | { readonly tipo: 'cargando' }
  | {
      readonly tipo: 'listo';
      readonly vigentes: PreciosVigentesResponse;
      readonly historial: readonly PreciosVigentesResponse[];
      readonly planes: readonly { readonly code: string; readonly name: string }[];
    }
  | { readonly tipo: 'error'; readonly error: ErrorContratacion };

const ROTULO_SEGUNDO_SERVICIO = 'Segundo servicio';
const ROTULO_IA = 'Inteligencia artificial';

const ARS = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });

/**
 * Precios de la suscripcion (27/11/2026, contrato 0.200.0): lo vigente, el formulario de una tanda
 * nueva y el historial.
 *
 * <p>El backend exige la tanda COMPLETA —un precio por plan ofrecido, segundo servicio e IA, mas
 * todos los escalones— y devuelve 400 con el campo que falla. Los montos son finales, IVA incluido.
 */
@Component({
  selector: 'app-precios-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Ayuda, CabeceraDePagina, EstadoVacio, Icono, Pestanas],
  templateUrl: './precios-page.html',
  styleUrl: './precios-page.css',
})
export class PreciosPage {
  private readonly api = inject(ContratacionService);
  private readonly catalogoDePlanes = inject(PlanesService);
  private readonly avisos = inject(AvisosStore);

  protected readonly pestanas = PESTANAS_DE_CATALOGO_DE_PLATAFORMA;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  protected readonly editando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly errorDeEnvio = signal<ErrorContratacion | null>(null);

  protected readonly filasDePrecio = signal<readonly FilaDePrecio[]>([]);
  protected readonly filasDeEscalon = signal<readonly FilaDeEscalon[]>([]);
  protected readonly vigenteDesde = signal('');

  protected readonly listo = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado : null;
  });
  protected readonly errorDeLectura = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.error : null;
  });

  constructor() {
    this.cargar();
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });
    forkJoin({
      vigentes: this.api.getPreciosDePlataforma(),
      historial: this.api.getHistorialDePrecios(),
      planes: this.catalogoDePlanes.listPlans(),
    }).subscribe({
      next: ({ vigentes, historial, planes }) =>
        this.estado.set({
          tipo: 'listo',
          vigentes,
          historial,
          planes: planesOfrecidos(planes).map((p) => ({
            code: p.code ?? '',
            name: p.name ?? p.code ?? '',
          })),
        }),
      error: (error: unknown) =>
        this.estado.set({ tipo: 'error', error: traducirErrorContratacion(error, 'lectura') }),
    });
  }

  protected abrirFormulario(): void {
    const listo = this.listo();
    if (!listo) return;
    const montoDe = (concepto: Concepto, codigo?: string): string =>
      formatearImporte(
        listo.vigentes.precios?.find(
          (p) => p.concepto === concepto && (codigo === undefined || p.codigo === codigo),
        )?.montoMensual,
      );
    this.filasDePrecio.set([
      ...listo.planes.map((p): FilaDePrecio => ({
        concepto: 'PLAN',
        codigo: p.code,
        rotulo: p.name,
        monto: montoDe('PLAN', p.code),
      })),
      {
        concepto: 'SEGUNDO_SERVICIO',
        codigo: undefined,
        rotulo: ROTULO_SEGUNDO_SERVICIO,
        monto: montoDe('SEGUNDO_SERVICIO'),
      },
      {
        concepto: 'ADICIONAL',
        codigo: 'IA',
        rotulo: ROTULO_IA,
        monto: montoDe('ADICIONAL', 'IA'),
      },
    ]);
    this.filasDeEscalon.set(
      (listo.vigentes.escalones ?? []).map((e) => ({
        mesesDesde: String(e.mesesDesde ?? ''),
        porcentaje: String(e.porcentaje ?? ''),
      })),
    );
    this.vigenteDesde.set('');
    this.errorDeEnvio.set(null);
    this.editando.set(true);
  }

  protected cancelar(): void {
    this.editando.set(false);
    this.errorDeEnvio.set(null);
  }

  protected cambiarMonto(indice: number, valor: string): void {
    this.filasDePrecio.update((filas) =>
      filas.map((f, i) => (i === indice ? { ...f, monto: valor } : f)),
    );
  }

  protected formatearMonto(indice: number): void {
    this.filasDePrecio.update((filas) =>
      filas.map((f, i) => (i === indice ? { ...f, monto: reformatearImporte(f.monto) } : f)),
    );
  }

  protected cambiarEscalon(indice: number, campo: keyof FilaDeEscalon, valor: string): void {
    this.filasDeEscalon.update((filas) =>
      filas.map((f, i) => (i === indice ? { ...f, [campo]: valor } : f)),
    );
  }

  protected agregarEscalon(): void {
    this.filasDeEscalon.update((filas) => [...filas, { mesesDesde: '', porcentaje: '' }]);
  }

  protected quitarEscalon(indice: number): void {
    this.filasDeEscalon.update((filas) => filas.filter((_, i) => i !== indice));
  }

  protected guardar(): void {
    if (this.enviando()) return;
    const precios = this.filasDePrecio().map((f) => ({
      concepto: f.concepto as PrecioACargarConceptoEnum,
      ...(f.codigo === undefined ? {} : { codigo: f.codigo }),
      montoMensual: leerImporte(f.monto) ?? Number.NaN,
    }));
    if (precios.some((p) => !Number.isFinite(p.montoMensual) || p.montoMensual <= 0)) {
      this.errorDeEnvio.set({
        causa: 'validacion',
        mensaje: 'Cargá un monto mayor a cero en cada precio.',
        campos: {},
      });
      return;
    }
    const escalones = this.filasDeEscalon().map((e) => ({
      mesesDesde: Number(e.mesesDesde),
      porcentaje: Number(e.porcentaje.replace(',', '.')),
    }));
    if (
      escalones.some(
        (e, i) =>
          this.filasDeEscalon()[i].mesesDesde.trim() === '' ||
          this.filasDeEscalon()[i].porcentaje.trim() === '' ||
          !Number.isFinite(e.mesesDesde) ||
          !Number.isFinite(e.porcentaje),
      )
    ) {
      this.errorDeEnvio.set({
        causa: 'validacion',
        mensaje: 'Completá los meses y el porcentaje de cada escalón, o quitá el escalón.',
        campos: {},
      });
      return;
    }
    const desde = aInstanteUtc(this.vigenteDesde());
    const cuerpo: CargarPreciosRequest = {
      precios,
      escalones,
      ...(desde === null ? {} : { vigenteDesde: desde }),
    };
    this.enviando.set(true);
    this.errorDeEnvio.set(null);
    this.api.cargarPrecios({ cargarPreciosRequest: cuerpo }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.editando.set(false);
        this.avisos.exito('Precios cargados', {
          descripcion: 'La tanda nueva rige desde la fecha indicada.',
        });
        this.cargar();
      },
      error: (error: unknown) => {
        this.enviando.set(false);
        this.errorDeEnvio.set(traducirErrorContratacion(error, 'precios'));
      },
    });
  }

  protected pesos(valor: number | undefined): string {
    return valor === undefined ? 'Sin dato' : ARS.format(valor);
  }

  protected rotuloDe(concepto: string | undefined, codigo: string | undefined): string {
    if (concepto === 'PLAN') {
      return this.listo()?.planes.find((p) => p.code === codigo)?.name ?? `Plan ${codigo ?? ''}`;
    }
    if (concepto === 'SEGUNDO_SERVICIO') return ROTULO_SEGUNDO_SERVICIO;
    if (concepto === 'ADICIONAL') return ROTULO_IA;
    return 'Sin dato';
  }

  protected fecha(instante: string | undefined): string {
    return formatearInstante(instante) ?? 'Sin fecha';
  }

  protected desdeDeLaTanda(tanda: PreciosVigentesResponse): string | undefined {
    return tanda.precios?.[0]?.vigenteDesde ?? tanda.escalones?.[0]?.vigenteDesde;
  }
}
