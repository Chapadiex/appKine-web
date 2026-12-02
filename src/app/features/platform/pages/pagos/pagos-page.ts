import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';

import { PagosService } from '../../../../api/generated/api/pagos.service';
import { ListarPagosDePlataformaRequestParams } from '../../../../api/generated/api/pagos.serviceInterface';
import {
  IntentoDePagoDePlataformaResponse,
  IntentoDePagoDePlataformaResponseCausaRevisionEnum,
  IntentoDePagoDePlataformaResponseOrigenEnum,
} from '../../../../api/generated/model/intento-de-pago-de-plataforma-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { ContadoresDePlataformaStore } from '../../../../core/services/contadores-de-plataforma.store';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono, type NombreDeIcono } from '../../../../shared/components/icono/icono';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { formatearInstante } from '../../../../shared/utils/instantes';
import { marcaDePlan } from '../../models/contratacion';
import { ErrorContratacion, traducirErrorContratacion } from '../../models/contratacion-errors';
import {
  ETIQUETA_PESTANAS_DE_PLATAFORMA,
  PESTANAS_DE_CENTROS,
} from '../../models/pestanas-de-plataforma';
import { RegistroDePagos } from './registro-de-pagos';

type EstadoDelPago = NonNullable<ListarPagosDePlataformaRequestParams['estado']>;

const MAX_NOTA = 200;

export const MENSAJE_CENTRO_SUSPENDIDO = 'Reactivá el centro antes de registrar el cobro.';
/** Titulo del 409 del backend (`PagoDevueltoEnMercadoPagoException`, OrganizationProblemHandler). */
const TITULO_PAGO_DEVUELTO = 'Pago devuelto en Mercado Pago';
interface CausaDeRevision {
  readonly texto: string;
  readonly icono: NombreDeIcono;
}

/** Por qué una compra directa quedó a revisar o se cerró sola, en palabras de la persona. */
const CAUSAS: Readonly<Record<string, CausaDeRevision>> = {
  [IntentoDePagoDePlataformaResponseCausaRevisionEnum.MONTO_DISTINTO]: {
    texto: 'Mercado Pago informó otro monto',
    icono: 'economia',
  },
  [IntentoDePagoDePlataformaResponseCausaRevisionEnum.ALTA_FALLIDA]: {
    texto: 'No se pudo crear el centro',
    icono: 'error',
  },
  [IntentoDePagoDePlataformaResponseCausaRevisionEnum.DEVUELTO]: {
    texto: 'Devuelto en Mercado Pago',
    icono: 'repetir',
  },
  [IntentoDePagoDePlataformaResponseCausaRevisionEnum.SEGUNDO_PAGO]: {
    texto: 'Segundo pago de la misma compra',
    icono: 'advertencia',
  },
};

export const MENSAJE_YA_NO_ESTA_A_REVISAR =
  'El pago ya no está a revisar. Actualizamos la lista para que veas cómo quedó.';

interface PaginaDePagos {
  readonly pagos: readonly IntentoDePagoDePlataformaResponse[];
  readonly pagina: number;
  readonly totalPaginas: number;
  readonly total: number;
}

type Listado =
  | { readonly tipo: 'cargando' }
  | ({ readonly tipo: 'listo' } & PaginaDePagos)
  | { readonly tipo: 'error'; readonly error: ErrorContratacion };

const MARCA: Readonly<Record<string, { clase: string; texto: string }>> = {
  CREADO: { clase: 'marca-estado--neutra', texto: 'Creado' },
  PENDIENTE: { clase: 'marca-estado--info', texto: 'Pendiente' },
  APROBADO: { clase: 'marca-estado--activa', texto: 'Aprobado' },
  RECHAZADO: { clase: 'marca-estado--revocada', texto: 'Rechazado' },
  VENCIDO: { clase: 'marca-estado--neutra', texto: 'Vencido' },
  A_REVISAR: { clase: 'marca-estado--aviso', texto: 'A revisar' },
  DEVUELTO: { clase: 'marca-estado--neutra', texto: 'Devuelto' },
};

/**
 * Bandeja de pagos con Mercado Pago de los centros (27/11/2026, contrato 0.200.0).
 *
 * <p>Un pago `A_REVISAR` es plata aprobada que no pudo pasar a cobro sola (por ejemplo, el centro
 * estaba suspendido). La plataforma lo registra como cobro o lo resuelve sin cobro con una nota.
 */
@Component({
  selector: 'app-pagos-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AccionesDeFila,
    Alerta,
    Ayuda,
    CabeceraDePagina,
    ConfirmacionConMotivo,
    EstadoVacio,
    Filtros,
    Icono,
    Paginacion,
    PanelLateral,
    Pestanas,
    RegistroDePagos,
  ],
  templateUrl: './pagos-page.html',
  styleUrls: ['../pedidos-de-prueba/pedidos-de-prueba-page.css', './pagos-page.css'],
})
export class PagosPage {
  private readonly api = inject(PagosService);
  private readonly avisos = inject(AvisosStore);
  private readonly contadores = inject(ContadoresDePlataformaStore);

