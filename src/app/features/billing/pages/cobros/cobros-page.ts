import {
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, filter } from 'rxjs';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { RouterLink } from '@angular/router';

import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { PERMISO_CAJA_OPERATE, PERMISO_COBRO_REGISTER } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { ReintegrarSaldoAFavorMedioEnum } from '../../../../api/generated/model/reintegrar-saldo-a-favor';
import { centavosDeTexto, deCentavos } from '../../models/dinero';
import {
  MEDIOS_DE_REINTEGRO,
  estaAnulado,
  motivoParaNoAnular,
  motivoParaNoReintegrar,
  nuevaClaveDeIntento,
  saldoAFavorEnCentavos,
} from '../../models/operaciones-de-cobro';

import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
import { avisoDeCobros } from '../../../../core/models/avisos-en-vivo';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  AvisoEnVivo,
  AvisoFlotante,
} from '../../../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';
import { BillingApi } from '../../services/billing-api';
import { FacturaDelCobro } from '../../components/factura-del-cobro/factura-del-cobro';
import { Cobro } from '../../../../api/generated/model/cobro';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { ErrorCobro, OperacionDeCobro, traducirErrorCobro } from '../../models/cobro-errors';
import { instanteEnPalabras, medioEnPalabras } from '../../models/etiquetas-de-cobro';
import { importeEnPalabras } from '../../models/etiquetas-de-obligacion';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Icono } from '../../../../shared/components/icono/icono';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { Importe } from '../../../../shared/directives/importe.directive';

/** En cual de los tres estados esta el listado. No es paginado: el backend devuelve un array. */
type EstadoCobros =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly cobros: readonly Cobro[] }
  | { readonly tipo: 'error'; readonly mensaje: string; readonly faltaContexto: boolean };

/** Que operacion posterior esta abierta y sobre que cobro (F-3). */
interface OperacionAbierta {
  readonly tipo: 'anular' | 'reintegrar';
  readonly cobro: Cobro;
}

/**
 * Cobros registrados de un paciente, y la reimpresion de su comprobante (M19, AKINE-07.02).
 *
 * <p>Es la otra mitad de la cuenta corriente: `/pacientes/:personaId/cuenta-corriente` muestra lo
 * que se debe y esta muestra lo que se cobro. <b>Son dos listas y no una sola fusionada</b>, y eso
 * es deliberado: una deuda y un cobro no son el mismo hecho, y mezclarlos en un renglon por fecha
 * es como se termina leyendo un cobro como si fuera una deuda negativa.
 *
 * <h2>Por que hay un detalle si el listado ya trae todo</h2>
 *
 * <p>`GET /cobros/{cobroId}` no agrega campos: agrega <b>frescura</b>. Es la reimpresion, y el
 * requisito de la etapa es literal —"comprobante recuperable sin crear un cobro nuevo"—. Sin ella,
 * un operador que necesita el comprobante otra vez tendria como unica salida volver a registrar el
 * cobro, que es exactamente lo que la clave de idempotencia trata de evitar. Se relee al abrirlo
 * para no reimprimir lo que se cargo en memoria hace veinte minutos.
 *
 * <h2>Aca tampoco se suma plata</h2>
 *
 * <p>No hay un total de lo cobrado. El backend no lo devuelve, y sumar veinte importes en punto
 * flotante produce centavos que no cuadran contra la base: un total inventado en una pantalla de
 * dinero es el numero que despues alguien le dice a un paciente. Lo unico que se hace con un
 * importe es formatearlo.
 *
 * <h2>Anular y reintegrar (F-3)</h2>
 *
 * <p>Las dos mueven la caja del lado del servidor, y por eso los botones van detras de
 * `cobro:register` <b>y</b> `caja:operate`. Cuando no corresponden a un cobro —ya anulado, con
 * reintegros, sin saldo a favor— se deshabilitan con la explicacion al lado. Lo reintegrado no viene
 * en el contrato: se despeja de su invariante en centavos (`operaciones-de-cobro.ts`). Despues de
 * cada operacion se relee el listado.
 */
