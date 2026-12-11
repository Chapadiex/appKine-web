import { DatePipe } from '@angular/common';
import { Component, ElementRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable } from 'rxjs';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';

import { AssignGrantRequest } from '../../../../api/generated/model/assign-grant-request';
import { ChangeMembershipRequest } from '../../../../api/generated/model/change-membership-request';
import { ColaboradoresService } from '../../../../api/generated/api/colaboradores.service';
import { EstadoDeListado, vistaDeListado } from '../../../../shared/utils/estado-de-listado';
import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { MembershipGrantResponse } from '../../../../api/generated/model/membership-grant-response';
import { MembershipPageResponse } from '../../../../api/generated/model/membership-page-response';
import { MembershipResponse } from '../../../../api/generated/model/membership-response';
import { PERMISO_COLABORADOR_MANAGE } from '../../../../core/models/permisos';
import {
  FILAS_POR_PAGINA_INICIAL,
  Paginacion,
} from '../../../../shared/components/paginacion/paginacion';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { ETIQUETA_DE_ESTADO, ROLES_DE_VINCULO, etiquetaDeRol } from '../../models/roles';
import { ImpactoDeDesvinculacion, resumenDeImpacto } from '../../models/impacto-de-desvinculacion';
import { SedesDelContexto } from '../../services/sedes-del-contexto';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { traducirErrorColaborador, traducirErrorGrant } from '../../models/colaborador-errors';
import { textoRequerido } from '../../../../shared/validators/texto-requerido';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  ETIQUETA_PESTANAS_DE_COLABORADORES,
  pestanasDeColaboradores,
} from '../../models/pestanas-de-colaboradores';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import {
  CamposDeSort,
  ordenDeServidor,
} from '../../../../shared/components/tabla/orden-de-servidor';
import { textoDeBusqueda } from '../../../../shared/utils/texto-de-busqueda';
import { ListMembershipsRequestParams } from '../../../../api/generated/api/colaboradores.serviceInterface';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';

import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';

/** Operacion abierta sobre una fila. Solo una a la vez. */
type TipoAccion = 'editar' | 'suspender' | 'reactivar' | 'revocar' | 'permisos';

/** Codigos que el rol del vinculo abierto admite como permiso adicional. */
type Otorgables =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'listo'; readonly codigos: readonly string[] }
  | { readonly tipo: 'error' };

/**
 * Gestion de colaboradores de la organizacion activa (M05, AKINE-01.03).
 *
 * <p>Consume `GET /organizations/{orgId}/memberships` con `colaborador:read`, y las cinco
 * mutaciones que piden `colaborador:manage`. El `orgId` sale de {@link TenantContextStore}:
 * la pantalla no guarda una copia.
 *
 * <p><b>Los revocados NO desaparecen.</b> El listado incluye vinculos suspendidos y
 * revocados, y la fila se distingue por el campo `estado` y nunca por ausencia
 * (RN-M05-003). La baja es logica porque los historicos clinicos y economicos siguen
 * apuntando a esa persona: quien administra tiene que poder ver quien estuvo, quien lo
 * desvinculo y con que motivo. Filtrar los revocados para "limpiar la tabla" tiraria
 * justamente la informacion por la que la baja es logica.
 *
 * <p><b>Motivo obligatorio en las cinco mutaciones.</b> No es una validacion de forma: es lo
 * que responde, seis meses despues, por que esa persona dejo de tener acceso a los datos del
 * centro. El backend lo exige igual; el formulario lo pide antes para no gastar un rechazo.
 *
 * <p><b>Reacciona a `contextEpoch`.</b> Cambiar de organizacion sin recargar dejaria en
 * pantalla los colaboradores de la anterior bajo la nueva. El `effect` depende de la epoca y
 * no del id, para que tambien dispare al limpiar el contexto (logout), y ademas cierra el
 * panel abierto: un formulario de revocacion a medio llenar apuntando a un `membershipId` de
 * otro tenant es peor que uno vacio.
 *
 * <p><b>Las acciones van detras de `*akinePermiso`, que es UX y no seguridad.</b> Quien
 * llegue con `colaborador:read` a secas ve la tabla completa y ningun boton; si igual arma
 * el `PATCH` con curl, el backend responde `403`. Ocultar no autoriza.
 */
