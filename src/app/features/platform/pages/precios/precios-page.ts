import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { forkJoin } from 'rxjs';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { PlanesService } from '../../../../api/generated/api/planes.service';
import { CargarPreciosRequest } from '../../../../api/generated/model/cargar-precios-request';
import { PlanResponse } from '../../../../api/generated/model/plan-response';
import {
  PrecioACargar,
  PrecioACargarConceptoEnum,
  PrecioACargarServiciosEnum,
} from '../../../../api/generated/model/precio-a-cargar';
import { PreciosVigentesResponse } from '../../../../api/generated/model/precios-vigentes-response';
import { TipoDeCambioResponse } from '../../../../api/generated/model/tipo-de-cambio-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { Icono } from '../../../../shared/components/icono/icono';
import { Paginacion } from '../../../../shared/components/paginacion/paginacion';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { leerImporte } from '../../../../shared/utils/importe-en-texto';
import { aInstanteUtc, formatearInstante } from '../../../../shared/utils/instantes';
import { planesOfrecidos, topesDelPlan } from '../../models/contratacion';
import { ErrorContratacion, traducirErrorContratacion } from '../../models/contratacion-errors';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_COBROS,
} from '../../models/pestanas-de-plataforma';

/** Combinación de servicios de un precio de plan (§16.1 del diseño). */
type Servicios = `${PrecioACargarServiciosEnum}`;

interface FilaDeServicios {
  readonly servicios: Servicios;
  readonly rotulo: string;
}

/** Filas de la matriz, en el orden en que se leen en la landing. */
export const FILAS_DE_SERVICIOS: readonly FilaDeServicios[] = [
  { servicios: 'ACTIVIDADES', rotulo: 'Actividades y clases' },
  { servicios: 'KINESIOLOGIA', rotulo: 'Kinesiología y rehabilitación' },
  { servicios: 'AMBOS', rotulo: 'Ambos servicios' },
];

const ROTULO_IA = 'IA integrada';
const CODIGO_IA = 'IA';
/** IA con la key del centro (06/12/2026): el centro paga su proveedor; AKINE cobra menos. */
const ROTULO_IA_PROPIA = 'IA con su key';
const CODIGO_IA_PROPIA = 'IA_PROPIA';

/** Una columna de la matriz: un plan ofrecido con sus topes para el rótulo chico. */
interface Columna {
  readonly code: string;
  readonly name: string;
  readonly topes: string;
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
      readonly columnas: readonly Columna[];
    }
  | { readonly tipo: 'error'; readonly error: ErrorContratacion };

type EstadoDelCambio =
  | { readonly tipo: 'cargando' }
  | {
      readonly tipo: 'listo';
      readonly vigente: TipoDeCambioResponse | null;
      readonly historial: readonly TipoDeCambioResponse[];
    }
  | { readonly tipo: 'error'; readonly error: ErrorContratacion };

/** Topes de carga del backend (§16.4): precio hasta US$ 4.000 y cambio hasta 100.000 pesos. */
const MAXIMO_PRECIO = 4000;
const MAXIMO_CAMBIO = 100000;
const TANDAS_POR_PAGINA = 3;
const CAMBIOS_EN_HISTORIAL = 3;

