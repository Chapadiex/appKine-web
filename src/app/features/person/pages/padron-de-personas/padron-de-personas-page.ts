import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { catchError, forkJoin, of, switchMap } from 'rxjs';

import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { CreatePersonaRequest } from '../../../../api/generated/model/create-persona-request';
import { EstadoDeListado } from '../../../../shared/utils/estado-de-listado';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import {
  PERMISO_COBRO_REGISTER,
  PERMISO_PACIENTE_MANAGE,
  PERMISO_PASE_READ,
  PERMISO_HC_DECLARAR,
  PERMISO_HC_READ,
  PERMISO_HC_WRITE,
  PERMISO_TENANT_UPDATE,
} from '../../../../core/models/permisos';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { Router, RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { PersonaPageResponse } from '../../../../api/generated/model/persona-page-response';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { UpdatePersonaRequest } from '../../../../api/generated/model/update-persona-request';
import { FiltroEstadoPersona, PersonApi } from '../../services/person-api';
import { TIPOS_DE_PERSONA, TipoDePersona, filtrosDeTipo } from '../../models/tipo-de-persona';
import { fechaDeNacimientoPosible } from '../../models/fecha-de-nacimiento';
import { CausaPersona, hayQueRecargar, traducirErrorPersona } from '../../models/person-errors';
import {
  TIPOS_DE_DOCUMENTO,
  TipoDeDocumento,
  documentoEnUnaLinea,
  etiquetaDePerfil,
  etiquetaDeTipoDocumento,
  nombreCompleto,
  perfilEnPalabras,
  personaInactiva,
} from '../../models/etiquetas-de-person';
import { textoRequerido } from '../../../../shared/validators/texto-requerido';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { Icono } from '../../../../shared/components/icono/icono';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import {
  CamposDeSort,
  ordenDeServidor,
} from '../../../../shared/components/tabla/orden-de-servidor';
import { BuscarPersonasRequestParams } from '../../../../api/generated/api/personas.serviceInterface';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';

import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { FinanciadorResponse } from '../../../../api/generated/model/financiador-response';
import { CoberturaResponse } from '../../../../api/generated/model/cobertura-response';
import { PlanCoberturaResponse } from '../../../../api/generated/model/plan-cobertura-response';
import { CreateCoberturaRequestTipoEnum } from '../../../../api/generated/model/create-cobertura-request';
import { CoberturasApi } from '../../services/coberturas-api';
import { fechaEnPalabras } from '../../models/etiquetas-de-ficha';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
/** Operacion abierta sobre una fila. Solo una a la vez. */
type TipoAccion = 'editar' | 'activar-perfil';

/**
 * El padron de personas de la organizacion (M07, AKINE-03.01).
 *
 * <p>Es la pantalla que usa el mostrador todo el dia: buscar a alguien, darlo de alta si no
 * esta, corregirle un dato, y —cuando empieza una atencion— convertirlo en paciente.
 *
 * <h2>1. Persona y Paciente no son lo mismo, y la pantalla no deja olvidarlo</h2>
 *
 * <p>Es la decision que sostiene toda la fase (RN-M07-005). En pantalla se traduce en tres cosas
 * concretas, y ninguna es decorativa:
 *
 * <ul>
 *   <li><b>El alta no tiene ninguna casilla "es paciente".</b> No existe en el formulario porque
 *       no existe en el contrato: crear una persona nunca crea un perfil clinico (RF-M07-010).
 *       Convertirla en paciente es una accion aparte, con su propia confirmacion.</li>
 *   <li><b>La columna de perfil dice "Persona" y no "Sin perfil".</b> Alguien que viene a una
 *       clase de pilates es una ficha completa y correcta (RN-M07-006), no una a medio cargar. Un
 *       "pendiente" empujaria a activarle un perfil clinico para "terminarla".</li>
 *   <li><b>Activar el perfil avisa que no crea historia clinica.</b> La HC es M09, de un modulo
 *       que todavia no existe, y la pantalla no puede dar a entender lo contrario.</li>
 * </ul>
 *
 * <h2>2. La busqueda es la pantalla, no un filtro del listado</h2>
 *
 * <p>RN-M07-001 exige busqueda previa a la creacion. Por eso el buscador encabeza el listado, en
 * la misma tarjeta que la tabla y con el contador de resultados al lado (patron de listados de
 * UX-14), y el alta queda arriba a la derecha, en la cabecera: buscar primero, dar de alta
 * despues.
 *
 * <p><b>Y eso es UX, no la regla.</b> La regla la hace cumplir el backend: un alta que coincide en
 * nombre completo o telefono se rechaza con 409 y la lista de candidatos. La pantalla no puede ser
 * la unica defensa —un alta por API entraria sin comprobacion— y por eso no intenta serlo.
 *
 * <h2>3. Los dos rechazos del alta se tratan distinto</h2>
 *
 * <p>Un documento repetido es un <b>invariante duro</b>: no hay nada que confirmar, y lo unico
 * util es llevar al operador a la ficha que ya existe. Un posible duplicado es una
 * <b>advertencia</b>: la pantalla trae las fichas candidatas —con nombre y documento, no ids
 * pelados— y ofrece las dos salidas reales, abrir una o confirmar que es otra persona.
 *
 * <p>Los candidatos se resuelven con una peticion por ficha. Es aceptable porque el caso es raro y
 * la lista es de dos o tres: mostrar "coincide con la persona #47" seria pedirle al operador que
 * memorice numeros.
 *
 * <h2>4. El contexto de trabajo invalida todo</h2>
 *
 * <p>Un cambio de organizacion o de consultorio cierra los paneles abiertos, limpia los filtros y
 * recarga. Un panel de edicion a medio llenar apuntando a una persona de otra organizacion es la
 * fuga de tenant que el aislamiento existe para evitar.
 *
 * <p><b>Leer el padron exige solo contexto de organizacion; mutarlo exige ademas una sede.</b> No
 * es un capricho: el permiso `paciente:manage` se evalua con la sede del contexto aunque la
 * persona pertenezca a la organizacion, porque sin sede el evaluador deja afuera justamente a
 * quien hace este trabajo. La pantalla no lo explica en la interfaz —seria ruido— pero el mensaje
 * de "sin contexto" pide las dos cosas.
 */
type FiltroHistoria = 'TODOS' | 'CON_HISTORIA' | 'SIN_HISTORIA';

/** Los filtros rápidos del padrón (05/12/2026). */
type FiltroRapido = 'TODAS' | 'PACIENTES' | 'CON_HC' | 'SIN_PERFIL';

@Component({
  selector: 'app-padron-de-personas-page',
  imports: [
    CabeceraDePagina,
    AccionesDeFila,
    Alerta,
    Ayuda,
    ColumnaOrdenable,
    Filtros,
    Icono,
    ReactiveFormsModule,
    PermisoDirective,
    ConfirmacionConMotivo,
    EstadoVacio,
    Paginacion,
    PanelLateral,
    RouterLink,
    NgTemplateOutlet,
  ],
  templateUrl: './padron-de-personas-page.html',
  styleUrl: '../../person.css',
})
export class PadronDePersonasPage {
  private readonly api = inject(PersonApi);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly formBuilder = inject(FormBuilder);
  private readonly coberturas = inject(CoberturasApi);
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly contratacion = inject(ContratacionStore);

  /**
   * Obra social o prepaga opcional del alta (04/12/2026). Se piden recién al abrir el bloque: quien
   * no carga cobertura no paga la lectura. `null` = sin pedir todavía; 403 deja la lista vacía.
   */
  protected readonly financiadores = signal<readonly FinanciadorResponse[] | null>(null);
  private pidiendoFinanciadores = false;
  protected readonly planesDelAlta = signal<readonly PlanCoberturaResponse[]>([]);

  protected readonly permisoManage = PERMISO_PACIENTE_MANAGE;

  /**
   * Permiso que gobierna el enlace a la cuenta corriente (AKINE-07.01).
   *
   * <p>Es OTRO permiso que el del padron a proposito: mirar la deuda de alguien no es lo mismo
   * que corregirle el telefono, y quien hace una cosa no necesariamente hace la otra.
   */
  protected readonly permisoCobro = PERMISO_COBRO_REGISTER;
  /** Los pases de la persona (M29) viven en `activity`; aca es solo una URL. */
  protected readonly permisoPase = PERMISO_PASE_READ;

  /** Sin `hc:read` (el ORG_ADMIN por defecto) se informa que tiene historia, sin el enlace. */
  protected puedeVerHistoria(): boolean {
    return this.permisos.tiene(PERMISO_HC_READ);
  }

  /** Abrir una historia exige escribirla, y la pantalla que la abre también la lee. */
  /** DP-47: cargar lo que declara el paciente, sin leer la historia. */
  protected puedeDeclarar(): boolean {
    return this.permisos.tiene(PERMISO_HC_DECLARAR);
  }

  protected puedeAbrirHistoria(): boolean {
    return this.permisos.tiene(PERMISO_HC_READ) && this.permisos.tiene(PERMISO_HC_WRITE);
  }
  private readonly permisos = inject(PermissionsStore);
  private readonly router = inject(Router);

  /** Query param `editar`: abre la edicion de esa persona (lo liga `withComponentInputBinding`). */
  readonly editar = input<string | undefined>(undefined);

  /** El enlace a la suscripción sólo sirve a quien puede cambiar el plan (`tenant:update`). */
  protected puedeCambiarElPlan(): boolean {
    return this.permisos.tiene(PERMISO_TENANT_UPDATE);
  }

  /** Cuantas acciones tiene el menu "⋯" de la fila para quien mira; sin ninguna, no aparece. */
  protected cantidadDeAcciones(persona: PersonaResponse): number {
    const puedeEditar = this.permisos.tiene(PERMISO_PACIENTE_MANAGE) && !personaInactiva(persona);
    const historia =
      (persona.tieneHistoriaClinica && this.puedeVerHistoria()) ||
      (persona.esPaciente && !persona.tieneHistoriaClinica && this.puedeAbrirHistoria()) ||
      (persona.esPaciente && this.puedeDeclarar() && !this.puedeVerHistoria());
    return (
      (historia ? 1 : 0) +
      (puedeEditar ? 1 : 0) +
      (puedeEditar && !persona.esPaciente ? 1 : 0) +
      (this.permisos.tiene(PERMISO_COBRO_REGISTER) ? 1 : 0) +
      (this.permisos.tiene(PERMISO_PASE_READ) ? 1 : 0)
    );
  }
  protected readonly tiposDeDocumento = TIPOS_DE_DOCUMENTO;
  protected readonly documentoEnUnaLinea = documentoEnUnaLinea;
  protected readonly etiquetaDePerfil = etiquetaDePerfil;
  protected readonly etiquetaDeTipoDocumento = etiquetaDeTipoDocumento;
  protected readonly nombreCompleto = nombreCompleto;
  protected readonly perfilEnPalabras = perfilEnPalabras;
  protected readonly personaInactiva = personaInactiva;

  protected readonly estado = signal<EstadoDeListado<PersonaPageResponse>>({ tipo: 'cargando' });

  protected readonly personas = computed<readonly PersonaResponse[]>(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? (actual.pagina.content ?? []) : [];
  });

  protected readonly totalPaginas = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? (actual.pagina.totalPages ?? 0) : 0;
  });

  protected readonly totalPersonas = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? (actual.pagina.totalElements ?? 0) : 0;
  });

  protected readonly mensajeError = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' ? actual.mensaje : null;
  });

  protected readonly faltaContexto = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'error' && actual.faltaContexto;
  });

  protected readonly cargando = computed(() => this.estado().tipo === 'cargando');

  protected readonly texto = signal('');
  protected readonly filtroEstado = signal<FiltroEstadoPersona>('ACTIVO');
  /** Pacientes de kinesiología, de actividades o las dos cosas: perfil y actividad en el backend. */
  protected readonly filtroTipo = signal<TipoDePersona>('TODAS');
  protected readonly tiposDePersona = TIPOS_DE_PERSONA;

  /** Con historia clinica (21/11/2026): un interruptor a la vista, con su conteo. */
  protected readonly filtroHistoria = signal<FiltroHistoria>('TODOS');
  private readonly conteoHistoria = signal<{ con: number; sin: number } | null>(null);
  protected readonly cantidadConHistoria = computed(() => this.conteoHistoria()?.con ?? null);

  /** Cuantos filtros del embudo estan fuera de su valor por defecto: el boton los cuenta. */
  protected readonly filtrosAvanzadosActivos = computed(
    () => Number(this.filtroEstado() !== 'ACTIVO') + Number(this.filtroTipo() !== 'TODAS'),
  );
  /** Hay algo elegido: busqueda o filtros del embudo. Separa "no hay nadie" de "no coincide". */
  protected readonly hayFiltros = computed(
    () =>
      this.texto().trim() !== '' ||
      this.filtrosAvanzadosActivos() > 0 ||
      this.filtroHistoria() !== 'TODOS',
  );

  protected readonly pagina = signal(0);

  /** Filas por pagina: viaja como `size` y el usuario la cambia desde el pie (UX-14). */
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);

  /** Orden de la tabla, pedido al servidor: cambiarlo vuelve a la primera pagina (DP-45). */
  protected readonly orden = ordenDeServidor<CamposDeSort<BuscarPersonasRequestParams['sort']>>(
    () => {
      this.pagina.set(0);
      this.cargar();
    },
  );

  /** Fila y operacion abiertas, o `null`. Solo una a la vez. */
  protected readonly panel = signal<{ readonly id: number; readonly tipo: TipoAccion } | null>(
    null,
  );

  /**
   * La persona del panel abierto. El panel lateral vive fuera de la tabla (refactor UX/UI del
   * 28/10/2026), asi que la busca en la pagina en vez de recibirla del `@for` de la fila.
   */
  protected readonly personaEnPanel = computed(() => {
    const panel = this.panel();
    return panel === null
      ? null
      : (this.personas().find((persona) => persona.id === panel.id) ?? null);
  });

  protected readonly altaAbierta = signal(false);

  /** Persona tal como la devolvio el backend, para el panel abierto. Base de comparacion. */
  private readonly original = signal<PersonaResponse | null>(null);

  protected readonly enviando = signal(false);

  /**
   * Tope de pacientes del plan ya alcanzado (05/12/2026): todo alta queda como paciente, así que con
   * el plan lleno no se deja dar de alta. `null` = hay lugar, sin tope o no se pudo leer (el
   * servidor rechaza igual con 409 `plan-limit-exceeded`).
   */
  protected readonly topeDePacientes = signal<{
    readonly tope: number;
    readonly uso: number;
  } | null>(null);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<CausaPersona | null>(null);

  protected readonly hayQueRecargar = computed(() => hayQueRecargar(this.causaAccion()));

  /**
   * Fichas que coinciden con el alta rechazada.
   *
   * <p>Vacio salvo despues de un 409 `persona-posible-duplicado`. Son fichas completas y no ids:
   * ver el javadoc de la clase.
   */
  protected readonly candidatos = signal<readonly PersonaResponse[]>([]);

  /** Ficha que ya tiene el documento del alta rechazada, o `null`. */
  protected readonly duenioDelDocumento = signal<PersonaResponse | null>(null);

  protected readonly formularioAlta = this.formBuilder.nonNullable.group(
    {
      // Solo apellido y nombre son obligatorios: el documento es opcional a proposito, porque una
      // persona sin DNI es un caso real y exigirlo obligaria al mostrador a inventar uno.
      apellido: ['', [textoRequerido]],
      nombre: ['', [textoRequerido]],
      // DNI por defecto: es el caso de casi todo el padron. Sin numero, el tipo no viaja.
      tipoDocumento: ['DNI'],
      numeroDocumento: [''],
      fechaNacimiento: ['', [fechaDeNacimientoPosible]],
      email: ['', [Validators.email]],
      telefono: [''],
      notas: [''],
    },
    { validators: documentoCompleto },
  );

  /**
   * Obra social del alta y de la edición (05/12/2026): un grupo propio, compartido por los dos paneles
   * (nunca están abiertos a la vez), así el bloque de la plantilla es uno solo.
   */
  protected readonly formularioCobertura = this.formBuilder.nonNullable.group({
    financiadorId: [''],
    planId: [''],
    numeroAfiliado: [''],
    vigenciaDesde: [''],
    vigenciaHasta: [''],
  });

  /** Coberturas activas de la persona en edición; `null` mientras se leen. */
  protected readonly coberturasActuales = signal<readonly CoberturaResponse[] | null>(null);

  /**
   * La cobertura que se edita en el panel (05/12/2026): la principal, o la primera vigente. Afiliado
   * y fechas se cambian acá; cambiar de obra social o de plan sigue en Coberturas.
   */
  protected readonly coberturaEditable = computed(() => {
    const lista = this.coberturasActuales() ?? [];
    return lista.find((c) => c.principal) ?? lista[0] ?? null;
  });
  protected readonly otrasCoberturasActuales = computed(() =>
    (this.coberturasActuales() ?? []).filter((c) => c !== this.coberturaEditable()),
  );
  protected readonly formularioCoberturaActual = this.formBuilder.nonNullable.group({
    numeroAfiliado: [''],
    vigenciaDesde: [''],
    vigenciaHasta: [''],
  });

  /** "Vigente desde el 15/08/2026, hasta el 31/12/2026" o "…, sin fecha de fin". */
  protected vigenciaEnPalabras(c: CoberturaResponse): string {
    const zona = this.diaDeLaSede.zona();
    const desde = c.vigenciaDesde ? `desde el ${fechaEnPalabras(c.vigenciaDesde, zona)}` : '';
    const hasta = c.vigenciaHasta
      ? `hasta el ${fechaEnPalabras(c.vigenciaHasta, zona)}`
      : 'sin fecha de fin';
    return ['Vigente', desde, hasta]
      .filter(Boolean)
      .join(' ')
      .replace(' hasta', ', hasta')
      .replace(' sin', ', sin');
  }

  /** El fin no puede ser anterior al inicio; se avisa en el campo y no se envía. */
  protected fechasInvertidas(grupo: 'nueva' | 'actual'): boolean {
    const v =
      grupo === 'nueva'
        ? this.formularioCobertura.getRawValue()
        : this.formularioCoberturaActual.getRawValue();
    return v.vigenciaDesde !== '' && v.vigenciaHasta !== '' && v.vigenciaHasta < v.vigenciaDesde;
  }

  protected readonly formularioEdicion = this.formBuilder.nonNullable.group(
    {
      apellido: [''],
      nombre: [''],
      tipoDocumento: [''],
      numeroDocumento: [''],
      fechaNacimiento: ['', [fechaDeNacimientoPosible]],
      email: ['', [Validators.email]],
      telefono: [''],
      notas: [''],
    },
    { validators: documentoCompleto },
  );

  constructor() {
    effect(() => {
      // Dependencia explicita del contexto: cambiar de organizacion o de sede invalida todo lo
      // que hay abierto y todo lo que hay listado.
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.reiniciar();
        this.cargar();
      });
    });
    // "Completar" y "Editar datos" de la ficha llegan con ?editar=<id> (05/12/2026): se abre el
    // panel de edicion de esa persona y el parametro se saca de la URL.
    effect(() => {
      const id = Number(this.editar());
      if (!id) {
        return;
      }
      untracked(() => {
        // Si no se puede leer (otra organizacion, dada de baja) no se abre nada: el padron queda igual.
        this.api
          .ver(id)
          .pipe(catchError(() => of(null)))
          .subscribe((persona) => {
            if (persona) {
              this.abrirEdicion(persona);
            }
          });
        this.router.navigate([], {
          queryParams: { editar: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
  }

  // -------------------------------------------------------------------------------------
  // Busqueda
  // -------------------------------------------------------------------------------------

  protected buscar(texto: string): void {
    this.texto.set(texto);
    this.pagina.set(0);
    this.cargar();
  }

  protected cambiarEstado(valor: string): void {
    this.filtroEstado.set(valor as FiltroEstadoPersona);
    this.pagina.set(0);
    this.cargar();
  }

  protected cambiarTipo(valor: string): void {
    this.filtroTipo.set(valor as TipoDePersona);
    this.pagina.set(0);
    this.cargar();
  }

  protected readonly filtrosRapidos: readonly { clave: FiltroRapido; etiqueta: string }[] = [
    { clave: 'TODAS', etiqueta: 'Todas' },
    { clave: 'PACIENTES', etiqueta: 'Pacientes' },
    { clave: 'CON_HC', etiqueta: 'Con HC' },
    { clave: 'SIN_PERFIL', etiqueta: 'No son pacientes' },
  ];

  /** El filtro rápido que coincide con los filtros elegidos, o `null` si es otra combinación. */
  protected readonly filtroRapido = computed<FiltroRapido | null>(() => {
    const tipo = this.filtroTipo();
    const historia = this.filtroHistoria();
    if (historia === 'CON_HISTORIA') {
      return tipo === 'TODAS' ? 'CON_HC' : null;
    }
    if (historia !== 'TODOS') {
      return null;
    }
    return tipo === 'TODAS' || tipo === 'PACIENTES' || tipo === 'SIN_PERFIL' ? tipo : null;
  });

  protected elegirRapido(clave: FiltroRapido): void {
    this.filtroTipo.set(clave === 'PACIENTES' || clave === 'SIN_PERFIL' ? clave : 'TODAS');
    this.filtroHistoria.set(clave === 'CON_HC' ? 'CON_HISTORIA' : 'TODOS');
    this.pagina.set(0);
    this.cargar();
  }

  /** Perfil, historia y baja en una sola marca para la columna "Situación". */
  protected situacionDe(persona: PersonaResponse): { texto: string; tono: string } {
    if (personaInactiva(persona)) {
      return { texto: 'Dada de baja', tono: 'revocada' };
    }
    if (!persona.esPaciente) {
      return { texto: 'No es paciente', tono: 'neutra' };
    }
    return persona.tieneHistoriaClinica
      ? { texto: 'Paciente · con HC', tono: 'activa' }
      : { texto: 'Paciente · sin HC', tono: 'neutra' };
  }

  /** Toda la fila abre la ficha, salvo que el clic haya sido en un enlace, botón o menú. */
  protected abrirFicha(persona: PersonaResponse, evento: MouseEvent): void {
    const destino = evento.target as HTMLElement | null;
    if (
      persona.id === undefined ||
      destino?.closest('a, button, input, select, app-acciones-de-fila')
    ) {
      return;
    }
    this.router.navigate(['/pacientes', persona.id]);
  }

  protected elegirHistoria(valor: string): void {
    this.filtroHistoria.set(valor as FiltroHistoria);
    this.pagina.set(0);
    this.cargar();
  }

  /** Vuelve la busqueda y los filtros del embudo a su valor por defecto. */
  protected limpiarFiltros(): void {
    this.texto.set('');
    this.filtroEstado.set('ACTIVO');
    this.filtroTipo.set('TODAS');
    this.filtroHistoria.set('TODOS');
    this.pagina.set(0);
    this.cargar();
  }

  protected cambiarPorPagina(cantidad: number): void {
    this.porPagina.set(cantidad);
    this.pagina.set(0);
    this.cargar();
  }

  protected irAPagina(numero: number): void {
    this.pagina.set(numero);
    this.cargar();
  }

  protected cargar(): void {
    this.estado.set({ tipo: 'cargando' });
    this.cargarConteoHistoria();
    this.api
      .buscar({
        texto: this.texto(),
        estado: this.filtroEstado(),
        ...filtrosDeTipo(this.filtroTipo()),
        historia: this.filtroHistoria(),
        pagina: this.pagina(),
        tamano: this.porPagina(),
        sort: this.orden.sort(),
      })
      .subscribe({
        next: (pagina) => this.estado.set({ tipo: 'listo', pagina }),
        error: (error: unknown) => {
          const traducido = traducirErrorPersona(error);
          this.estado.set({
            tipo: 'error',
            mensaje: traducido.mensaje,
            faltaContexto: traducido.causa === 'sin-contexto',
          });
        },
      });
  }

  /**
   * Los dos conteos del filtro de historia, con la misma busqueda y los mismos filtros del embudo.
   * Dos pedidos de una fila: el backend devuelve el total y no hace falta traer personas.
   */
  private cargarConteoHistoria(): void {
    const base = {
      texto: this.texto(),
      estado: this.filtroEstado(),
      ...filtrosDeTipo(this.filtroTipo()),
      pagina: 0,
      tamano: 1,
    };
    forkJoin({
      con: this.api.buscar({ ...base, historia: 'CON_HISTORIA' }),
      sin: this.api.buscar({ ...base, historia: 'SIN_HISTORIA' }),
    })
      .pipe(catchError(() => of(null)))
      .subscribe((r) =>
        this.conteoHistoria.set(
          r ? { con: r.con.totalElements ?? 0, sin: r.sin.totalElements ?? 0 } : null,
        ),
      );
  }

  /** Iniciales para el avatar de la fila. */
  protected iniciales(persona: PersonaResponse): string {
    return (
      ((persona.apellido?.trim()[0] ?? '') + (persona.nombre?.trim()[0] ?? '')).toUpperCase() || '?'
    );
  }

  // -------------------------------------------------------------------------------------
  // Alta
  // -------------------------------------------------------------------------------------

  protected abrirAlta(): void {
    this.cerrarPaneles();
    this.formularioAlta.reset();
    this.reiniciarCobertura();
    this.altaAbierta.set(true);
    this.verificarTopeDePacientes();
    // El bloque de obra social sale abierto (05/12/2026): se piden los financiadores al abrir el alta.
    this.alAbrirCobertura(true);
  }

  /** Cuenta los pacientes activos contra el tope del plan; sin tope no pide nada. */
  private verificarTopeDePacientes(): void {
    this.topeDePacientes.set(null);
    const tope = this.contratacion.contratacion()?.maxPacientes;
    if (tope === undefined || tope === null) {
      return;
    }
    this.api
      .buscar({ estado: 'ACTIVO', perfil: 'CON_PERFIL', pagina: 0, tamano: 1 })
      .pipe(catchError(() => of(null)))
      .subscribe((pagina) => {
        const uso = pagina?.totalElements;
        this.topeDePacientes.set(uso !== undefined && uso >= tope ? { tope, uso } : null);
      });
  }

  protected cerrarAlta(): void {
    this.altaAbierta.set(false);
    this.limpiarAvisos();
  }

  /**
   * Envia el alta.
   *
   * <p>`confirmando` en `true` es el reenvio despues de que el operador mirara los candidatos y
   * declarara que es otra persona. Es la traduccion por interfaz de "hice la busqueda previa".
   */
  protected enviarAlta(confirmando = false): void {
    if (this.topeDePacientes() !== null) {
      return;
    }
    if (this.formularioAlta.invalid) {
      this.formularioAlta.markAllAsTouched();
      return;
    }

    const valores = this.formularioAlta.getRawValue();
    const cuerpo: CreatePersonaRequest = {
      apellido: valores.apellido.trim(),
      nombre: valores.nombre.trim(),
      // Tipo y numero viajan juntos o no viajan: el backend rechaza el par incompleto, y
      // mandarlo a medias seria un 400 que el operador no puede interpretar.
      tipoDocumento: this.tipoDocumentoDe(
        valores.tipoDocumento,
        valores.numeroDocumento,
      ) as CreatePersonaRequest['tipoDocumento'],
      numeroDocumento: vacioEsUndefined(valores.numeroDocumento),
      fechaNacimiento: vacioEsUndefined(valores.fechaNacimiento),
      email: vacioEsUndefined(valores.email),
      telefono: vacioEsUndefined(valores.telefono),
      notas: vacioEsUndefined(valores.notas),
      confirmaPosibleDuplicado: confirmando ? true : undefined,
    };

    this.enviando.set(true);
    this.limpiarAvisos();

    const cobertura = this.coberturaElegida();
    if (cobertura === 'falta-plan') {
      this.enviando.set(false);
      return;
    }

    this.api.crear(cuerpo).subscribe({
      next: (creada) => {
        if (creada.id === undefined) {
          this.altaTerminada();
          return;
        }
        if (cobertura === null) {
          this.activarAlDarDeAlta(creada);
          return;
        }
        this.cargarCobertura(creada, cobertura, true, 'alta');
      },
      error: (error: unknown) => this.fallo(error),
    });
  }

  /**
   * Con obra social: la cobertura es del paciente, así que primero se activa el perfil y después se
   * agrega la cobertura, vigente desde hoy y principal. La persona ya quedó creada: si este paso
   * falla no se deshace, se avisa y la cobertura se carga desde su ficha.
   */
  /**
   * Todo alta queda como paciente (05/12/2026, pedido del usuario): se crea la persona y se le activa
   * el perfil en seguida. Si la activación falla la persona queda creada y se activa desde su fila.
   */
  private activarAlDarDeAlta(creada: PersonaResponse): void {
    this.api.activarPerfil(creada.id as number, 'Alta de paciente').subscribe({
      next: () => {
        this.altaTerminada();
        this.avisos.exito('Paciente registrado', {
          descripcion: `${nombreCompleto(creada)} ya es paciente. No se le crea historia clínica.`,
        });
      },
      error: (error: unknown) => {
        this.altaTerminada();
        // El motivo real (p. ej. el tope de pacientes del plan) y no un texto genérico.
        this.avisos.advertencia('La persona quedó registrada, pero no como paciente', {
          descripcion: traducirErrorPersona(error).mensaje,
        });
      },
    });
  }

  /** Plan y afiliado elegidos en el bloque de obra social, `null` si no eligió, o si falta el plan. */
  private coberturaElegida():
    { planId: number; afiliado: string; desde: string; hasta: string } | null | 'falta-plan' {
    const v = this.formularioCobertura.getRawValue();
    if (v.financiadorId === '') {
      return null;
    }
    if (v.planId === '') {
      this.formularioCobertura.controls.planId.markAsTouched();
      return 'falta-plan';
    }
    if (this.fechasInvertidas('nueva')) {
      return 'falta-plan';
    }
    return {
      planId: Number(v.planId),
      afiliado: v.numeroAfiliado.trim(),
      desde: v.vigenciaDesde || this.diaDeLaSede.hoy(),
      hasta: v.vigenciaHasta,
    };
  }

  private reiniciarCobertura(): void {
    this.formularioCobertura.reset({ vigenciaDesde: this.diaDeLaSede.hoy() });
    this.formularioCoberturaActual.reset();
    this.planesDelAlta.set([]);
    this.alAbrirCobertura(true);
  }

  /**
   * La cobertura es del paciente: si la persona no lo es, primero se activa el perfil y después se
   * agrega la cobertura, vigente desde hoy y principal. La persona ya quedó guardada: si este paso
   * falla no se deshace, se avisa y la cobertura se carga desde su ficha.
   */
  private cargarCobertura(
    persona: PersonaResponse,
    elegida: { planId: number; afiliado: string; desde: string; hasta: string },
    activar: boolean,
    origen: 'alta' | 'edicion',
  ): void {
    const id = persona.id as number;
    const perfil = activar
      ? this.api.activarPerfil(id, 'Alta con obra social o prepaga')
      : of(persona);
    perfil
      .pipe(
        switchMap(() =>
          this.coberturas.agregar(id, {
            tipo: CreateCoberturaRequestTipoEnum.FINANCIADA,
            planId: elegida.planId,
            numeroAfiliado: elegida.afiliado === '' ? undefined : elegida.afiliado,
            principal: true,
            vigenciaDesde: elegida.desde,
            vigenciaHasta: elegida.hasta === '' ? undefined : elegida.hasta,
          }),
        ),
      )
      .subscribe({
        next: () => {
          this.altaTerminada();
          this.avisos.exito(
            origen === 'alta' ? 'Paciente registrado con su obra social' : 'Cambios guardados',
            { descripcion: `${nombreCompleto(persona)} es paciente y tiene la cobertura cargada.` },
          );
        },
        error: (error: unknown) => {
          this.altaTerminada();
          this.avisos.advertencia(
            origen === 'alta'
              ? 'La persona quedó registrada, pero no su obra social'
              : 'Los datos se guardaron, pero no la obra social',
            { descripcion: traducirErrorPersona(error).mensaje },
          );
        },
      });
  }

  /** Afiliado y fechas de la cobertura que ya tenía, después de guardar los datos de la persona. */
  private guardarCoberturaActual(persona: PersonaResponse, cobertura: CoberturaResponse): void {
    const v = this.formularioCoberturaActual.getRawValue();
    this.coberturas
      .editar(persona.id as number, cobertura.id as number, {
        expectedVersion: cobertura.version ?? 0,
        numeroAfiliado: v.numeroAfiliado.trim() || undefined,
        vigenciaDesde: v.vigenciaDesde || undefined,
        vigenciaHasta: v.vigenciaHasta || undefined,
      })
      .subscribe({
        next: () => {
          this.altaTerminada();
          this.avisos.exito('Cambios guardados', {
            descripcion: `${nombreCompleto(persona)}: datos y obra social actualizados.`,
          });
        },
        error: (error: unknown) => {
          this.altaTerminada();
          this.avisos.advertencia('Los datos se guardaron, pero no la obra social', {
            descripcion: traducirErrorPersona(error).mensaje,
          });
        },
      });
  }

  private altaTerminada(): void {
    this.enviando.set(false);
    this.altaAbierta.set(false);
    this.cerrarPaneles();
    this.cargar();
  }

  /** Abre el bloque de obra social: la primera vez pide los financiadores activos. */
  protected alAbrirCobertura(abierto: boolean): void {
    if (!abierto || this.financiadores() !== null || this.pidiendoFinanciadores) {
      return;
    }
    this.pidiendoFinanciadores = true;
    this.coberturas
      .financiadores()
      .pipe(catchError(() => of([] as FinanciadorResponse[])))
      .subscribe((lista) => {
        this.pidiendoFinanciadores = false;
        this.financiadores.set(lista);
      });
  }

  protected alElegirFinanciador(valor: string): void {
    this.formularioCobertura.patchValue({ financiadorId: valor, planId: '' });
    this.planesDelAlta.set([]);
    if (valor === '') {
      return;
    }
    this.coberturas
      .planes(Number(valor), this.diaDeLaSede.hoy())
      .pipe(catchError(() => of([] as PlanCoberturaResponse[])))
      .subscribe((planes) => {
        this.planesDelAlta.set(planes);
        if (planes.length === 1 && planes[0].id !== undefined) {
          this.formularioCobertura.patchValue({ planId: String(planes[0].id) });
        }
      });
  }

  protected faltaPlanDelAlta(): boolean {
    const c = this.formularioCobertura.controls;
    return c.financiadorId.value !== '' && c.planId.value === '' && c.planId.touched;
  }

  // -------------------------------------------------------------------------------------
  // Edicion
  // -------------------------------------------------------------------------------------

  protected abrirEdicion(persona: PersonaResponse): void {
    const id = persona.id;
    if (id === undefined) {
      return;
    }

    this.cerrarPaneles();
    this.original.set(persona);
    this.formularioEdicion.reset({
      apellido: persona.apellido,
      nombre: persona.nombre,
      tipoDocumento: persona.tipoDocumento ?? '',
      numeroDocumento: persona.numeroDocumento ?? '',
      fechaNacimiento: persona.fechaNacimiento ?? '',
      email: persona.email ?? '',
      telefono: persona.telefono ?? '',
      notas: persona.notas ?? '',
    });
    this.reiniciarCobertura();
    this.coberturasActuales.set(persona.esPaciente ? null : []);
    if (persona.esPaciente) {
      this.coberturas
        .listar(id, 'ACTIVA', this.diaDeLaSede.hoy())
        .pipe(catchError(() => of([] as CoberturaResponse[])))
        .subscribe((lista) => {
          this.coberturasActuales.set(lista);
          const editable = this.coberturaEditable();
          if (editable) {
            this.formularioCoberturaActual.reset({
              numeroAfiliado: editable.numeroAfiliado ?? '',
              vigenciaDesde: editable.vigenciaDesde ?? '',
              vigenciaHasta: editable.vigenciaHasta ?? '',
            });
          }
        });
    }
    this.panel.set({ id, tipo: 'editar' });
  }

  protected enviarEdicion(): void {
    const original = this.original();
    // El id viene opcional del generado -asi los declara el contrato- y sin el no hay a quien
    // editar. Mismo tratamiento que en ofertas: se corta, no se fuerza con un '!'.
    if (original === null || original.id === undefined) {
      return;
    }
    if (this.formularioEdicion.invalid) {
      this.formularioEdicion.markAllAsTouched();
      return;
    }

    const valores = this.formularioEdicion.getRawValue();
    const cuerpo: UpdatePersonaRequest = {
      apellido: valores.apellido.trim(),
      nombre: valores.nombre.trim(),
      tipoDocumento: this.tipoDocumentoDe(
        valores.tipoDocumento,
        valores.numeroDocumento,
      ) as UpdatePersonaRequest['tipoDocumento'],
      numeroDocumento: vacioEsUndefined(valores.numeroDocumento),
      fechaNacimiento: vacioEsUndefined(valores.fechaNacimiento),
      email: vacioEsUndefined(valores.email),
      telefono: vacioEsUndefined(valores.telefono),
      notas: vacioEsUndefined(valores.notas),
      // La version es obligatoria en el contrato y opcional en el generado: sin ella el backend
      // no puede detectar la edicion concurrente. Ausente se manda 0, que produce el 409 en vez
      // de pisar el cambio ajeno en silencio.
      expectedVersion: original.version ?? 0,
    };

    this.enviando.set(true);
    this.limpiarAvisos();

    const cobertura = (this.coberturasActuales()?.length ?? 0) > 0 ? null : this.coberturaElegida();
    if (cobertura === 'falta-plan' || this.fechasInvertidas('actual')) {
      this.enviando.set(false);
      return;
    }

    this.api.editar(original.id, cuerpo).subscribe({
      next: (actualizada) => {
        const editable = this.coberturaEditable();
        if (editable?.id !== undefined && this.formularioCoberturaActual.dirty) {
          this.guardarCoberturaActual(actualizada, editable);
          return;
        }
        if (cobertura !== null) {
          this.cargarCobertura(actualizada, cobertura, !original.esPaciente, 'edicion');
          return;
        }
        this.enviando.set(false);
        this.cerrarPaneles();
        this.avisos.exito('Cambios guardados', { descripcion: nombreCompleto(actualizada) });
        this.cargar();
      },
      error: (error: unknown) => this.fallo(error),
    });
  }

  // -------------------------------------------------------------------------------------
  // Perfil clinico
  // -------------------------------------------------------------------------------------

  protected abrirActivacion(persona: PersonaResponse): void {
    const id = persona.id;
    if (id === undefined) {
      return;
    }

    this.cerrarPaneles();
    this.original.set(persona);
    this.panel.set({ id, tipo: 'activar-perfil' });
  }

  /**
   * Activa el perfil clinico.
   *
   * <p>Es idempotente del lado del servidor: activar dos veces devuelve el perfil que ya existia,
   * con 200. Por eso la pantalla no tiene ninguna rama para "ya era paciente" — no hay error que
   * mostrar, y el mensaje de exito sirve para los dos casos.
   */
  protected confirmarActivacion(motivo: string): void {
    const persona = this.original();
    if (persona === null || persona.id === undefined) {
      return;
    }

    this.enviando.set(true);
    this.limpiarAvisos();

    this.api.activarPerfil(persona.id, motivo.trim()).subscribe({
      next: (actualizada) => {
        this.enviando.set(false);
        this.cerrarPaneles();
        this.avisos.exito(`${nombreCompleto(actualizada)} ya es paciente`, {
          descripcion: 'No se le crea historia clínica: eso se maneja en el módulo clínico.',
        });
        this.cargar();
      },
      error: (error: unknown) => this.fallo(error),
    });
  }

  // -------------------------------------------------------------------------------------
  // Paneles y avisos
  // -------------------------------------------------------------------------------------

  protected cerrarPaneles(): void {
    this.panel.set(null);
    this.altaAbierta.set(false);
    this.original.set(null);
    this.limpiarAvisos();
  }

  /** `true` cuando el campo del alta ya fue tocado y sigue invalido. */
  protected mostrarErrorAlta(campo: string): boolean {
    const control = this.formularioAlta.get(campo);
    return control !== null && control.invalid && (control.touched || control.dirty);
  }

  /**
   * `true` cuando hay numero de documento sin tipo y el numero ya se toco. El error es del grupo
   * —depende de dos campos— y se muestra junto al selector, que es lo que falta completar.
   */
  protected faltaTipoDeDocumento(formulario: FormGroup): boolean {
    const numero = formulario.get('numeroDocumento');
    return (
      formulario.hasError('tipoDocumentoFaltante') &&
      numero !== null &&
      (numero.touched || numero.dirty)
    );
  }

  protected mostrarErrorEdicion(campo: string): boolean {
    const control = this.formularioEdicion.get(campo);
    return control !== null && control.invalid && (control.touched || control.dirty);
  }

  /** Cierra el aviso de duplicados y deja el formulario de alta como estaba, para corregirlo. */
  protected descartarCandidatos(): void {
    this.candidatos.set([]);
    this.duenioDelDocumento.set(null);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
  }

  private limpiarAvisos(): void {
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.candidatos.set([]);
    this.duenioDelDocumento.set(null);
  }

  /**
   * Traduce el error y, cuando el rechazo trae fichas involucradas, las resuelve.
   *
   * <p>Las fichas se piden de a una y los fallos se descartan: si una no resuelve —porque la
   * dieron de baja entre medio—, el aviso se muestra igual con las que si. Perder el aviso entero
   * por una ficha que no carga seria peor que mostrarlo incompleto.
   */
  private fallo(error: unknown): void {
    this.enviando.set(false);
    const traducido = traducirErrorPersona(error);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);

    if (traducido.causa === 'posible-duplicado' && traducido.candidatos.length > 0) {
      forkJoin(
        traducido.candidatos.map((id) => this.api.ver(id).pipe(catchError(() => of(null)))),
      ).subscribe((fichas) => {
        this.candidatos.set(fichas.filter((ficha): ficha is PersonaResponse => ficha !== null));
      });
      return;
    }

    if (traducido.causa === 'documento-en-uso' && traducido.personaExistenteId !== null) {
      this.api
        .ver(traducido.personaExistenteId)
        .pipe(catchError(() => of(null)))
        .subscribe((ficha) => this.duenioDelDocumento.set(ficha));
    }
  }

  private reiniciar(): void {
    this.cerrarPaneles();
    this.texto.set('');
    this.filtroEstado.set('ACTIVO');
    this.filtroTipo.set('TODAS');
    this.filtroHistoria.set('TODOS');
    this.pagina.set(0);
    this.porPagina.set(FILAS_POR_PAGINA_INICIAL);
    this.orden.reiniciar();
  }

  /**
   * El tipo de documento solo viaja si viene con un numero.
   *
   * <p>El par es indivisible —lo verifica el backend y tambien la base— y mandar un tipo sin
   * numero produciria un 400 que en pantalla se lee como un error inexplicable.
   *
   * <p>Devuelve {@link TipoDeDocumento} y no el enum del generado, aunque los tres conjuntos de
   * valores sean identicos: el generador emite <b>un enum por DTO</b> —uno para el alta y otro
   * para la edicion— y son tipos distintos aunque digan lo mismo. Devolver el de uno obligaria a
   * castear en el otro, asi que el cast se hace una sola vez, en cada armado de cuerpo, con el
   * tipo que ese cuerpo declara.
   */
  private tipoDocumentoDe(tipo: string, numero: string): TipoDeDocumento | undefined {
    if (tipo === '' || numero.trim() === '') {
      return undefined;
    }
    return tipo as TipoDeDocumento;
  }
}

/**
 * Un numero sin tipo no se puede mandar: `tipoDocumentoDe` omitia el tipo, el numero viajaba solo
 * y el backend lo informaba como "documento ya registrado", mandando a buscar en el padron una
 * ficha que no existia.
 */
function documentoCompleto(grupo: AbstractControl): ValidationErrors | null {
  const tipo: unknown = grupo.get('tipoDocumento')?.value;
  const numero: unknown = grupo.get('numeroDocumento')?.value;
  return typeof numero === 'string' && numero.trim() !== '' && !tipo
    ? { tipoDocumentoFaltante: true }
    : null;
}

/** `''` significa "no lo mandes", no "mandalo vacio". Es la diferencia entre omitir y borrar. */
function vacioEsUndefined(valor: string): string | undefined {
  const limpio = valor.trim();
  return limpio === '' ? undefined : limpio;
}