@Component({
  selector: 'app-collaborators-page',
  imports: [
    CabeceraDePagina,

    Alerta,
    DatePipe,
    Pestanas,
    Ayuda,
    Icono,
    AccionesDeFila,
    ColumnaOrdenable,
    ReactiveFormsModule,
    RouterLink,
    PermisoDirective,
    Paginacion,
    EstadoVacio,
    Filtros,
    ConfirmacionConMotivo,
    PanelLateral,
  ],
  templateUrl: './collaborators-page.html',
  styleUrl: '../../organization.css',
})
export class CollaboratorsPage {
  protected readonly pestanas = pestanasDeColaboradores(inject(PermissionsStore));
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_COLABORADORES;

  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly colaboradores = inject(ColaboradoresService);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly formBuilder = inject(FormBuilder);

  protected readonly sedes = inject(SedesDelContexto);

  protected readonly permisoManage = PERMISO_COLABORADOR_MANAGE;
  protected readonly roles = ROLES_DE_VINCULO;
  protected readonly etiquetaDeRol = etiquetaDeRol;

  protected readonly estado = signal<EstadoDeListado<MembershipPageResponse>>({
    tipo: 'cargando',
  });

  /**
   * Los cinco valores derivados del estado, que antes eran cinco `computed` copiados aca.
   *
   * <p>Se reexponen con los nombres que la plantilla ya usaba: el cambio es de donde sale el
   * valor, no de que muestra la pantalla.
   */
  private readonly vista = vistaDeListado<MembershipResponse>(this.estado);
  protected readonly paginaActual = signal(0);

  /** Filas por pagina (UX-14): viaja como `size`; el usuario lo cambia desde el pie. */
  protected readonly porPagina = signal<number>(FILAS_POR_PAGINA_INICIAL);

  /** Lo que se busca en el nombre y el correo de la cuenta (DP-45, `q` del servidor). */
  protected readonly busqueda = signal('');

  /** Orden de la tabla, pedido al servidor: cambiarlo vuelve a la primera pagina (DP-45). */
  protected readonly orden = ordenDeServidor<CamposDeSort<ListMembershipsRequestParams['sort']>>(
    () => this.recargarDesdeElPrincipio(),
  );

  /** Fila y operacion abiertas, o `null` si no hay ninguna. Solo una a la vez. */
  protected readonly panel = signal<{
    readonly id: number;
    readonly tipo: TipoAccion;
    /** Rol del vinculo al abrir el panel: redacta el rechazo de la matriz al otorgar. */
    readonly rol?: string;
  } | null>(null);
  /**
   * El vinculo del panel abierto. El panel lateral vive fuera de la tabla (refactor UX/UI del
   * 28/10/2026), asi que lo busca en la pagina en vez de recibirlo del `@for` de la fila.
   */
  protected readonly colaboradorEnPanel = computed(() => {
    const panel = this.panel();
    return panel === null
      ? null
      : (this.colaboradoresDeLaPagina().find((colaborador) => colaborador.id === panel.id) ?? null);
  });

  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly intentos = signal(0);
  /**
   * Se intento dar de baja un permiso con el motivo vacio: el error del campo motivo lo dice
   * con esas palabras, porque el campo es compartido con el alta.
   */
  protected readonly bajaSinMotivo = signal(false);

  /** Permisos adicionales de la fila abierta en el panel `permisos`. `null` mientras carga. */
  protected readonly grants = signal<readonly MembershipGrantResponse[] | null>(null);