const DOLARES = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const PESOS = new Intl.NumberFormat('es-AR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** Clave de una celda de plan en el formulario. */
const clave = (plan: string, servicios: Servicios): string => `${plan}|${servicios}`;

/** Si el número tiene dos decimales como máximo. */
const conDosDecimales = (numero: number): boolean =>
  Math.abs(Math.round(numero * 100) - numero * 100) < 1e-6;

/** Un número positivo, hasta el tope y con dos decimales como máximo; `null` si no lo es. */
function montoValido(texto: string, maximo: number): number | null {
  const numero = leerImporte(texto);
  if (numero === null || numero <= 0 || numero > maximo) return null;
  return conDosDecimales(numero) ? numero : null;
}

/** Porcentaje de descuento de 0 a 50 con dos decimales como máximo; `null` si no lo es. */
function porcentajeValido(texto: string): number | null {
  const pct = leerImporte(texto.replace('%', ''));
  return pct === null || pct < 0 || pct > 50 || !conDosDecimales(pct) ? null : pct;
}

/**
 * Plataforma → Precios (28/11/2026, diseño §16): la matriz de precios en dólares por plan y
 * combinación de servicios, el adicional de IA, los descuentos por meses, el tipo de cambio y el
 * historial de tandas.
 *
 * <p>La tabla es una sola: en lectura muestra lo vigente y «Editar precios» la convierte en campos
 * precargados. El backend exige la tanda COMPLETA (los nueve precios de plan, la IA y todos los
 * escalones) y responde 400 con el detalle. El tipo de cambio se carga aparte porque cambia más
 * seguido.
 */
@Component({
  selector: 'app-precios-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Alerta, Ayuda, CabeceraDePagina, Icono, Paginacion, Pestanas],
  templateUrl: './precios-page.html',
  styleUrl: './precios-page.css',
})
export class PreciosPage {
  private readonly api = inject(PagosService);
  private readonly catalogoDePlanes = inject(PlanesService);
  private readonly avisos = inject(AvisosStore);

  protected readonly pestanas = PESTANAS_DE_COBROS;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;
  protected readonly filasDeServicios = FILAS_DE_SERVICIOS;
  protected readonly rotuloIa = ROTULO_IA;
  protected readonly rotuloIaPropia = ROTULO_IA_PROPIA;

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  protected readonly editando = signal(false);
  protected readonly enviando = signal(false);
  protected readonly intentoDeGuardar = signal(false);
  protected readonly errorDeEnvio = signal<ErrorContratacion | null>(null);

  /** Montos tipeados por celda (`plan|servicios`) y el de la IA. */
  protected readonly celdas = signal<Readonly<Record<string, string>>>({});
  protected readonly montoIa = signal('');
  protected readonly montoIaPropia = signal('');
  protected readonly filasDeEscalon = signal<readonly FilaDeEscalon[]>([]);
  protected readonly vigenteDesde = signal('');

  protected readonly paginaDeTandas = signal(0);
  protected readonly tandaAbierta = signal<number | null>(null);

  protected readonly cambio = signal<EstadoDelCambio>({ tipo: 'cargando' });
  protected readonly cargandoCambio = signal(false);
  protected readonly enviandoCambio = signal(false);
  protected readonly trayendoCambio = signal(false);
  protected readonly arsPorUsd = signal('');
  protected readonly cambioDesde = signal('');
  protected readonly errorDelCambio = signal<string | null>(null);

  protected readonly listo = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'listo' ? estado : null;
  });
  protected readonly errorDeLectura = computed(() => {
    const estado = this.estado();
    return estado.tipo === 'error' ? estado.error : null;
  });
  /** Sin ningún precio cargado la tabla arranca en edición (primera tanda). */
  protected readonly sinPrecios = computed(
    () => (this.listo()?.vigentes.precios ?? []).length === 0,
  );
  protected readonly enEdicion = computed(() => this.editando() || this.sinPrecios());

  protected readonly cambioListo = computed(() => {
    const cambio = this.cambio();
    return cambio.tipo === 'listo' ? cambio : null;
  });
  protected readonly errorDeLecturaDelCambio = computed(() => {
    const cambio = this.cambio();
    return cambio.tipo === 'error' ? cambio.error : null;
  });

  protected readonly totalPaginasDeTandas = computed(() =>
    Math.max(1, Math.ceil((this.listo()?.historial.length ?? 0) / TANDAS_POR_PAGINA)),
  );
  protected readonly tandasDeLaPagina = computed(() => {
    const desde = this.paginaDeTandas() * TANDAS_POR_PAGINA;
    return (this.listo()?.historial ?? [])
      .slice(desde, desde + TANDAS_POR_PAGINA)
      .map((tanda, i) => ({ tanda, indice: desde + i }));
  });

  constructor() {
    this.cargar();
    this.cargarCambio();
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });
    forkJoin({
      vigentes: this.api.getPreciosDePlataforma(),
      historial: this.api.getHistorialDePrecios(),
      planes: this.catalogoDePlanes.listPlans(),
    }).subscribe({
      next: ({ vigentes, historial, planes }) => {
        const columnas = planesOfrecidos(planes).map((p: PlanResponse) => ({
          code: p.code ?? '',
          name: p.name ?? p.code ?? '',
          topes: topesDelPlan(p),
        }));
        this.estado.set({ tipo: 'listo', vigentes, historial, columnas });
        this.paginaDeTandas.set(0);
        this.tandaAbierta.set(null);
        if ((vigentes.precios ?? []).length === 0) this.precargar();
      },
      error: (error: unknown) =>
        this.estado.set({ tipo: 'error', error: traducirErrorContratacion(error, 'lectura') }),
    });
  }

  protected cargarCambio(): void {
    this.cambio.set({ tipo: 'cargando' });
    forkJoin({
      vigente: this.api.getTipoDeCambioDePlataforma(),
      historial: this.api.getHistorialDeTipoDeCambio(),
    }).subscribe({
      next: ({ vigente, historial }) =>
        this.cambio.set({
          tipo: 'listo',
          vigente: vigente.vigente ?? null,
          historial: historial.slice(0, CAMBIOS_EN_HISTORIAL),
        }),
      error: (error: unknown) =>
        this.cambio.set({ tipo: 'error', error: traducirErrorContratacion(error, 'lectura') }),
    });
  }

  // ---- Matriz -----------------------------------------------------------------------------

  /** El monto de un plan y combinación en una tanda (vigente o del historial). */
  protected montoDe(
    tanda: PreciosVigentesResponse,
    plan: string,
    servicios: Servicios,
  ): number | undefined {
    return tanda.precios?.find(
      (p) => p.concepto === 'PLAN' && p.codigo === plan && p.servicios === servicios,
    )?.montoMensual;
  }

  protected montoIaDe(tanda: PreciosVigentesResponse, codigo = CODIGO_IA): number | undefined {
    return tanda.precios?.find((p) => p.concepto === 'ADICIONAL' && p.codigo === codigo)
      ?.montoMensual;
  }

  /** "US$ 30" o "US$ 12,50"; sin dato, una raya. */
  protected dolares(valor: number | undefined): string {
    if (valor === undefined || valor === null) return '—';
    const texto = Number.isInteger(valor) ? DOLARES.format(valor) : PESOS.format(valor);
    return `US$ ${texto}`;
  }

  protected abrirEdicion(): void {
    this.precargar();
    this.editando.set(true);
  }

  private precargar(): void {
    const listo = this.listo();
    if (!listo) return;
    const celdas: Record<string, string> = {};
    for (const columna of listo.columnas) {
      for (const fila of FILAS_DE_SERVICIOS) {
        celdas[clave(columna.code, fila.servicios)] = this.aCampo(
          this.montoDe(listo.vigentes, columna.code, fila.servicios),
        );
      }
    }
    this.celdas.set(celdas);
    this.montoIa.set(this.aCampo(this.montoIaDe(listo.vigentes)));
    this.montoIaPropia.set(this.aCampo(this.montoIaDe(listo.vigentes, CODIGO_IA_PROPIA)));
    this.filasDeEscalon.set(
      (listo.vigentes.escalones ?? []).map((e) => ({
        mesesDesde: String(e.mesesDesde ?? ''),
        porcentaje: e.porcentaje === undefined ? '' : DOLARES.format(e.porcentaje),
      })),
    );
    this.vigenteDesde.set('');
    this.errorDeEnvio.set(null);
    this.intentoDeGuardar.set(false);
  }

  private aCampo(valor: number | undefined): string {
    return valor === undefined || valor === null ? '' : DOLARES.format(valor);
  }

  protected cancelar(): void {
    this.editando.set(false);
    this.errorDeEnvio.set(null);
    this.intentoDeGuardar.set(false);
  }

  protected celda(plan: string, servicios: Servicios): string {
    return this.celdas()[clave(plan, servicios)] ?? '';
  }

  protected cambiarCelda(plan: string, servicios: Servicios, valor: string): void {
    this.celdas.update((c) => ({ ...c, [clave(plan, servicios)]: valor }));
  }

  /** Al salir del campo, lo tipeado que se entiende se reescribe con formato argentino. */
  protected formatearCelda(plan: string, servicios: Servicios): void {
    const numero = leerImporte(this.celda(plan, servicios));
    if (numero !== null) this.cambiarCelda(plan, servicios, DOLARES.format(numero));
  }

  protected formatearIa(propia = false): void {
    const campo = propia ? this.montoIaPropia : this.montoIa;
    const numero = leerImporte(campo());
    if (numero !== null) campo.set(DOLARES.format(numero));
  }

  /** El código del adicional de IA con key propia, para la plantilla. */
  protected readonly codigoIaPropia = CODIGO_IA_PROPIA;

  /** Marca la celda inválida sólo después del primer intento de guardar. */
  protected celdaInvalida(plan: string, servicios: Servicios): boolean {
    return (
      this.intentoDeGuardar() && montoValido(this.celda(plan, servicios), MAXIMO_PRECIO) === null
    );
  }

  protected iaInvalida(propia = false): boolean {
    const campo = propia ? this.montoIaPropia : this.montoIa;
    return this.intentoDeGuardar() && montoValido(campo(), MAXIMO_PRECIO) === null;
  }

  // ---- Escalones --------------------------------------------------------------------------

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

  private escalonesValidos(): { mesesDesde: number; porcentaje: number }[] | null {
    const escalones = this.filasDeEscalon().map((e) => ({
      mesesDesde: Number(e.mesesDesde),
      porcentaje: porcentajeValido(e.porcentaje) ?? Number.NaN,
    }));
    const meses = new Set(escalones.map((e) => e.mesesDesde));
    const validos = escalones.every(
      (e) =>
        Number.isInteger(e.mesesDesde) &&
        e.mesesDesde >= 2 &&
        e.mesesDesde <= 12 &&
        Number.isFinite(e.porcentaje),
    );
    return validos && meses.size === escalones.length ? escalones : null;
  }

  protected escalonInvalido(indice: number, campo: keyof FilaDeEscalon): boolean {
    if (!this.intentoDeGuardar()) return false;
    const fila = this.filasDeEscalon()[indice];
    if (campo === 'mesesDesde') {
      const meses = Number(fila.mesesDesde);
      const repetido =
        this.filasDeEscalon().filter((f) => f.mesesDesde.trim() === fila.mesesDesde.trim()).length >
        1;
      return (
        fila.mesesDesde.trim() === '' ||
        !Number.isInteger(meses) ||
        meses < 2 ||
        meses > 12 ||
        repetido
      );
    }
    return porcentajeValido(fila.porcentaje) === null;
  }

  // ---- Guardar la tanda -------------------------------------------------------------------

  protected guardar(): void {
    if (this.enviando()) return;
    const listo = this.listo();
    if (!listo) return;
    this.intentoDeGuardar.set(true);

    const precios: PrecioACargar[] = [];
    let incompletos = false;
    for (const columna of listo.columnas) {
      for (const fila of FILAS_DE_SERVICIOS) {
        const monto = montoValido(this.celda(columna.code, fila.servicios), MAXIMO_PRECIO);
        if (monto === null) incompletos = true;
        precios.push({
          concepto: PrecioACargarConceptoEnum.PLAN,
          codigo: columna.code,
          servicios: fila.servicios as PrecioACargarServiciosEnum,
          montoMensual: monto ?? 0,
        });
      }
    }
    const ia = montoValido(this.montoIa(), MAXIMO_PRECIO);
    if (ia === null) incompletos = true;
    precios.push({
      concepto: PrecioACargarConceptoEnum.ADICIONAL,
      codigo: CODIGO_IA,
      montoMensual: ia ?? 0,
    });
    const iaPropia = montoValido(this.montoIaPropia(), MAXIMO_PRECIO);
    if (iaPropia === null) incompletos = true;
    precios.push({
      concepto: PrecioACargarConceptoEnum.ADICIONAL,
      codigo: CODIGO_IA_PROPIA,
      montoMensual: iaPropia ?? 0,
    });

    if (incompletos) {
      this.errorDeEnvio.set({
        causa: 'validacion',
        mensaje:
          'Cargá en cada celda un precio mayor a cero, de hasta US$ 4.000 y con dos decimales como máximo.',
        campos: {},
      });
      return;
    }
    const escalones = this.escalonesValidos();
    if (escalones === null) {
      this.errorDeEnvio.set({
        causa: 'validacion',
        mensaje:
          'Revisá los descuentos: meses de 2 a 12 sin repetir y un porcentaje de 0 a 50 con dos decimales como máximo, o quitá la fila.',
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
        this.intentoDeGuardar.set(false);
        this.avisos.exito('Precios cargados', {
          descripcion:
            desde === null
              ? 'La tanda nueva ya rige.'
              : 'La tanda nueva rige desde la fecha indicada.',
        });
        this.cargar();
      },
      error: (error: unknown) => {
        this.enviando.set(false);
        this.errorDeEnvio.set(traducirErrorContratacion(error, 'precios'));
      },
    });
  }

  // ---- Tipo de cambio ---------------------------------------------------------------------

  protected pesos(valor: number | undefined): string {
    return valor === undefined || valor === null ? '—' : `$ ${PESOS.format(valor)}`;
  }

  protected origen(origen: TipoDeCambioResponse['origen'] | undefined): string {
    return origen === 'AUTOMATICO' ? 'Dólar oficial BNA' : 'Cargado a mano';
  }

  /** Trae el dólar oficial del Banco Nación (venta); si es igual al vigente no carga nada. */
  protected traerCambioDeInternet(): void {
    if (this.trayendoCambio()) return;
    this.trayendoCambio.set(true);
    this.api.traerTipoDeCambioDeInternet().subscribe({
      next: (r) => {
        this.trayendoCambio.set(false);
        const valor = `1 US$ = $ ${PESOS.format(r.publicado ?? 0)}`;
        if (r.actualizado) {
          this.avisos.exito('Tipo de cambio actualizado', { descripcion: valor });
        } else {
          this.avisos.info('El tipo de cambio ya estaba al día', { descripcion: valor });
        }
        this.cargarCambio();
      },
      error: (error: unknown) => {
        this.trayendoCambio.set(false);
        const noDisponible =
          error instanceof AkineHttpError && error.problemType === 'tipo-de-cambio-no-disponible';
        this.avisos.error('No pudimos traer el dólar oficial', {
          descripcion: noDisponible
            ? 'La consulta no respondió. Sigue rigiendo el último tipo de cambio; podés cargarlo a mano.'
            : traducirErrorContratacion(error, 'precios').mensaje,
        });
      },
    });
  }

  protected abrirCambio(): void {
    this.arsPorUsd.set('');
    this.cambioDesde.set('');
    this.errorDelCambio.set(null);
    this.cargandoCambio.set(true);
  }

  protected cancelarCambio(): void {
    this.cargandoCambio.set(false);
    this.errorDelCambio.set(null);
  }

  protected formatearCambio(): void {
    const numero = leerImporte(this.arsPorUsd());
    if (numero !== null) this.arsPorUsd.set(PESOS.format(numero));
  }

  protected guardarCambio(): void {
    if (this.enviandoCambio()) return;
    const ars = montoValido(this.arsPorUsd(), MAXIMO_CAMBIO);
    if (ars === null) {
      this.errorDelCambio.set(
        'Cargá cuántos pesos vale un dólar: mayor a cero, hasta 100.000 y con dos decimales como máximo.',
      );
      return;
    }
    const desde = aInstanteUtc(this.cambioDesde());
    this.enviandoCambio.set(true);
    this.errorDelCambio.set(null);
    this.api
      .cargarTipoDeCambio({
        cargarTipoDeCambioRequest: {
          arsPorUsd: ars,
          ...(desde === null ? {} : { vigenteDesde: desde }),
        },
      })
      .subscribe({
        next: () => {
          this.enviandoCambio.set(false);
          this.cargandoCambio.set(false);
          this.avisos.exito('Tipo de cambio cargado', {
            descripcion: `1 US$ = $ ${PESOS.format(ars)}`,
          });
          this.cargarCambio();
        },
        error: (error: unknown) => {
          this.enviandoCambio.set(false);
          this.errorDelCambio.set(traducirErrorContratacion(error, 'precios').mensaje);
        },
      });
  }

  // ---- Historial de tandas ----------------------------------------------------------------

  protected fecha(instante: string | undefined): string {
    return formatearInstante(instante) ?? 'Sin fecha';
  }

  protected desdeDeLaTanda(tanda: PreciosVigentesResponse): string | undefined {
    return tanda.precios?.[0]?.vigenteDesde ?? tanda.escalones?.[0]?.vigenteDesde;
  }

  /** "Desde US$ 10 hasta US$ 120 · IA +US$ 15 · 3 descuentos". */
  protected resumenDe(tanda: PreciosVigentesResponse): string {
    const planes = (tanda.precios ?? [])
      .filter((p) => p.concepto === 'PLAN' && p.montoMensual !== undefined)
      .map((p) => p.montoMensual as number);
    const partes: string[] = [];
    if (planes.length > 0) {
      partes.push(
        `Planes de ${this.dolares(Math.min(...planes))} a ${this.dolares(Math.max(...planes))}`,
      );
    }
    const ia = this.montoIaDe(tanda);
    if (ia !== undefined) partes.push(`IA +${this.dolares(ia)}`);
    const iaPropia = this.montoIaDe(tanda, CODIGO_IA_PROPIA);
    if (iaPropia !== undefined) partes.push(`IA con su key +${this.dolares(iaPropia)}`);
    const escalones = (tanda.escalones ?? []).filter((e) => (e.porcentaje ?? 0) > 0).length;
    partes.push(
      escalones === 0
        ? 'sin descuentos'
        : `${escalones} ${escalones === 1 ? 'descuento' : 'descuentos'}`,
    );
    return partes.join(' · ');
  }

  protected alternarTanda(indice: number): void {
    this.tandaAbierta.update((abierta) => (abierta === indice ? null : indice));
  }

  protected irAPaginaDeTandas(pagina: number): void {
    this.paginaDeTandas.set(pagina);
    this.tandaAbierta.set(null);
  }

  protected porcentaje(valor: number | undefined): string {
    return valor === undefined || valor === null ? '—' : `${DOLARES.format(valor)} %`;
  }
}
