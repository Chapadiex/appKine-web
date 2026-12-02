import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subject, catchError, debounceTime, of, switchMap } from 'rxjs';

import { CoberturaFinanciadorResponse } from '../../../../api/generated/model/cobertura-financiador-response';
import {
  CoberturaPracticaResponse,
  CoberturaPracticaResponseOrigenEnum,
} from '../../../../api/generated/model/cobertura-practica-response';
import {
  ReglaCoberturaRequest,
  ReglaCoberturaRequestTipoEnum,
} from '../../../../api/generated/model/regla-cobertura-request';
import {
  ReglaCoberturaResponse,
  ReglaCoberturaResponseTipoEnum,
} from '../../../../api/generated/model/regla-cobertura-response';
import { SimulacionDeReglaResponse } from '../../../../api/generated/model/simulacion-de-regla-response';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { PERMISO_CATALOGO_READ, PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import {
  PestanaInterna,
  PestanasInternas,
} from '../../../../shared/components/pestanas-internas/pestanas-internas';
import {
  GrupoDeSelector,
  SelectorConBuscador,
} from '../../../../shared/components/selector-con-buscador/selector-con-buscador';
import { Segmentado } from '../../../../shared/components/segmentado/segmentado';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { Importe } from '../../../../shared/directives/importe.directive';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { formatearImporte } from '../../../../shared/utils/importe-en-texto';
import { numeroDeclarado } from '../../../../shared/utils/numero-declarado';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { tipoDeAlertaContracting } from '../feedback-de-contracting';
import {
  AmbitoContracting,
  CausaContracting,
  traducirErrorContracting,
} from '../../models/contracting-errors';
import { etiquetaDeTipo } from '../../models/etiquetas-de-contracting';
import { enPalabras } from '../../models/vigencia-de-contracting';
import {
  CoberturasApi,
  PracticaDelCatalogo,
  SedeDeCoberturas,
  ServicioDeCoberturas,
} from '../../services/coberturas-api';

type TipoDeCobertura = ReglaCoberturaResponseTipoEnum;
const Tipo = ReglaCoberturaResponseTipoEnum;
type Pestana = 'practicas' | 'reglas';

/** A quién se le cobra: sin obra social, o una obra social con un plan. */
type Eleccion =
  | { readonly tipo: 'particular' }
  | {
      readonly tipo: 'obra-social';
      readonly financiadorId: number;
      readonly planId: number | null;
    };

type Panel =
  | { readonly tipo: 'regla'; readonly regla: ReglaCoberturaResponse | null }
  | { readonly tipo: 'arancel'; readonly practica: CoberturaPracticaResponse };

/** Valor del buscador para la atención sin obra social. */
const PARTICULAR = 'particular';

/** El ícono de vigencia: el color y el texto que explica la ventana. */
export interface Vigencia {
  readonly vigente: boolean;
  readonly texto: string;
}

const TIPOS: readonly { readonly valor: TipoDeCobertura; readonly etiqueta: string }[] = [
  { valor: Tipo.PORCENTAJE, etiqueta: 'Porcentaje' },
  { valor: Tipo.MONTO, etiqueta: 'Monto fijo' },
  { valor: Tipo.TOTAL, etiqueta: 'Cubre todo' },
  { valor: Tipo.NO_CUBRE, etiqueta: 'No se atiende' },
];

const MAXIMO_SEDES_EN_SEGMENTADO = 4;
const ESPERA_DE_VISTA_PREVIA_MS = 300;

/** `$ 15.000,00`. El importe lo calcula el backend: acá sólo se escribe. */
export function pesos(valor: number | null | undefined): string {
  return valor === null || valor === undefined ? '—' : `$ ${formatearImporte(valor)}`;
}

/** `50 %` sin decimales de más. */
export function porcentaje(valor: number | null | undefined): string {
  if (valor === null || valor === undefined) {
    return '—';
  }
  return `${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(valor)} %`;
}

/**
 * Qué dice el ícono de vigencia de una regla. Verde si se aplica hoy; rojo si venció o todavía no
 * empezó. Las no vigentes no participan del cálculo.
 */
export function vigenciaDe(
  desde: string | undefined,
  hasta: string | null | undefined,
  hoy: string,
): Vigencia {
  if (desde === undefined || desde === '') {
    return { vigente: false, texto: 'Sin vigencia declarada' };
  }
  const empezo = desde <= hoy;
  const sigue = hasta === null || hasta === undefined || hasta === '' || hasta >= hoy;
  const ventana =
    hasta === null || hasta === undefined || hasta === ''
      ? `Vigente desde el ${enPalabras(desde)}`
      : `Vigente del ${enPalabras(desde)} al ${enPalabras(hasta)}`;
  if (!empezo) {
    return { vigente: false, texto: `Empieza el ${enPalabras(desde)}` };
  }
  return { vigente: sigue, texto: ventana };
}

/** Lo que paga la obra social en la columna de porcentaje de la pestaña Reglas. */
export function porcentajeDeLaRegla(regla: ReglaCoberturaResponse): string {
  switch (regla.tipo) {
    case Tipo.PORCENTAJE:
      return porcentaje(regla.valor);
    case Tipo.TOTAL:
      return '100 %';
    case Tipo.NO_CUBRE:
      return 'No se atiende';
    default:
      return '—';
  }
}

/**
 * Pantalla Coberturas (REQ aranceles, coberturas y coseguro, 9.1 a 9.5).
 *
 * <p>Arancel − lo que paga la obra social = coseguro. <b>La pantalla no calcula ningún importe</b>:
 * la pestaña de prácticas, la vista previa del formulario y el registro de la prestación usan la
 * misma regla en el backend.
 *
 * <p>Obra social, plan y sede elegidos valen para las dos pestañas. La sede arranca en la del
 * contexto; cambiar de contexto reinicia todo.
 */
@Component({
  selector: 'app-coberturas-page',
  imports: [
    Alerta,
    Ayuda,
    CabeceraDePagina,
    ColumnaOrdenable,
    EstadoVacio,
    Filtros,
    Icono,
    Importe,
    PanelLateral,
    PermisoDirective,
    PestanasInternas,
    PieDeTabla,
    ReactiveFormsModule,
    SelectorConBuscador,
    RouterLink,
    Segmentado,
  ],
  templateUrl: './coberturas-page.html',
  styleUrls: ['../../contracting.css', './coberturas-page.css'],
})
export class CoberturasPage {
  private readonly api = inject(CoberturasApi);
  private readonly avisos = inject(AvisosStore);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly formBuilder = inject(FormBuilder);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly permisoManage = PERMISO_CONVENIO_MANAGE;
  protected readonly permisoCatalogo = PERMISO_CATALOGO_READ;
  protected readonly tipos = TIPOS;
  protected readonly pesos = pesos;
  protected readonly porcentaje = porcentaje;
  protected readonly porcentajeDeLaRegla = porcentajeDeLaRegla;
  protected readonly etiquetaDeTipo = etiquetaDeTipo;
  protected readonly opcionesDeTipo = TIPOS.map((t) => ({ valor: t.valor, etiqueta: t.etiqueta }));

  // ---------------------------------------------------------------------------------------
  // Barra de arriba: a quién se le cobra
  // ---------------------------------------------------------------------------------------

  protected readonly financiadores = signal<
    EstadoDeListado<readonly CoberturaFinanciadorResponse[]>
  >({ tipo: 'cargando' });
  protected readonly eleccion = signal<Eleccion>({ tipo: 'particular' });

  /** Lo elegido en el buscador de arriba: `particular` o el id de la obra social (02/12/2026). */
  protected readonly obraSocial = new FormControl(PARTICULAR, { nonNullable: true });

  /** Lo escrito en el buscador: si nombra un plan, al elegir la obra social queda ese plan. */
  protected readonly textoBuscado = signal('');

  /**
   * Opciones del buscador: la atención particular y cada obra social. Los nombres de sus planes
   * van como claves: escribir "310" encuentra la obra social que tiene ese plan.
   */
  protected readonly opcionesDeObraSocial = computed<readonly GrupoDeSelector[]>(() => {
    const estado = this.financiadores();
    const todos = estado.tipo === 'listo' ? estado.pagina : [];
    const grupos: GrupoDeSelector[] = [
      {
        etiqueta: 'Sin cobertura',
        opciones: [{ valor: PARTICULAR, etiqueta: 'Particular (sin cobertura)' }],
      },
    ];
    const obras = todos
      .filter((f) => f.id !== undefined)
      .map((f) => ({
        valor: String(f.id),
        etiqueta: f.nombre ?? '',
        claves: (f.planes ?? []).map((p) => p.nombre ?? '').join(' '),
      }));
    if (obras.length > 0) {
      grupos.push({ etiqueta: 'Obras sociales', opciones: obras });
    }
    return grupos;
  });

  protected readonly financiador = computed<CoberturaFinanciadorResponse | null>(() => {
    const actual = this.eleccion();
    const estado = this.financiadores();
    if (actual.tipo === 'particular' || estado.tipo !== 'listo') {
      return null;
    }
    return estado.pagina.find((f) => f.id === actual.financiadorId) ?? null;
  });

  protected readonly planId = computed(() => {
    const actual = this.eleccion();
    return actual.tipo === 'obra-social' ? actual.planId : null;
  });

  // ---------------------------------------------------------------------------------------
  // Sede
  // ---------------------------------------------------------------------------------------

  protected readonly sedes = signal<readonly SedeDeCoberturas[]>([]);
  protected readonly sedeId = signal<number | null>(null);
  protected readonly sedeComoSegmentado = computed(
    () => this.sedes().length > 1 && this.sedes().length <= MAXIMO_SEDES_EN_SEGMENTADO,
  );
  protected readonly opcionesDeSede = computed(() =>
    this.sedes().map((s) => ({ valor: String(s.id), etiqueta: s.nombre })),
  );

  // ---------------------------------------------------------------------------------------
  // Pestañas
  // ---------------------------------------------------------------------------------------

  protected readonly pestana = signal<Pestana>('practicas');
  protected readonly pestanas = computed<readonly PestanaInterna[]>(() => [
    { id: 'practicas', etiqueta: `Prácticas y coseguro (${this.practicas().length})` },
    {
      id: 'reglas',
      etiqueta: `Reglas (${this.reglas().length})`,
      conDatos: this.reglas().length > 0,
    },
  ]);

  protected readonly estadoPracticas = signal<
    EstadoDeListado<readonly CoberturaPracticaResponse[]>
  >({ tipo: 'cargando' });
  protected readonly practicas = computed(() => {
    const estado = this.estadoPracticas();
    return estado.tipo === 'listo' ? estado.pagina : [];
  });
  protected readonly busquedaPracticas = signal('');
  private readonly practicasFiltradas = computed(() => {
    const texto = this.busquedaPracticas().trim().toLocaleLowerCase('es');
    return texto === ''
      ? this.practicas()
      : this.practicas().filter((p) =>
          [p.nombre, p.codigo, p.servicioNombre].some((v) =>
            (v ?? '').toLocaleLowerCase('es').includes(texto),
          ),
        );
  });
  protected readonly tablaPracticas = tablaLocal(this.practicasFiltradas, {
    columnas: {
      practica: (p) => p.nombre,
      arancel: (p) => p.arancel,
      porcentaje: (p) => p.porcentajeFinanciador,
      paga: (p) => p.pagaFinanciador,
      coseguro: (p) => p.coseguro,
    },
  });

  protected readonly estadoReglas = signal<EstadoDeListado<readonly ReglaCoberturaResponse[]>>({
    tipo: 'inicial',
  });
  protected readonly reglas = computed(() => {
    const estado = this.estadoReglas();
    return estado.tipo === 'listo' ? estado.pagina : [];
  });
  protected readonly busquedaReglas = signal('');
  private readonly reglasFiltradas = computed(() => {
    const texto = this.busquedaReglas().trim().toLocaleLowerCase('es');
    return texto === ''
      ? this.reglas()
      : this.reglas().filter((r) =>
          [r.planNombre, r.practicaNombre, r.servicioNombre, r.consultorioNombre].some((v) =>
            (v ?? '').toLocaleLowerCase('es').includes(texto),
          ),
        );
  });
  /** Sin orden inicial: el backend las manda vigentes primero, de la más general a la más específica. */
  protected readonly tablaReglas = tablaLocal(this.reglasFiltradas, {
    columnas: {
      plan: (r) => r.planNombre ?? '',
      practica: (r) => r.practicaNombre ?? '',
      sede: (r) => r.consultorioNombre ?? '',
      vigencia: (r) => r.vigenciaDesde,
    },
  });

  // ---------------------------------------------------------------------------------------
  // Paneles
  // ---------------------------------------------------------------------------------------

  protected readonly panel = signal<Panel | null>(null);
  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<CausaContracting | null>(null);
  protected readonly tipoDeAlerta = computed(() => tipoDeAlertaContracting(this.causaAccion()));
  protected readonly intentos = signal(0);

  protected readonly formularioRegla = this.formBuilder.nonNullable.group({
    planId: [''],
    consultorioId: [''],
    servicioId: [''],
    practicaId: [''],
    tipo: [Tipo.PORCENTAJE as TipoDeCobertura],
    valor: [''],
    vigenciaDesde: [''],
    vigenciaHasta: [''],
  });
  protected readonly tipoElegido = signal<TipoDeCobertura>(Tipo.PORCENTAJE);
  protected readonly servicioElegido = signal('');
  protected readonly conValor = computed(
    () => this.tipoElegido() === Tipo.PORCENTAJE || this.tipoElegido() === Tipo.MONTO,
  );

  /** Los servicios salen de las prácticas con arancel: un servicio sin ninguna no tiene a qué cubrir. */
  protected readonly servicios = computed(() => {
    const vistos = new Map<number, string>();
    for (const practica of this.practicas()) {
      if (practica.servicioId !== undefined && !vistos.has(practica.servicioId)) {
        vistos.set(
          practica.servicioId,
          practica.servicioNombre ?? `Servicio ${practica.servicioId}`,
        );
      }
    }
    return [...vistos].map(([id, nombre]) => ({ id, nombre }));
  });
  protected readonly practicasDelServicio = computed(() =>
    this.practicas().filter((p) => String(p.servicioId) === this.servicioElegido()),
  );

  protected readonly simulacion = signal<SimulacionDeReglaResponse | null>(null);
  protected readonly errorSimulacion = signal<string | null>(null);
  private readonly pedidoDeSimulacion = new Subject<ReglaCoberturaRequest | null>();

  protected readonly formularioArancel = this.formBuilder.nonNullable.group({
    arancel: [''],
    practicaId: [''],
    servicioId: [''],
  });
  /**
   * Las prácticas se cargan en Actividades y prácticas → Prácticas (vienen precargadas) y ésta es la
   * pantalla de su precio: "Poner arancel" ofrece las que todavía no tienen (02/12/2026).
   */
  protected readonly practicasDelCatalogo = signal<readonly PracticaDelCatalogo[] | null>(null);
  protected readonly opcionesDePractica = computed<readonly GrupoDeSelector[]>(() => {
    const conArancel = new Set(this.practicas().map((p) => p.practicaId));
    const opciones = (this.practicasDelCatalogo() ?? [])
      .filter((p) => !conArancel.has(p.id))
      .map((p) => ({ valor: String(p.id), etiqueta: p.nombre, claves: p.codigo }));
    return opciones.length > 0 ? [{ etiqueta: 'Prácticas sin arancel', opciones }] : [];
  });
  /** Servicios para la primera vez que una práctica recibe arancel; se piden al necesitarlos. */
  protected readonly todosLosServicios = signal<readonly ServicioDeCoberturas[] | null>(null);
  protected readonly opcionesDeServicio = computed<readonly GrupoDeSelector[]>(() => {
    const usados = this.servicios();
    const idsUsados = new Set(usados.map((s) => s.id));
    const grupos: GrupoDeSelector[] = [];
    if (usados.length > 0) {
      grupos.push({
        etiqueta: 'Los que ya usás',
        opciones: usados.map((s) => ({ valor: String(s.id), etiqueta: s.nombre })),
      });
    }
    const resto = (this.todosLosServicios() ?? []).filter((s) => !idsUsados.has(s.id));
    if (resto.length > 0) {
      grupos.push({
        etiqueta: 'Todos los servicios',
        opciones: resto.map((s) => ({ valor: String(s.id), etiqueta: s.nombre })),
      });
    }
    return grupos;
  });
  protected readonly errorArancel = signal<string | null>(null);

  protected readonly hoy = computed(() => this.diaDeLaSede.hoy());

  constructor() {
    effect(() => {
      this.tenantContext.contextEpoch();
      untracked(() => this.reiniciar());
    });

    this.pedidoDeSimulacion
      .pipe(
        debounceTime(ESPERA_DE_VISTA_PREVIA_MS),
        switchMap((cuerpo) => {
          const financiador = this.financiador()?.id;
          if (cuerpo === null || financiador === undefined) {
            return of(null);
          }
          return this.api.simular(financiador, cuerpo).pipe(
            catchError((error: unknown) => {
              this.errorSimulacion.set(traducirErrorContracting(error, 'regla').mensaje);
              return of(null);
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((resultado) => {
        this.simulacion.set(resultado);
        if (resultado !== null) {
          this.errorSimulacion.set(null);
        }
      });

    this.formularioRegla.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const valores = this.formularioRegla.getRawValue();
      this.tipoElegido.set(valores.tipo);
      if (valores.servicioId !== this.servicioElegido()) {
        this.servicioElegido.set(valores.servicioId);
        this.formularioRegla.controls.practicaId.setValue('', { emitEvent: false });
      }
      this.pedirSimulacion();
    });
  }

  // =======================================================================================
  // Carga
  // =======================================================================================

  private reiniciar(): void {
    this.cerrarPanel();
    this.eleccion.set({ tipo: 'particular' });
    this.obraSocial.setValue(PARTICULAR);
    this.pestana.set('practicas');
    this.estadoReglas.set({ tipo: 'inicial' });
    this.sedeId.set(this.tenantContext.consultorioId());
    this.cargarFinanciadores();
    this.cargarSedes();
    this.cargarPracticas();
    this.practicasDelCatalogo.set(null);
    this.todosLosServicios.set(null);
  }

  protected cargarFinanciadores(): void {
    if (this.tenantContext.organizationId() === null) {
      this.financiadores.set({ tipo: 'sin-contexto' });
      return;
    }
    this.financiadores.set({ tipo: 'cargando' });
    this.api.financiadores().subscribe({
      next: (lista) => this.financiadores.set({ tipo: 'listo', pagina: lista }),
      error: (error: unknown) => this.financiadores.set(this.comoError(error, 'financiador')),
    });
  }

  private cargarSedes(): void {
    const orgId = this.tenantContext.organizationId();
    if (orgId === null) {
      this.sedes.set([]);
      return;
    }
    this.api.sedes(orgId).subscribe((sedes) => this.sedes.set(sedes));
  }

  protected cargarPracticas(): void {
    if (this.tenantContext.organizationId() === null) {
      this.estadoPracticas.set({ tipo: 'sin-contexto' });
      return;
    }
    const eleccion = this.eleccion();
    this.estadoPracticas.set({ tipo: 'cargando' });
    this.api
      .practicas({
        financiadorId: eleccion.tipo === 'obra-social' ? eleccion.financiadorId : null,
        planId: eleccion.tipo === 'obra-social' ? eleccion.planId : null,
        consultorioId: this.sedeId(),
      })
      .subscribe({
        next: (lista) => this.estadoPracticas.set({ tipo: 'listo', pagina: lista }),
        error: (error: unknown) => this.estadoPracticas.set(this.comoError(error, 'practica')),
      });
  }

  protected cargarReglas(): void {
    const financiador = this.financiador()?.id;
    if (financiador === undefined) {
      this.estadoReglas.set({ tipo: 'listo', pagina: [] });
      return;
    }
    this.estadoReglas.set({ tipo: 'cargando' });
    this.api.reglas(financiador).subscribe({
      next: (lista) => this.estadoReglas.set({ tipo: 'listo', pagina: lista }),
      error: (error: unknown) => this.estadoReglas.set(this.comoError(error, 'regla')),
    });
  }

  private comoError(
    error: unknown,
    ambito: AmbitoContracting,
  ): { tipo: 'error'; mensaje: string; faltaContexto: boolean } {
    const traducido = traducirErrorContracting(error, ambito);
    return {
      tipo: 'error',
      mensaje: traducido.mensaje,
      faltaContexto: traducido.causa === 'sin-contexto',
    };
  }

  // =======================================================================================
  // Elección
  // =======================================================================================

  protected elegirParticular(): void {
    this.eleccion.set({ tipo: 'particular' });
    this.estadoReglas.set({ tipo: 'listo', pagina: [] });
    this.cargarPracticas();
  }

  /** Lo elegido en el buscador: la atención particular o una obra social (02/12/2026). */
  protected alElegirObraSocial(valor: string): void {
    if (valor === PARTICULAR) {
      this.elegirParticular();
      return;
    }
    const estado = this.financiadores();
    const elegido =
      estado.tipo === 'listo' ? estado.pagina.find((f) => String(f.id) === valor) : undefined;
    if (elegido) {
      const buscado = this.textoBuscado().trim().toLocaleLowerCase('es');
      const plan = buscado
        ? elegido.planes?.find((p) => (p.nombre ?? '').toLocaleLowerCase('es').includes(buscado))
        : undefined;
      this.elegirFinanciador(elegido, plan?.id);
    }
    this.textoBuscado.set('');
  }

  protected elegirFinanciador(financiador: CoberturaFinanciadorResponse, planId?: number): void {
    const id = financiador.id;
    if (id === undefined) {
      return;
    }
    const plan = planId ?? financiador.planes?.[0]?.id ?? null;
    this.eleccion.set({ tipo: 'obra-social', financiadorId: id, planId: plan });
    this.cargarPracticas();
    this.cargarReglas();
  }

  protected elegirPlan(planId: number | undefined): void {
    const actual = this.eleccion();
    if (actual.tipo !== 'obra-social' || planId === undefined) {
      return;
    }
    this.eleccion.set({ ...actual, planId });
    this.cargarPracticas();
  }

  protected elegirSede(valor: string | null): void {
    const id = valor === null || valor === '' ? null : Number(valor);
    if (id === this.sedeId()) {
      return;
    }
    this.sedeId.set(id);
    this.cargarPracticas();
  }

  protected resumenDe(financiador: CoberturaFinanciadorResponse): string {
    const tipo = etiquetaDeTipo(financiador.tipo);
    const planes = financiador.planes?.length ?? 0;
    const reglas = financiador.reglas ?? 0;
    return (
      `${tipo} · ${planes} ${planes === 1 ? 'plan' : 'planes'} · ` +
      (reglas === 0 ? 'sin reglas' : `${reglas} ${reglas === 1 ? 'regla' : 'reglas'}`)
    );
  }

  // =======================================================================================
  // Presentación
  // =======================================================================================

  protected vigenciaDePractica(practica: CoberturaPracticaResponse): Vigencia | null {
    const regla = practica.regla;
    return regla ? vigenciaDe(regla.vigenciaDesde, regla.vigenciaHasta, this.hoy()) : null;
  }

  protected vigenciaDeRegla(regla: ReglaCoberturaResponse): Vigencia {
    return vigenciaDe(regla.vigenciaDesde, regla.vigenciaHasta, this.hoy());
  }

  protected conCobertura(practica: CoberturaPracticaResponse): boolean {
    return (
      practica.origen === CoberturaPracticaResponseOrigenEnum.REGLA_GENERAL ||
      practica.origen === CoberturaPracticaResponseOrigenEnum.EXCEPCION
    );
  }

  // =======================================================================================
  // Formulario de regla
  // =======================================================================================

  protected abrirRegla(regla: ReglaCoberturaResponse | null): void {
    if (this.financiador() === null) {
      return;
    }
    this.cerrarPanel();
    const servicio = String(regla?.servicioId ?? this.servicios()[0]?.id ?? '');
    this.servicioElegido.set(servicio);
    this.formularioRegla.reset(
      {
        planId: regla?.planId ? String(regla.planId) : '',
        consultorioId: regla?.consultorioId ? String(regla.consultorioId) : '',
        servicioId: servicio,
        practicaId: regla?.practicaId ? String(regla.practicaId) : '',
        tipo: regla?.tipo ?? Tipo.PORCENTAJE,
        valor:
          regla?.valor === null || regla?.valor === undefined
            ? ''
            : regla.tipo === Tipo.MONTO
              ? regla.valor.toFixed(2)
              : String(regla.valor),
        vigenciaDesde: regla?.vigenciaDesde ?? this.hoy(),
        vigenciaHasta: regla?.vigenciaHasta ?? '',
      },
      { emitEvent: false },
    );
    this.tipoElegido.set(regla?.tipo ?? Tipo.PORCENTAJE);
    this.panel.set({ tipo: 'regla', regla });
    this.pedirSimulacion();
    afterNextRender(() => this.enfocar('#regla-plan'), { injector: this.injector });
  }

  /** Arma el pedido, o devuelve el mensaje de lo que falta. */
  private armarRegla(): ReglaCoberturaRequest | string {
    const v = this.formularioRegla.getRawValue();
    if (v.servicioId === '') {
      return 'Elegí el servicio al que se aplica la regla.';
    }
    if (v.vigenciaDesde === '') {
      return 'Falta la fecha "Vigente desde".';
    }
    if (v.vigenciaHasta !== '' && v.vigenciaHasta < v.vigenciaDesde) {
      return '"Vigente hasta" no puede ser anterior a "Vigente desde".';
    }
    const cuerpo: ReglaCoberturaRequest = {
      servicioId: Number(v.servicioId),
      tipo: ReglaCoberturaRequestTipoEnum[v.tipo],
      vigenciaDesde: v.vigenciaDesde,
    };
    if (v.planId !== '') {
      cuerpo.planId = Number(v.planId);
    }
    if (v.consultorioId !== '') {
      cuerpo.consultorioId = Number(v.consultorioId);
    }
    if (v.practicaId !== '') {
      cuerpo.practicaId = Number(v.practicaId);
    }
    if (v.vigenciaHasta !== '') {
      cuerpo.vigenciaHasta = v.vigenciaHasta;
    }
    if (v.tipo === Tipo.PORCENTAJE) {
      const valor = numeroDeclarado(v.valor);
      if (valor === null || valor < 0 || valor > 100) {
        return 'El porcentaje tiene que estar entre 0 y 100.';
      }
      cuerpo.valor = valor;
    }
    if (v.tipo === Tipo.MONTO) {
      const valor = numeroDeclarado(v.valor);
      if (valor === null || valor < 0) {
        return 'El monto tiene que ser 0 o más.';
      }
      cuerpo.valor = valor;
    }
    return cuerpo;
  }

  private pedirSimulacion(): void {
    if (this.panel()?.tipo !== 'regla') {
      return;
    }
    const cuerpo = this.armarRegla();
    if (typeof cuerpo === 'string') {
      this.simulacion.set(null);
      this.errorSimulacion.set(cuerpo);
      this.pedidoDeSimulacion.next(null);
      return;
    }
    this.errorSimulacion.set(null);
    this.pedidoDeSimulacion.next(cuerpo);
  }

  protected guardarRegla(): void {
    const financiador = this.financiador()?.id;
    const panel = this.panel();
    if (financiador === undefined || panel?.tipo !== 'regla' || this.enviando()) {
      return;
    }
    this.intentos.update((n) => n + 1);
    const cuerpo = this.armarRegla();
    if (typeof cuerpo === 'string') {
      this.errorAccion.set(cuerpo);
      this.causaAccion.set('validacion');
      return;
    }
    const existente = panel.regla;
    if (existente?.id !== undefined) {
      cuerpo.expectedVersion = existente.version;
    }
    this.empezarEnvio();
    const pedido =
      existente?.id === undefined
        ? this.api.crearRegla(financiador, cuerpo)
        : this.api.editarRegla(financiador, existente.id, cuerpo);
    pedido.subscribe({
      next: () => {
        this.cerrarPanel();
        this.avisos.exito(existente ? 'Regla guardada' : 'Regla cargada', {
          descripcion: 'Los coseguros de la pestaña Prácticas ya la toman en cuenta.',
        });
        this.pestana.set('reglas');
        this.cargarReglas();
        this.cargarPracticas();
        this.cargarFinanciadores();
      },
      error: (error: unknown) => this.fallar(error, 'regla'),
    });
  }

  // =======================================================================================
  // Arancel de la práctica
  // =======================================================================================

  /** Arancel nuevo: se elige la práctica del catálogo clínico que todavía no tiene. */
  protected abrirNuevoArancel(): void {
    this.abrirArancel({});
    if (this.practicasDelCatalogo() === null) {
      this.api.practicasDelCatalogo().subscribe((lista) => {
        this.practicasDelCatalogo.set(lista);
        afterNextRender(() => this.enfocar('#arancel-practica'), { injector: this.injector });
      });
    }
  }

  protected abrirArancel(practica: CoberturaPracticaResponse): void {
    this.cerrarPanel();
    const primera = practica.arancel === undefined;
    this.formularioArancel.reset({
      arancel: primera ? '' : (practica.arancel ?? 0).toFixed(2),
      practicaId: '',
      servicioId: primera ? String(this.servicios()[0]?.id ?? '') : '',
    });
    if (primera && this.todosLosServicios() === null) {
      this.api.servicios().subscribe((lista) => this.todosLosServicios.set(lista));
    }
    this.panel.set({ tipo: 'arancel', practica });
    const foco = practica.practicaId === undefined ? '#arancel-practica' : '#arancel-importe';
    afterNextRender(() => this.enfocar(foco), { injector: this.injector });
  }

  protected guardarArancel(): void {
    const panel = this.panel();
    if (panel?.tipo !== 'arancel' || this.enviando()) {
      return;
    }
    const practicaId =
      panel.practica.practicaId ?? Number(this.formularioArancel.getRawValue().practicaId);
    if (!(practicaId > 0)) {
      this.errorAccion.set('Elegí la práctica.');
      this.enfocar('#arancel-practica');
      return;
    }
    const importe = numeroDeclarado(this.formularioArancel.getRawValue().arancel);
    if (importe === null || importe < 0) {
      this.errorArancel.set('El arancel tiene que ser 0 o más.');
      this.enfocar('#arancel-importe');
      return;
    }
    const primera = panel.practica.arancel === undefined;
    const servicioId = Number(this.formularioArancel.getRawValue().servicioId);
    if (primera && !(servicioId > 0)) {
      this.errorArancel.set(null);
      this.errorAccion.set('Elegí el servicio al que pertenece la práctica.');
      return;
    }
    this.errorArancel.set(null);
    this.empezarEnvio();
    this.api
      .definirArancel(practicaId, {
        arancel: importe,
        expectedVersion: panel.practica.arancelVersion,
        servicioId: primera ? servicioId : undefined,
      })
      .subscribe({
        next: () => {
          this.cerrarPanel();
          this.avisos.exito('Arancel guardado', {
            descripcion:
              'Los coseguros se recalcularon. Lo ya atendido conserva los valores de ese día.',
          });
          this.cargarPracticas();
        },
        error: (error: unknown) => this.fallar(error, 'practica'),
      });
  }

  // =======================================================================================
  // Paneles
  // =======================================================================================

  protected cerrarPanel(): void {
    this.panel.set(null);
    this.enviando.set(false);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.errorArancel.set(null);
    this.simulacion.set(null);
    this.errorSimulacion.set(null);
    this.intentos.set(0);
  }

  private empezarEnvio(): void {
    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
  }

  private fallar(error: unknown, ambito: AmbitoContracting): void {
    const traducido = traducirErrorContracting(error, ambito);
    this.enviando.set(false);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);
  }

  private enfocar(selector: string): void {
    document.querySelector<HTMLElement>(selector)?.focus();
  }
}