@Component({
  selector: 'app-cobros-page',
  imports: [
    FacturaDelCobro,
    Importe,
    PanelLateral,

    Alerta,
    CabeceraDeFicha,
    Ayuda,
    ColumnaOrdenable,
    PieDeTabla,
    Filtros,
    EstadoVacio,
    Icono,
    RouterLink,
    ConfirmacionConMotivo,
    PermisoDirective,
    AccionesDeFila,
    AvisoEnVivo,
  ],
  templateUrl: './cobros-page.html',
  styleUrls: [
    '../../billing.css',
    '../cuenta-corriente/cuenta-corriente.css',
    './cobros-page.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class CobrosPage {
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly api = inject(BillingApi);
  private readonly avisos = inject(AvisosStore);
  protected readonly tenantContext = inject(TenantContextStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly permisos = inject(PermissionsStore);

  /** De la ruta padre. `withComponentInputBinding` lo liga solo. */
  readonly personaId = input.required<string>();

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: this.personaId(),
    persona: null,
    actual: 'cuenta-corriente',
    masMigas: [{ etiqueta: 'Pagos y saldos', ruta: this.rutaCuenta() }],
  }));

  protected readonly medioEnPalabras = medioEnPalabras;
  protected readonly mediosDelCobro = (cobro: Cobro): string =>
    [...new Set((cobro.medios ?? []).map((m) => medioEnPalabras(m.medio)))].join(', ') || '—';
  protected readonly instanteEnPalabras = (valor: string | undefined): string =>
    instanteEnPalabras(valor, this.diaDeLaSede.zona());

  protected readonly estado = signal<EstadoCobros>({ tipo: 'cargando' });

  /** El comprobante abierto, releido del servidor. `null` cuando no hay ninguno. */
  protected readonly comprobante = signal<Cobro | null>(null);
  protected readonly abriendo = signal<number | null>(null);

  // -------------------------------------------------------------------------------------
  // F-3: anulacion y reintegro. Los dos mueven la caja y piden los dos permisos.
  // -------------------------------------------------------------------------------------

  /** Anular y reintegrar: `*akinePermiso` acepta CUALQUIERA, asi que se anidan las dos. */
  protected readonly PERMISO_COBRO_REGISTER = PERMISO_COBRO_REGISTER;
  protected readonly PERMISO_CAJA_OPERATE = PERMISO_CAJA_OPERATE;

  /** Anular y reintegrar piden los dos permisos; sin ellos la fila solo ofrece ver el comprobante. */
  protected readonly puedeAnularYReintegrar = computed(
    () => this.permisos.tiene(PERMISO_COBRO_REGISTER) && this.permisos.tiene(PERMISO_CAJA_OPERATE),
  );
  protected readonly estaAnulado = estaAnulado;
  protected readonly motivoParaNoAnular = motivoParaNoAnular;
  protected readonly motivoParaNoReintegrar = motivoParaNoReintegrar;
  protected readonly mediosDeReintegro = MEDIOS_DE_REINTEGRO;

  /** La operacion abierta, o `null`. Una sola a la vez. */
  protected readonly operacion = signal<OperacionAbierta | null>(null);

  /**
   * El cobro del panel abierto (anular o reintegrar). El panel lateral vive fuera de la tabla
   * (refactor UX/UI del 28/10/2026), asi que lo busca en la pagina en vez de recibirlo del `@for`.
   */
  protected readonly cobroEnOperacion = computed(() => {
    const abierta = this.operacion();
    return abierta === null
      ? null
      : (this.cobros().find((cobro) => cobro.id === abierta.cobro.id) ?? abierta.cobro);
  });
  protected readonly enviando = signal(false);
  protected readonly errorOperacion = signal<ErrorCobro | null>(null);

  protected readonly importeReintegro = signal('');
  protected readonly medioReintegro = signal<ReintegrarSaldoAFavorMedioEnum>(
    ReintegrarSaldoAFavorMedioEnum.EFECTIVO,
  );
  protected readonly motivoReintegro = signal('');
  protected readonly referenciaReintegro = signal('');
  /** Se intento confirmar: recien ahi se marcan los campos invalidos. */
  protected readonly reintegroIntentado = signal(false);
  /**
   * Clave del intento de reintegro. Se descarta en cada edicion: el backend guarda la huella del
   * pedido, y reusar la clave con otro contenido es 409. Reintentar sin tocar nada la reusa, que
   * es lo que hace que un fallo de red no devuelva dos veces.
   */
  private claveReintegro = '';

  /** Por que el importe del reintegro no sirve, o `null`. Se compara en centavos enteros. */
  protected readonly problemaDelImporte = computed<string | null>(() => {
    const abierta = this.operacion();
    if (abierta === null || abierta.tipo !== 'reintegrar') {
      return null;
    }
    const centavos = centavosDeTexto(this.importeReintegro());
    if (centavos === null || centavos <= 0) {
      return 'Escribi un importe mayor que cero, con hasta dos decimales.';
    }
    if (centavos > saldoAFavorEnCentavos(abierta.cobro)) {
      return `No puede superar el saldo a favor (${this.importe(abierta.cobro, abierta.cobro.saldoAFavor)}).`;
    }
    return null;
  });

  protected readonly faltaMotivo = computed(() => this.motivoReintegro().trim() === '');

  protected readonly esEfectivo = computed(
    () => this.medioReintegro() === ReintegrarSaldoAFavorMedioEnum.EFECTIVO,
  );

  protected readonly rutaCuenta = computed(() => `/pacientes/${this.personaId()}/cuenta-corriente`);
  protected readonly rutaCobrar = computed(() => `${this.rutaCuenta()}/cobrar`);

  protected readonly cargando = computed(() => this.estado().tipo === 'cargando');

  protected readonly cobros = computed<readonly Cobro[]>(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.cobros : [];
  });

  /** Orden y paginado de la lista completa (plan §3.4): el backend devuelve un array. */
  /** Busqueda sobre la lista completa (no viaja al servidor): por todo lo que muestra la fila. */
  protected readonly busqueda = signal('');
  protected readonly cobrosBuscados = computed<readonly Cobro[]>(() => {
    return filtrarPorBusqueda(this.cobros(), this.busqueda(), (cobro) => [
      `N.º ${cobro.comprobanteNumero ?? ''}`,
      this.instanteEnPalabras(cobro.cobradoEn),
      this.importe(cobro, cobro.total),
      this.mediosDelCobro(cobro),
      cobro.imputaciones?.length,
      this.importe(cobro, cobro.saldoAFavor ?? 0),
      this.estaAnulado(cobro) ? 'Anulado' : 'Vigente',
    ]);
  });

  protected readonly tabla = tablaLocal(this.cobrosBuscados, {
    columnas: {
      comprobante: (cobro) => cobro.comprobanteNumero ?? null,
      fecha: (cobro) => cobro.cobradoEn ?? null,
      total: (cobro) => cobro.total ?? null,
      saldoAFavor: (cobro) => cobro.saldoAFavor ?? 0,
      estado: (cobro) => cobro.estado ?? null,
    },
  });

  protected readonly mensajeError = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.mensaje : null;
  });

  protected readonly faltaContexto = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' && actual.faltaContexto;
  });

  protected readonly vacia = computed(
    () => this.estado().tipo === 'listo' && this.cobros().length === 0,
  );

  // ------------------------------------------------------------------ En vivo

  /** Cobros que acaban de entrar o cambiar; `nuevos` llevan ademas la etiqueta. */
  protected readonly recien = new MarcasTemporales<number>();
  protected readonly nuevos = new MarcasTemporales<number>();
  protected readonly aviso = signal<AvisoFlotante | null>(null);
  /** Altas anunciadas que esperan la relectura; `true` si hay que avisarlas (no son propias). */
  private readonly altasPendientes = new Map<number, boolean>();
  private pedido?: Subscription;

  constructor() {
    const enVivo = inject(CambiosEnVivo);
    enVivo
      .cambios('cobros')
      .pipe(
        filter((c) => c.personaIds.includes(Number(this.personaId()))),
        juntar(400),
        takeUntilDestroyed(),
      )
      .subscribe((lote) => this.alCambiarEnVivo(lote));
    enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => this.cargar(true));
    inject(DestroyRef).onDestroy(() => {
      this.pedido?.unsubscribe();
      this.olvidarLoEnVivo();
    });
    // Lo de una persona o una sede no puede quedar marcado ni avisado en otra.
    effect(() => {
      this.personaId();
      this.tenantContext.claveDeContexto();
      untracked(() => this.olvidarLoEnVivo());
    });

    effect(() => {
      this.personaId();
      this.tenantContext.contextEpoch();
      untracked(() => {
        // Un comprobante de otra organizacion abierto en pantalla es una fuga de tenant.
        this.comprobante.set(null);
        this.cerrarOperacion();
        this.cargar();
      });
    });
  }

  /** En silencio (un cambio en vivo) la tabla se queda como esta mientras llega y ante un fallo. */
  protected cargar(enSilencio = false): void {
    const consultorioId = this.tenantContext.consultorioId();
    const personaId = this.numeroDePersona();
    if (consultorioId === null || personaId === null) {
      this.estado.set({
        tipo: 'error',
        mensaje:
          'Para ver los cobros hay que saber en que sede estas. Eligi una organización y un ' +
          'consultorio, y volvé a entrar. Tu sesión sigue abierta.',
        faltaContexto: true,
      });
      return;
    }

    const silencioso = enSilencio && this.estado().tipo === 'listo';
    if (!silencioso) {
      this.estado.set({ tipo: 'cargando' });
    }
    this.pedido?.unsubscribe();
    this.pedido = this.api.cobrosDeLaPersona(consultorioId, personaId).subscribe({
      next: (cobros) => {
        if (silencioso) {
          this.aplicarEnVivo(cobros);
        } else {
          this.estado.set({ tipo: 'listo', cobros });
        }
        this.atenderAltas(cobros);
      },
      error: (error: unknown) => {
        if (silencioso) {
          return;
        }
        const traducido = traducirErrorCobro(error);
        this.estado.set({
          tipo: 'error',
          mensaje: traducido.mensaje,
          faltaContexto: traducido.causa === 'sin-contexto',
        });
      },
    });
  }

  // ------------------------------------------------------------------ Cambios en vivo

  private alCambiarEnVivo(lote: readonly CambioEnVivo[]): void {
    for (const cambio of lote) {
      if (cambio.tipo === 'alta') {
        for (const id of cambio.ids) {
          this.altasPendientes.set(id, !cambio.propio);
        }
      }
    }
    this.cargar(true);
  }

  /** Misma pagina, comprobante y panel abiertos; marca lo que cambio. */
  private aplicarEnVivo(cobros: readonly Cobro[]): void {
    const antes = new Map(this.cobros().map((c) => [c.id, firmaDeCobro(c)]));
    const abierto = this.comprobante();
    const aLaVista = this.tabla.visibles().some((c) => c.id === abierto?.id);
    this.tabla.conservandoPagina(() => this.estado.set({ tipo: 'listo', cobros }));
    this.recien.marcar(cobros.filter((c) => antes.get(c.id) !== firmaDeCobro(c)).map((c) => c.id!));

    const fresco = cobros.find((c) => c.id === abierto?.id);
    if (abierto === null || fresco === undefined) {
      return;
    }
    if (firmaDeCobro(fresco) !== firmaDeCobro(abierto)) {
      this.comprobante.set(fresco);
    }
    // Una fila nueva puede correr la abierta de pagina: se la sigue, no se cierra.
    if (aLaVista) {
      this.tabla.mostrar(this.cobros().find((c) => c.id === fresco.id)!);
    }
  }

  /** Etiqueta lo que entro y avisa de lo ajeno. */
  private atenderAltas(cobros: readonly Cobro[]): void {
    if (this.altasPendientes.size === 0) {
      return;
    }
    const altas = new Map(this.altasPendientes);
    this.altasPendientes.clear();
    const entraron = cobros.filter((c) => altas.has(c.id!) && !estaAnulado(c));
    this.recien.marcar(entraron.map((c) => c.id!));
    this.nuevos.marcar(entraron.map((c) => c.id!));
    const ajenos = entraron.filter((c) => altas.get(c.id!));
    if (ajenos.length > 0) {
      this.aviso.set(
        avisoDeCobros(
          ajenos,
          (c) => this.importe(c, c.total),
          this.diaDeLaSede.zona(),
          this.diaDeLaSede.hoy(),
        ),
      );
    }
  }

  private olvidarLoEnVivo(): void {
    this.altasPendientes.clear();
    this.recien.limpiar();
    this.nuevos.limpiar();
    this.aviso.set(null);
  }

  /** Abre el comprobante releyendolo del servidor. Cerrar y volver a abrir vuelve a releer. */
  protected abrir(cobro: Cobro): void {
    const consultorioId = this.tenantContext.consultorioId();
    if (consultorioId === null || cobro.id === undefined) {
      return;
    }

    this.comprobante.set(null);
    this.abriendo.set(cobro.id);

    this.api.verCobro(consultorioId, cobro.id).subscribe({
      next: (fresco) => {
        this.abriendo.set(null);
        this.comprobante.set(fresco);
        this.enfocarBotonDelComprobante(cobro.id);
      },
      error: (error: unknown) => {
        this.abriendo.set(null);
        // Boton de fila, sin formulario: aviso global. El listado sigue en pie.
        this.avisos.error('No pudimos abrir el comprobante', {
          descripcion: traducirErrorCobro(error).mensaje,
          accion: { etiqueta: 'Reintentar', ejecutar: () => this.abrir(cobro) },
        });
      },
    });
  }

  protected cerrar(): void {
    const abierto = this.comprobante()?.id;
    this.comprobante.set(null);
    this.enfocarBotonDelComprobante(abierto);
  }

  /**
   * "Ver el comprobante" y "Cerrar el comprobante" se reemplazan uno por otro en la misma celda:
   * el que se apreto desaparece y el foco caeria al `body`. Comparten `id`, asi que se enfoca el
   * que quedo (WCAG 2.4.3).
   */
  private enfocarBotonDelComprobante(cobroId: number | undefined): void {
    if (cobroId === undefined) {
      return;
    }
    afterNextRender(
      () => this.host.nativeElement.querySelector<HTMLElement>(`#comprobante-${cobroId}`)?.focus(),
      { injector: this.injector },
    );
  }

  protected esElAbierto(cobro: Cobro): boolean {
    const abierto = this.comprobante();
    return abierto !== null && cobro.id !== undefined && abierto.id === cobro.id;
  }

  /** Un importe con la moneda del propio cobro, nunca con una constante. */
  protected importe(cobro: Cobro, valor: number | undefined): string {
    return importeEnPalabras(valor, cobro.moneda);
  }

  // -------------------------------------------------------------------------------------
  // Anulacion y reintegro (F-3)
  // -------------------------------------------------------------------------------------

  protected abrirOperacion(tipo: OperacionAbierta['tipo'], cobro: Cobro): void {
    this.cerrarOperacion();
    this.operacion.set({ tipo, cobro });
  }

  protected operacionSobre(cobro: Cobro): OperacionAbierta['tipo'] | null {
    const abierta = this.operacion();
    return abierta !== null && cobro.id !== undefined && abierta.cobro.id === cobro.id
      ? abierta.tipo
      : null;
  }

  protected cerrarOperacion(): void {
    this.operacion.set(null);
    this.errorOperacion.set(null);
    this.importeReintegro.set('');
    this.medioReintegro.set(ReintegrarSaldoAFavorMedioEnum.EFECTIVO);
    this.motivoReintegro.set('');
    this.referenciaReintegro.set('');
    this.reintegroIntentado.set(false);
    this.claveReintegro = '';
  }

  /** Cualquier edicion del reintegro es otro intento: la clave anterior se descarta. */
  protected editarReintegro(
    campo: 'importe' | 'medio' | 'motivo' | 'referencia',
    valor: string,
  ): void {
    switch (campo) {
      case 'importe':
        this.importeReintegro.set(valor);
        break;
      case 'medio':
        this.medioReintegro.set(valor as ReintegrarSaldoAFavorMedioEnum);
        break;
      case 'motivo':
        this.motivoReintegro.set(valor);
        break;
      case 'referencia':
        this.referenciaReintegro.set(valor);
        break;
    }
    this.claveReintegro = '';
    this.errorOperacion.set(null);
  }

  protected confirmarAnulacion(motivo: string): void {
    const consultorioId = this.tenantContext.consultorioId();
    const abierta = this.operacion();
    if (consultorioId === null || abierta === null || abierta.cobro.id === undefined) {
      return;
    }
    const cobro = abierta.cobro;
    this.enviar();
    this.api.anularCobro(consultorioId, abierta.cobro.id, motivo).subscribe({
      next: () =>
        this.terminar(
          `Se anulo el comprobante N.º ${cobro.comprobanteNumero}`,
          'Sus imputaciones devolvieron saldo a las deudas y sus movimientos de caja se ' +
            'revirtieron. El número queda usado: no se borra nada.',
        ),
      error: (error: unknown) => this.fallar(error, 'anular'),
    });
  }

  protected confirmarReintegro(): void {
    const consultorioId = this.tenantContext.consultorioId();
    const abierta = this.operacion();
    this.reintegroIntentado.set(true);
    const centavos = centavosDeTexto(this.importeReintegro());
    if (
      consultorioId === null ||
      abierta === null ||
      abierta.cobro.id === undefined ||
      centavos === null ||
      this.problemaDelImporte() !== null ||
      this.faltaMotivo()
    ) {
      return;
    }
    if (this.claveReintegro === '') {
      this.claveReintegro = nuevaClaveDeIntento();
    }
    const referencia = this.referenciaReintegro().trim();
    const cobro = abierta.cobro;

    this.enviar();
    this.api
      .reintegrarSaldoAFavor(consultorioId, abierta.cobro.id, {
        importe: deCentavos(centavos),
        medio: this.medioReintegro(),
        motivo: this.motivoReintegro().trim(),
        ...(referencia === '' ? {} : { referencia }),
        idempotencyKey: this.claveReintegro,
      })
      .subscribe({
        next: (reintegro) =>
          this.terminar(
            `Se devolvieron ${this.importe(cobro, reintegro.importe)} por ` +
              medioEnPalabras(reintegro.medio),
            `Al cobro le quedan ${this.importe(cobro, reintegro.saldoAFavorRestante)} a favor.`,
          ),
        error: (error: unknown) => this.fallar(error, 'reintegrar'),
      });
  }

  private enviar(): void {
    this.enviando.set(true);
    this.errorOperacion.set(null);
  }

  /** Cerro bien: se cierra el panel, se avisa y se RELEE, porque saldo, estado y version cambiaron. */
  private terminar(titulo: string, descripcion: string): void {
    this.enviando.set(false);
    this.cerrarOperacion();
    this.avisos.exito(titulo, { descripcion });
    // En silencio: lo propio tambien queda marcado.
    this.cargar(true);
  }

  private fallar(error: unknown, operacion: OperacionDeCobro): void {
    this.enviando.set(false);
    this.errorOperacion.set(traducirErrorCobro(error, operacion));
  }

  /** Mensaje del rechazo, con el saldo a favor real cuando el servidor lo informa. */
  protected mensajeDelRechazo(): string {
    const problema = this.errorOperacion();
    const abierta = this.operacion();
    if (problema === null) {
      return '';
    }
    if (problema.disponible === null || abierta === null) {
      return problema.mensaje;
    }
    return `${problema.mensaje} Saldo a favor real: ${this.importe(abierta.cobro, problema.disponible)}.`;
  }

  /** Recarga despues de un rechazo que dejo la pantalla vieja. */
  protected recargarTrasRechazo(): void {
    this.cerrarOperacion();
    this.cargar();
  }

  protected numeroDePersona(): number | null {
    const id = Number(this.personaId());
    return Number.isFinite(id) && id > 0 ? id : null;
  }
}

/** Lo que se ve de un cobro y puede cambiar. */
function firmaDeCobro(cobro: Cobro): string {
  return [cobro.estado, cobro.total, cobro.saldoAFavor, cobro.imputaciones?.length].join('|');
}