  protected readonly pestanasDePlataforma = PESTANAS_DE_CENTROS;
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_PLATAFORMA;

  /** Vista de la pantalla: el registro de todo lo cobrado, o los intentos de Mercado Pago. */
  protected readonly vista = signal<'registro' | 'mercado-pago'>('registro');
  protected readonly busqueda = signal('');
  protected readonly filtroDeEstado = signal<EstadoDelPago | ''>('');
  protected readonly filtrosAvanzadosActivos = computed(() => Number(this.filtroDeEstado() !== ''));
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);
  protected readonly listado = signal<Listado>({ tipo: 'cargando' });
  protected readonly aRevisar = signal<number | null>(null);
  protected readonly hayFiltros = signal(false);

  protected readonly resolviendo = signal<IntentoDePagoDePlataformaResponse | null>(null);
  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);

  private filtroAplicado: Pick<ListarPagosDePlataformaRequestParams, 'q' | 'estado'> = {};
  private paginaActual = 0;
  private pedidoDeListado: Subscription | null = null;

  protected readonly paginaDePagos = computed<PaginaDePagos | null>(() => {
    const listado = this.listado();
    return listado.tipo === 'listo' ? listado : null;
  });
  protected readonly errorDeListado = computed(() => {
    const listado = this.listado();
    return listado.tipo === 'error' ? listado.error : null;
  });

  constructor() {
    this.listar(0);
  }

  protected buscar(): void {
    const q = this.busqueda().trim();
    const estado = this.filtroDeEstado();
    this.filtroAplicado = {
      ...(q === '' ? {} : { q }),
      ...(estado === '' ? {} : { estado }),
    };
    this.hayFiltros.set(q !== '' || estado !== '');
    this.listar(0);
  }

  protected limpiarFiltros(): void {
    this.busqueda.set('');
    this.filtroDeEstado.set('');
    this.buscar();
  }

  protected cambiarPorPagina(cantidad: number): void {
    this.porPagina.set(cantidad);
    this.listar(0);
  }

  protected irAPagina(pagina: number): void {
    this.listar(pagina);
  }

  protected registrarCobro(pago: IntentoDePagoDePlataformaResponse): void {
    if (pago.referencia === undefined || this.enviando()) return;
    this.enviando.set(true);
    this.api.registrarCobroDePago({ referencia: pago.referencia }).subscribe({
      next: () => this.resuelto(`Se registró el cobro de ${pago.nombreCentro ?? 'el centro'}.`),
      error: (error: unknown) => {
        this.enviando.set(false);
        this.avisos.error('No se registró el cobro', { descripcion: this.errorAlRegistrar(error) });
        this.listar(this.paginaActual);
      },
    });
  }

  /** Una compra directa: el centro todavía no existe o se está creando, no hay cobro que registrar. */
  protected esCompra(pago: IntentoDePagoDePlataformaResponse): boolean {
    return pago.origen === IntentoDePagoDePlataformaResponseOrigenEnum.COMPRA;
  }

  /**
   * Alta que no terminó: el centro no se pudo crear (`ALTA_FALLIDA`) o quedó trabada. Sólo en
   * compras directas; el backend rechaza el reintento por cualquier otra causa.
   */
  protected puedeReintentarAlta(pago: IntentoDePagoDePlataformaResponse): boolean {
    return (
      this.esCompra(pago) &&
      ((pago.estadoCompra === 'A_REVISAR' &&
        pago.causaRevision === IntentoDePagoDePlataformaResponseCausaRevisionEnum.ALTA_FALLIDA) ||
        pago.altaTrabada === true)
    );
  }

  /** La causa de revisión con nombre para la persona, o `null` si no hay. */
  protected causa(pago: IntentoDePagoDePlataformaResponse): CausaDeRevision | null {
    return pago.causaRevision ? (CAUSAS[pago.causaRevision] ?? null) : null;
  }

  /** El menú de la fila: pagos a revisar y compras con el alta sin terminar. */
  protected tieneAcciones(pago: IntentoDePagoDePlataformaResponse): boolean {
    return pago.estado === 'A_REVISAR' || this.puedeReintentarAlta(pago);
  }

  protected reintentarAlta(pago: IntentoDePagoDePlataformaResponse): void {
    if (pago.referencia === undefined || this.enviando()) return;
    this.enviando.set(true);
    this.api.reintentarAltaDeCompra({ referencia: pago.referencia }).subscribe({
      next: () => this.resuelto(`Se reintentó el alta de ${pago.nombreCentro ?? 'el centro'}.`),
      error: (error: unknown) => {
        this.enviando.set(false);
        const descripcion =
          error instanceof AkineHttpError && (error.status === 409 || error.status === 400)
            ? (error.detalle ?? error.mensaje)
            : traducirErrorContratacion(error, 'pago').mensaje;
        this.avisos.error('No se reintentó el alta', { descripcion });
        this.listar(this.paginaActual);
      },
    });
  }

  protected abrirResolucion(pago: IntentoDePagoDePlataformaResponse): void {
    this.resolviendo.set(pago);
    this.errorAccion.set(null);
  }

  protected cerrarResolucion(): void {
    this.resolviendo.set(null);
    this.errorAccion.set(null);
  }

  protected resolverSinCobro(nota: string): void {
    const pago = this.resolviendo();
    if (pago?.referencia === undefined || this.enviando()) return;
    if (nota.length > MAX_NOTA) {
      this.errorAccion.set(`La nota admite hasta ${MAX_NOTA} caracteres.`);
      return;
    }
    this.enviando.set(true);
    this.errorAccion.set(null);
    this.api
      .resolverPagoSinCobro({ referencia: pago.referencia, resolverPagoRequest: { nota } })
      .subscribe({
        next: () =>
          this.resuelto(`El pago de ${pago.nombreCentro ?? 'el centro'} quedó resuelto sin cobro.`),
        error: (error: unknown) => {
          this.enviando.set(false);
          if (error instanceof AkineHttpError && error.status === 409) {
            this.avisos.error('No se resolvió el pago', {
              descripcion: this.errorAlResolver(error),
            });
            this.cerrarResolucion();
            this.listar(this.paginaActual);
            return;
          }
          this.errorAccion.set(this.errorAlResolver(error));
        },
      });
  }

  /** La nota no pasa de ${MAX_NOTA}: lo que sobra se corta al tipear, y el control se entera. */
  protected limitarNota(evento: Event): void {
    const campo = evento.target as HTMLInputElement;
    if (campo.value.length > MAX_NOTA) {
      campo.value = campo.value.slice(0, MAX_NOTA);
      campo.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  protected marca(estado: string | undefined): { clase: string; texto: string } {
    return MARCA[estado ?? ''] ?? { clase: 'marca-estado--neutra', texto: 'Sin dato' };
  }

  protected total(pago: IntentoDePagoDePlataformaResponse): string {
    return pago.total === undefined ? 'Sin dato' : `$ ${formatearImporte(pago.total)}`;
  }

  /** El nombre del plan, como en Plataforma → Precios, y no el código del servidor. */
  protected plan(codigo: string | undefined): string {
    return marcaDePlan(codigo).texto;
  }

  protected meses(cantidad: number | undefined): string {
    return cantidad === 1 ? '1 mes' : `${cantidad ?? '?'} meses`;
  }

  protected fecha(instante: string | undefined): string {
    return formatearInstante(instante) ?? 'Sin fecha';
  }

  protected textoARevisar(cantidad: number): string {
    return cantidad === 1 ? '1 a revisar' : `${cantidad} a revisar`;
  }

  /**
   * Un 409 de registrar el cobro es la suscripcion suspendida o cancelada, o el pago que Mercado Pago
   * ya informo devuelto o con contracargo: los dos llegan como `conflict` y los separa el titulo.
   * En el segundo se muestra lo que redacto el servidor (que pago y como resolverlo).
   */
  private errorAlRegistrar(error: unknown): string {
    if (error instanceof AkineHttpError && error.status === 409) {
      if (error.problem?.title === TITULO_PAGO_DEVUELTO && error.detalle) {
        return error.detalle;
      }
      return MENSAJE_CENTRO_SUSPENDIDO;
    }
    return traducirErrorContratacion(error, 'pago').mensaje;
  }

  /** Un 409 de resolver es que el pago ya no esta a revisar. */
  private errorAlResolver(error: unknown): string {
    if (error instanceof AkineHttpError && error.status === 409) {
      return MENSAJE_YA_NO_ESTA_A_REVISAR;
    }
    return traducirErrorContratacion(error, 'pago').mensaje;
  }

  private resuelto(descripcion: string): void {
    this.enviando.set(false);
    this.avisos.exito('Pago resuelto', { descripcion });
    this.cerrarResolucion();
    this.contadores.refrescar();
    this.listar(this.paginaActual);
  }

  private listar(pagina: number): void {
    this.paginaActual = pagina;
    this.listado.set({ tipo: 'cargando' });
    this.pedidoDeListado?.unsubscribe();
    this.pedidoDeListado = this.api
      .listarPagosDePlataforma({ ...this.filtroAplicado, page: pagina, size: this.porPagina() })
      .subscribe({
        next: (respuesta) => {
          const pagos = respuesta.content ?? [];
          this.aRevisar.set(respuesta.aRevisar ?? null);
          this.listado.set({
            tipo: 'listo',
            pagos,
            pagina: respuesta.page ?? pagina,
            totalPaginas: respuesta.totalPages ?? 1,
            total: respuesta.totalElements ?? pagos.length,
          });
        },
        error: (error: unknown) =>
          this.listado.set({ tipo: 'error', error: traducirErrorContratacion(error, 'lectura') }),
      });
  }
}