  /**
   * Lo que el selector ofrece al otorgar, segun el rol del vinculo abierto (contrato 0.84.0).
   *
   * <p>Sale de `listPermisosOtorgablesDelRol`, que el backend calcula con la misma regla que
   * valida el alta: ofrecer el catalogo entero dejaba elegir permisos que la matriz rechaza con
   * 400. <b>No se filtran los que el rol ya tiene por base</b>: la pantalla no conoce los
   * permisos base de cada rol, y el backend los incluye porque los admite como redundantes. Si
   * la consulta falla el selector queda vacio: replicar la matriz aca seria una segunda fuente
   * de verdad.
   */
  protected readonly otorgables = signal<Otorgables>({ tipo: 'cargando' });
  protected readonly codigosOtorgables = computed(() => {
    const otorgables = this.otorgables();
    return otorgables.tipo === 'listo' ? otorgables.codigos : [];
  });

  /**
   * Que quedaria pendiente si se revoca el vinculo abierto, o `null` si no hay revocacion abierta.
   *
   * <p>Se consulta al abrir el panel y no al confirmar: sirve para decidir, y quien decide tiene
   * que verlo antes de escribir el motivo. No bloquea el boton: RN-M05-004 pide que los turnos
   * queden visibles para resolucion, no que impidan la desvinculacion.
   */
  protected readonly impacto = signal<ImpactoDeDesvinculacion | null>(null);
  protected readonly resumenDelImpacto = computed(() => {
    const impacto = this.impacto();
    return impacto?.tipo === 'listo'
      ? resumenDeImpacto(impacto.respuesta, this.diaDeLaSede.zona())
      : null;
  });

  /**
   * Cambio de rol y/o de alcance.
   *
   * <p><b>`alcance` es un radio de tres opciones y no un campo de sede.</b> Es la traduccion
   * literal de `changeScope`: el contrato lo agrega porque `consultorioId: null` es un valor
   * legitimo -significa "toda la organizacion"- y sin la bandera seria indistinguible de "no
   * toques la sede". Un formulario que mande siempre `consultorioId` mueve de sede a gente
   * que solo iba a cambiar de rol. Las tres opciones se traducen en {@link armarCambio}:
   *
   * <pre>
   * 'sin-cambio'   -&gt; sin changeScope y sin consultorioId  (el defecto: no se toca)
   * 'organizacion' -&gt; changeScope: true, sin consultorioId (alcance de toda la org)
   * 'sede'         -&gt; changeScope: true, consultorioId: N  (una sede concreta)
   * </pre>
   *
   * <p>`roleCode` vacio es el equivalente para el rol, que el contrato si expresa con la
   * ausencia del campo. El defecto de los dos es no tocar nada.
   */
  protected readonly formularioEdicion = this.formBuilder.nonNullable.group({
    roleCode: [''],
    alcance: ['sin-cambio' as AlcanceElegido],
    consultorioId: [''],
    reason: ['', [textoRequerido]],
  });

  /** Alta de un permiso adicional sobre el vinculo abierto. */
  protected readonly formularioGrant = this.formBuilder.nonNullable.group({
    permissionCode: ['', [Validators.required]],
    reason: ['', [textoRequerido]],
    validUntil: [''],
  });

  protected readonly colaboradoresDeLaPagina = this.vista.filas;
  protected readonly totalPaginas = this.vista.totalPaginas;
  protected readonly totalColaboradores = this.vista.totalElementos;
  protected readonly mensajeError = this.vista.mensajeError;
  protected readonly faltaContexto = this.vista.faltaContexto;

  constructor() {
    effect(() => {
      // Dependencia explicita: cualquier cambio de contexto invalida todo lo que hay abierto.
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.cerrarPanel();
        this.paginaActual.set(0);
        this.busqueda.set('');
        this.orden.reiniciar();
        this.sedes.asegurarCargadas();
        this.cargar();
      });
    });
  }

  protected estadoLegible(estado: string | undefined): string {
    return estado === undefined ? '-' : (ETIQUETA_DE_ESTADO[estado] ?? estado);
  }

  /**
   * Como se identifica a una persona en la tabla.
   *
   * <p>Preferencia: nombre, si no el email, y recien como ultimo recurso el id de cuenta. Hasta
   * el contrato 0.6.0 el backend solo devolvia `accountId` y esta columna decia literalmente
   * "Cuenta 100": una pantalla de administracion de personas donde no se puede saber quien es
   * cada una. El fallback se conserva porque los dos campos son opcionales en el contrato, y
   * una cuenta sin nombre resuelto tiene que seguir siendo administrable.
   */
  protected nombreDe(colaborador: MembershipResponse): string {
    return (
      colaborador.accountName?.trim() ||
      colaborador.accountEmail ||
      `Cuenta ${colaborador.accountId}`
    );
  }

  /** Iniciales para el avatar: las de las dos primeras palabras del nombre (o la del correo). */
  protected inicialesDe(colaborador: MembershipResponse): string {
    const palabras = this.nombreDe(colaborador)
      .split(/[\s@.]+/)
      .filter(Boolean);
    return palabras
      .slice(0, 2)
      .map((palabra) => palabra.charAt(0).toUpperCase())
      .join('');
  }

  /** Nombre de la sede, o el texto de alcance organizacion cuando `consultorioId` es null. */
  protected alcanceLegible(consultorioId: number | undefined): string {
    if (consultorioId === undefined || consultorioId === null) {
      return 'Toda la organización';
    }
    const sede = this.sedes.sedes().find((candidata) => candidata.id === consultorioId);
    return sede?.name ?? `Sede ${consultorioId}`;
  }

  protected cargar(): void {
    const orgId = this.tenantContext.organizationId();
    if (orgId === null) {
      this.estado.set({ tipo: 'sin-contexto' });
      return;
    }

    this.estado.set({ tipo: 'cargando' });

    this.colaboradores
      .listMemberships({
        orgId,
        page: this.paginaActual(),
        size: this.porPagina(),
        q: textoDeBusqueda(this.busqueda()),
        sort: this.orden.sort(),
      })
      .pipe(catchError((error: unknown) => of(error instanceof Error ? error : new Error(''))))
      .subscribe((respuesta) => {
        if (respuesta instanceof Error) {
          const traducido = traducirErrorColaborador(respuesta);
          this.estado.set({
            tipo: 'error',
            mensaje: traducido.mensaje,
            faltaContexto: traducido.causa === 'sin-contexto',
          });
          return;
        }
        this.estado.set({ tipo: 'listo', pagina: respuesta });
      });
  }

  protected irAPagina(numero: number): void {
    if (numero < 0 || numero >= this.totalPaginas()) {
      return;
    }
    this.cerrarPanel();
    this.paginaActual.set(numero);
    this.cargar();
  }

  /** Busca en el servidor y vuelve a la primera pagina: la 3 de otra busqueda no existe. */
  protected buscar(texto: string): void {
    this.busqueda.set(texto);
    this.recargarDesdeElPrincipio();
  }

  /** "Limpiar filtros" del vacio: la unica condicion del listado es la busqueda. */
  protected limpiarBusqueda(): void {
    this.buscar('');
  }

  /** Otro tamaño de pagina: vuelve a la primera, que la actual puede no existir con el nuevo. */
  protected cambiarPorPagina(cantidad: number): void {
    this.porPagina.set(cantidad);
    this.recargarDesdeElPrincipio();
  }

  private recargarDesdeElPrincipio(): void {
    this.cerrarPanel();
    this.paginaActual.set(0);
    this.cargar();
  }

  /** `true` si el panel abierto es este, sobre esta fila. */
  protected panelAbierto(id: number | undefined, tipo: TipoAccion): boolean {
    const panel = this.panel();
    return panel !== null && panel.id === id && panel.tipo === tipo;
  }

  protected abrirPanel(colaborador: MembershipResponse, tipo: TipoAccion): void {
    const id = colaborador.id;
    if (id === undefined) {
      return;
    }

    this.cerrarPanel();
    this.panel.set({ id, tipo, rol: colaborador.roleCode });

    if (tipo === 'editar') {
      // El rol arranca en el que ya tiene: el usuario ve de donde parte, y dejarlo asi manda
      // el mismo valor, que el backend acepta sin cambiar nada.
      this.formularioEdicion.reset({
        roleCode: colaborador.roleCode ?? '',
        alcance: 'sin-cambio',
        consultorioId: colaborador.consultorioId?.toString() ?? '',
        reason: '',
      });
    }

    if (tipo === 'permisos') {
      this.cargarGrants(id);
      this.cargarOtorgables(id, colaborador.roleCode);
    }

    if (tipo === 'revocar') {
      this.cargarImpacto(id);
    }
  }

  protected cerrarPanel(): void {
    this.panel.set(null);
    this.grants.set(null);
    this.otorgables.set({ tipo: 'cargando' });
    this.impacto.set(null);
    this.enviando.set(false);
    this.errorAccion.set(null);
    this.intentos.set(0);
    this.bajaSinMotivo.set(false);
    this.formularioGrant.reset({ permissionCode: '', reason: '', validUntil: '' });
  }

  protected mostrarErrorEdicion(): boolean {
    const control = this.formularioEdicion.controls.reason;
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  protected mostrarErrorGrant(campo: 'permissionCode' | 'reason'): boolean {
    const control = this.formularioGrant.controls[campo];
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  /**
   * Encabezado del panel de motivo, segun cual de las tres acciones se abrio.
   *
   * <p>Lo redacta la pantalla y no la primitiva: {@link ConfirmacionConMotivo} no sabe -ni
   * tiene que saber- que lo que se suspende es el vinculo de una cuenta.
   */
  protected tituloDelPanel(colaborador: MembershipResponse): string {
    const panel = this.panel();
    const cuenta = `la cuenta ${colaborador.accountId}`;
    if (panel?.tipo === 'suspender') {
      return `Suspender a ${cuenta}`;
    }
    if (panel?.tipo === 'reactivar') {
      return `Reactivar a ${cuenta}`;
    }
    return `Revocar el vinculo de ${cuenta}`;
  }

  /** Verbo de la alerta de error del panel de motivo: "No pudimos suspender el vinculo". */
  protected verboDelPanel(): string {
    const tipo = this.panel()?.tipo;
    if (tipo === 'suspender') {
      return 'suspender el vínculo';
    }
    if (tipo === 'reactivar') {
      return 'reactivar el vínculo';
    }
    return 'revocar el vínculo';
  }

  /**
   * Suspender, reactivar o revocar: las tres mandan `MembershipReasonRequest`.
   *
   * <p>El motivo llega ya validado y recortado desde {@link ConfirmacionConMotivo}.
   */
  protected enviarMotivo(motivo: string): void {
    const panel = this.panel();
    const orgId = this.tenantContext.organizationId();
    if (panel === null || orgId === null || this.enviando()) {
      return;
    }

    const parametros = {
      orgId,
      membershipId: panel.id,
      membershipReasonRequest: { reason: motivo },
    };

    const nombre = this.nombreDelPanel();

    if (panel.tipo === 'suspender') {
      this.ejecutar(
        this.colaboradores.suspendMembership(parametros),
        'Colaborador suspendido',
        nombre,
      );
      return;
    }

    if (panel.tipo === 'reactivar') {
      this.ejecutar(
        this.colaboradores.reactivateMembership(parametros),
        'Colaborador reactivado',
        nombre,
      );
      return;
    }

    this.ejecutar(
      this.colaboradores.revokeMembership(parametros),
      'Vínculo revocado',
      `${nombre}. Sigue en el listado, con el motivo.`,
    );
  }

  protected enviarEdicion(): void {
    const panel = this.panel();
    const orgId = this.tenantContext.organizationId();
    if (panel === null || orgId === null || this.enviando()) {
      return;
    }

    this.intentos.update((valor) => valor + 1);
    if (this.formularioEdicion.invalid) {
      this.formularioEdicion.markAllAsTouched();
      this.enfocar('#edicion-reason');
      return;
    }

    this.ejecutar(
      this.colaboradores.changeMembership({
        orgId,
        membershipId: panel.id,
        changeMembershipRequest: this.armarCambio(),
      }),
      'Rol o alcance actualizado',
      this.nombreDelPanel(),
    );
  }

  /** Traduce el radio de alcance a la pareja `changeScope` / `consultorioId` del contrato. */
  private armarCambio(): ChangeMembershipRequest {
    const valores = this.formularioEdicion.getRawValue();
    const cuerpo: ChangeMembershipRequest = { reason: valores.reason.trim() };

    if (valores.roleCode !== '') {
      cuerpo.roleCode = valores.roleCode as ChangeMembershipRequest['roleCode'];
    }

    if (valores.alcance === 'sin-cambio') {
      // Ni `changeScope` ni `consultorioId`: el defecto del contrato ya es no tocar la sede.
      return cuerpo;
    }

    cuerpo.changeScope = true;

    if (valores.alcance === 'sede') {
      cuerpo.consultorioId = Number(valores.consultorioId);
    }

    // 'organizacion' manda `changeScope: true` SIN `consultorioId`, que es el null del
    // contrato: alcance de toda la organizacion. Omitirlo -en vez de mandar un `undefined`
    // explicito, que para JSON es lo mismo- deja escrito que la ausencia es el valor.
    return cuerpo;
  }

  private cargarGrants(membershipId: number): void {
    const orgId = this.tenantContext.organizationId();
    if (orgId === null) {
      return;
    }

    this.grants.set(null);
    this.colaboradores
      .listMembershipGrants({ orgId, membershipId })
      .pipe(catchError(() => of([] as MembershipGrantResponse[])))
      .subscribe((respuesta) => this.grants.set(respuesta));
  }

  private cargarOtorgables(membershipId: number, roleCode: string | undefined): void {
    const orgId = this.tenantContext.organizationId();
    if (orgId === null || roleCode === undefined) {
      this.otorgables.set({ tipo: 'error' });
      return;
    }

    this.colaboradores
      .listPermisosOtorgablesDelRol({ orgId, roleCode })
      .pipe(catchError(() => of(null)))
      .subscribe((respuesta) => {
        // Misma guarda que el impacto: la lista de otro rol no puede quedar en este selector.
        if (!this.panelAbierto(membershipId, 'permisos')) {
          return;
        }
        this.otorgables.set(
          respuesta === null
            ? { tipo: 'error' }
            : { tipo: 'listo', codigos: respuesta.permissionCodes ?? [] },
        );
      });
  }

  private cargarImpacto(membershipId: number): void {
    const orgId = this.tenantContext.organizationId();
    if (orgId === null) {
      return;
    }

    this.impacto.set({ tipo: 'cargando' });
    this.colaboradores
      .getDesvinculacionImpacto({ orgId, membershipId })
      .pipe(catchError(() => of(null)))
      .subscribe((respuesta) => {
        // La respuesta puede llegar con el panel ya cerrado o abierto sobre otra fila: pintarla
        // ahi le atribuiria a una persona lo pendiente de otra.
        if (!this.panelAbierto(membershipId, 'revocar')) {
          return;
        }
        this.impacto.set(respuesta === null ? { tipo: 'error' } : { tipo: 'listo', respuesta });
      });
  }

  protected asignarGrant(): void {
    const panel = this.panel();
    const orgId = this.tenantContext.organizationId();
    if (panel === null || orgId === null || this.enviando()) {
      return;
    }

    this.intentos.update((valor) => valor + 1);
    if (this.formularioGrant.invalid) {
      this.formularioGrant.markAllAsTouched();
      this.enfocar(
        this.formularioGrant.controls.permissionCode.invalid
          ? '#grant-permissionCode'
          : '#grant-reason',
      );
      return;
    }

    const valores = this.formularioGrant.getRawValue();
    const cuerpo: AssignGrantRequest = {
      permissionCode: valores.permissionCode,
      reason: valores.reason.trim(),
    };
    if (valores.validUntil !== '') {
      // El input `date` da 'YYYY-MM-DD' y el contrato pide date-time: el permiso rige hasta
      // el final de ese dia, que es lo que el usuario entiende al elegir una fecha.
      cuerpo.validUntil = new Date(`${valores.validUntil}T23:59:59Z`).toISOString();
    }

    this.enviando.set(true);
    this.errorAccion.set(null);
    this.bajaSinMotivo.set(false);

    this.colaboradores
      .assignMembershipGrant({ orgId, membershipId: panel.id, assignGrantRequest: cuerpo })
      .subscribe({
        next: () => {
          this.enviando.set(false);
          this.intentos.set(0);
          // El panel de permisos queda abierto a proposito: es la lista de los vigentes, y lo
          // que se acaba de otorgar tiene que aparecer en ella. El aviso se ve igual (capa
          // superior, por encima del panel).
          this.avisos.exito('Permiso otorgado', {
            descripcion: `${valores.permissionCode} · ${this.nombreDelPanel()}`,
          });
          this.formularioGrant.reset({ permissionCode: '', reason: '', validUntil: '' });
          this.cargarGrants(panel.id);
        },
        error: (error: unknown) => {
          this.enviando.set(false);
          this.errorAccion.set(traducirErrorGrant(error, etiquetaDeRol(panel.rol)).mensaje);
        },
      });
  }

  /**
   * Da de baja un permiso adicional. El motivo viaja como query param.
   *
   * <p>Va en la URL y no en el cuerpo porque un `DELETE` con cuerpo no esta garantizado de
   * punta a punta por proxies y clientes HTTP; es una decision del contrato, no de aca.
   *
   * <p>Es idempotente hacia el mismo resultado: si el permiso ya no estaba vigente responde
   * `204` igual, asi que dos clicks seguidos no producen un error que interpretar.
   */
  protected revocarGrant(permissionCode: string | undefined): void {
    const panel = this.panel();
    const orgId = this.tenantContext.organizationId();
    if (panel === null || orgId === null || permissionCode === undefined || this.enviando()) {
      return;
    }

    const reason = this.formularioGrant.getRawValue().reason.trim();
    if (reason === '') {
      // El mismo campo de motivo sirve al alta y a la baja: la baja tambien queda auditada y
      // el contrato la exige. Sin esto el usuario se comeria un 400 por un campo que ve.
      this.intentos.update((valor) => valor + 1);
      this.formularioGrant.controls.reason.markAsTouched();
      this.bajaSinMotivo.set(true);
      this.enfocar('#grant-reason');
      return;
    }

    this.enviando.set(true);
    this.errorAccion.set(null);
    this.bajaSinMotivo.set(false);

    this.colaboradores
      .revokeMembershipGrant({ orgId, membershipId: panel.id, permissionCode, reason })
      .subscribe({
        next: () => {
          this.enviando.set(false);
          this.avisos.exito('Permiso dado de baja', {
            descripcion: `${permissionCode} · ${this.nombreDelPanel()}`,
          });
          this.cargarGrants(panel.id);
        },
        error: (error: unknown) => this.fallar(error),
      });
  }

  /** Nombre del colaborador del panel abierto, para la descripcion de los avisos. */
  private nombreDelPanel(): string {
    const colaborador = this.colaboradorEnPanel();
    return colaborador === null ? '' : this.nombreDe(colaborador);
  }

  /**
   * Envia una mutacion que, al salir bien, cierra el panel, relee el listado y publica el
   * aviso global (UX-12): el resultado no queda escrito en la pantalla.
   */
  private ejecutar(peticion: Observable<unknown>, titulo: string, descripcion: string): void {
    this.enviando.set(true);
    this.errorAccion.set(null);

    peticion.subscribe({
      next: () => {
        this.cerrarPanel();
        this.avisos.exito(titulo, { descripcion });
        // Se relee en vez de parchear la fila en memoria: el backend pudo cambiar mas de lo
        // que se pidio -validFrom, revokedBy, el estado- y una copia optimista mostraria un
        // estado que no es el que quedo guardado.
        this.cargar();
      },
      error: (error: unknown) => this.fallar(error),
    });
  }

  private fallar(error: unknown): void {
    this.enviando.set(false);
    this.errorAccion.set(traducirErrorColaborador(error).mensaje);
  }

  private enfocar(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
}

/** Las tres intenciones posibles sobre el alcance. Ver {@link CollaboratorsPage.formularioEdicion}. */
type AlcanceElegido = 'sin-cambio' | 'organizacion' | 'sede';
