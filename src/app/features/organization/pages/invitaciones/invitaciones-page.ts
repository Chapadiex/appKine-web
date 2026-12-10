import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, of } from 'rxjs';

import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { CreateInvitacionRequest } from '../../../../api/generated/model/create-invitacion-request';
import { InvitacionResponse } from '../../../../api/generated/model/invitacion-response';
import { InvitacionesService } from '../../../../api/generated/api/invitaciones.service';
import { PERMISO_COLABORADOR_MANAGE } from '../../../../core/models/permisos';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import {
  CausaInvitacion,
  traducirErrorInvitacion,
} from '../../../../core/models/invitacion-errors';
import { formatearInstante } from '../../../../shared/utils/instantes';
import { DiaDeLaSede } from '../../../../core/services/dia-de-la-sede';
import { filtrarPorBusqueda } from '../../../../shared/utils/busqueda-local';
import { Filtros } from '../../../../shared/components/filtros/filtros';
import { ColumnaOrdenable } from '../../../../shared/components/tabla/columna-ordenable';
import { PieDeTabla } from '../../../../shared/components/tabla/pie-de-tabla';
import { tablaLocal } from '../../../../shared/components/tabla/tabla-local';
import { EstadoVacio } from '../../../../shared/components/estado-vacio/estado-vacio';
import { Pestanas } from '../../../../shared/components/pestanas/pestanas';
import {
  ETIQUETA_PESTANAS_DE_COLABORADORES,
  pestanasDeColaboradores,
} from '../../models/pestanas-de-colaboradores';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { Ayuda } from '../../../../shared/components/ayuda/ayuda';
import { Icono } from '../../../../shared/components/icono/icono';
import { CabeceraDePagina } from '../../../../shared/components/cabecera-de-pagina/cabecera-de-pagina';

import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore } from '../../../../core/services/avisos.store';

/** Filtro del listado. Los cuatro estados del contrato, mas "todas". */
type FiltroEstado = 'TODAS' | 'PENDIENTE' | 'ACEPTADA' | 'RECHAZADA' | 'CANCELADA';

/** En cual de los cuatro estados esta la pantalla. */
type Estado =
  | { readonly tipo: 'cargando' }
  | { readonly tipo: 'sin-contexto' }
  | { readonly tipo: 'error'; readonly mensaje: string; readonly faltaContexto: boolean }
  | { readonly tipo: 'listo'; readonly invitaciones: readonly InvitacionResponse[] };

/**
 * Roles que se pueden proponer en una invitacion.
 *
 * <p>{@code PLATFORM_ADMIN} no esta y no es un olvido: no es un rol de vinculo (ADR-0020) y el
 * backend lo rechaza con 400. Ofrecerlo seria ofrecer un error.
 */
const ROLES = [
  { codigo: 'PROFESIONAL', etiqueta: 'Profesional' },
  { codigo: 'ADMINISTRATIVO', etiqueta: 'Administrativo' },
  { codigo: 'CONSULTORIO_ADMIN', etiqueta: 'Administrador de la sede' },
  { codigo: 'ORG_ADMIN', etiqueta: 'Administrador de la organización' },
] as const;

/**
 * Invitaciones a colaborar (M05, AKINE-02.03).
 *
 * <h2>Que es esta pantalla y que NO es</h2>
 *
 * <p>Es la lista de <b>a quien se le escribio</b>, no la de quien trabaja en el centro. Esa otra
 * es `colaboradores`, tiene su propio permiso y su propia pantalla. Confundirlas lleva a buscar
 * acá a alguien que ya acepto, que aca figura como una fila ACEPTADA y no como un colaborador.
 *
 * <p>Por eso exige `colaborador:manage` y no `colaborador:read`, igual que el backend: lo que se
 * ve son direcciones de correo de personas que todavia no aceptaron nada.
 *
 * <h2>Las dos cosas que la pantalla no aplana</h2>
 *
 * <p><b>1. Vencida no es un estado.</b> Una invitacion cuyo enlace expiro sigue figurando
 * PENDIENTE, con `vencida: true`. Es correcto: expirar no es una decision de nadie, y la
 * invitacion sigue ocupando el lugar que impide emitir otra a la misma persona. La fila lo dice
 * con todas las letras porque el camino —reenviar— es distinto del de una pendiente comun.
 *
 * <p><b>2. Emitir no consume cupo del plan; aceptar si.</b> La nota de arriba lo explica antes de
 * que alguien invite a diez personas contando lugares que no reservo. Sin eso, el 409 al aceptar
 * llega meses despues y sin contexto.
 *
 * <p><b>El token no se muestra nunca.</b> Ni al emitir ni al reenviar: el contrato no lo
 * devuelve. Va al correo y a ningun lado mas, porque tenerlo en pantalla equivale a poder
 * aceptar la invitacion de otro.
 */
@Component({
  selector: 'app-invitaciones-page',
  imports: [
    CabeceraDePagina,

    Alerta,
    Pestanas,
    PieDeTabla,
    EstadoVacio,
    ColumnaOrdenable,
    Ayuda,
    Icono,
    Filtros,
    ReactiveFormsModule,
    RouterLink,
    PermisoDirective,
    ConfirmacionConMotivo,
    AccionesDeFila,
    PanelLateral,
  ],
  templateUrl: './invitaciones-page.html',
  styleUrl: '../../organization.css',
})
export class InvitacionesPage {
  protected readonly pestanas = pestanasDeColaboradores(inject(PermissionsStore));
  protected readonly etiquetaDePestanas = ETIQUETA_PESTANAS_DE_COLABORADORES;

  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly invitaciones = inject(InvitacionesService);
  private readonly avisos = inject(AvisosStore);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly injector = inject(Injector);

  protected readonly permisoManage = PERMISO_COLABORADOR_MANAGE;
  protected readonly roles = ROLES;
  protected readonly formatearInstante = (instante: string | undefined | null): string | null =>
    formatearInstante(instante, this.diaDeLaSede.zona());

  protected readonly estado = signal<Estado>({ tipo: 'cargando' });
  protected readonly filtro = signal<FiltroEstado>('PENDIENTE');
  /** Filtros avanzados fuera de su valor por defecto (regla de filtros, plan §3.4). */
  protected readonly filtrosAvanzadosActivos = computed(() =>
    Number(this.filtro() !== 'PENDIENTE'),
  );

  protected readonly altaAbierta = signal(false);

  /** Invitacion con el panel de cancelacion abierto, o `null`. */
  protected readonly cancelacionAbierta = signal<number | null>(null);

  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<CausaInvitacion | null>(null);
  protected readonly intentos = signal(0);

  protected readonly filas = computed(() => {
    const actual = this.estado();
    return actual.tipo === 'listo' ? actual.invitaciones : [];
  });

  /**
   * Busqueda (UX-14) por todo lo que muestra la fila. El backend no tiene `q` para este listado, pero
   * la lista llega entera: se filtra aca, sobre lo que ya esta en pantalla.
   */
  protected readonly busqueda = signal('');

  /** Hay busqueda o un estado distinto del de entrada: decide cual de los dos vacios es. */
  protected readonly hayFiltros = computed(
    () => this.busqueda().trim() !== '' || this.filtro() !== 'PENDIENTE',
  );

  /** Las filas que coinciden con la busqueda: es lo que ordena y pagina la tabla. */
  protected readonly filasBuscadas = computed(() => {
    return filtrarPorBusqueda(this.filas(), this.busqueda(), (invitacion) => [
      invitacion.email,
      invitacion.consultorioId === undefined ? 'En toda la organización' : null,
      this.etiquetaDeRol(invitacion.roleCode),
      this.formatearInstante(invitacion.createdAt) ?? 'Sin fecha',
      this.rotuloDeEstado(invitacion),
      invitacion.estado === 'PENDIENTE' && invitacion.vencida
        ? 'El enlace que recibio ya no sirve. Reenviala para mandarle uno nuevo'
        : null,
      invitacion.estado === 'PENDIENTE' && !invitacion.vencida
        ? `El enlace vence el ${this.formatearInstante(invitacion.expiraEn)}`
        : null,
      invitacion.resolucionNota,
    ]);
  });

  /**
   * La invitacion con el panel de cancelacion abierto. El panel lateral vive fuera de la tabla
   * (refactor UX/UI del 28/10/2026), asi que la busca en la lista.
   */
  protected readonly invitacionEnPanel = computed(() => {
    const id = this.cancelacionAbierta();
    return id === null ? null : (this.filas().find((invitacion) => invitacion.id === id) ?? null);
  });

  /** Orden y paginado de la lista completa (plan §3.4): el servidor no la pagina. */
  protected readonly tabla = tablaLocal(this.filasBuscadas, {
    columnas: {
      persona: (invitacion) => invitacion.email,
      rol: (invitacion) => this.etiquetaDeRol(invitacion.roleCode),
      enviada: (invitacion) => invitacion.createdAt ?? null,
      estado: (invitacion) => this.rotuloDeEstado(invitacion),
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

  protected readonly nombreDeLaSede = computed(
    () => this.tenantContext.context()?.consultorioName ?? 'la sede activa',
  );

  /** El duplicado se muestra EN el campo del email: es lo que el usuario tiene que cambiar. */
  protected readonly errorEnElEmail = computed(() => {
    const causa = this.causaAccion();
    return causa === 'pendiente-duplicada' || causa === 'ya-vinculado';
  });

  protected readonly formularioAlta = this.formBuilder.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    roleCode: ['PROFESIONAL', [Validators.required]],
    // 'SEDE' u 'ORGANIZACION'. Texto porque un `select` siempre entrega texto.
    alcance: ['SEDE'],
  });

  constructor() {
    effect(() => {
      // Las invitaciones son del tenant: cambiar de organizacion cambia todo el listado, y un
      // formulario a medio llenar apuntando al centro anterior es peor que uno vacio.
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.cerrarPaneles();
        this.filtro.set('PENDIENTE');
        this.busqueda.set('');
        this.cargar();
      });
    });
  }

  /** "Limpiar filtros": vuelve la busqueda y el estado a su valor de entrada. */
  protected limpiarFiltros(): void {
    this.busqueda.set('');
    if (this.filtro() !== 'PENDIENTE') {
      this.cambiarFiltro('PENDIENTE');
    }
  }

  /**
   * El listado en vuelo. Una relectura nueva lo cancela: con dos en vuelo —cancelar una invitacion
   * relee las pendientes y enseguida se elige otro filtro— ganaba la respuesta que llegaba ULTIMA, y
   * la pantalla mostraba las pendientes bajo el filtro de canceladas (lo destapo el E2E contra el
   * backend real, `flujo-invitaciones`).
   */
  private listado: Subscription | null = null;

  protected cargar(): void {
    this.listado?.unsubscribe();
    const orgId = this.tenantContext.organizationId();
    if (orgId === null) {
      this.estado.set({ tipo: 'sin-contexto' });
      return;
    }

    this.estado.set({ tipo: 'cargando' });
    const filtro = this.filtro();

    this.listado = this.invitaciones
      .listColaboradorInvitaciones({
        orgId,
        estado: filtro === 'TODAS' ? undefined : filtro,
      })
      .pipe(catchError((error: unknown) => of(error instanceof Error ? error : new Error(''))))
      .subscribe((respuesta) => {
        if (respuesta instanceof Error) {
          const traducido = traducirErrorInvitacion(respuesta);
          this.estado.set({
            tipo: 'error',
            mensaje: traducido.mensaje,
            faltaContexto: traducido.causa === 'sin-contexto',
          });
          return;
        }
        this.estado.set({ tipo: 'listo', invitaciones: respuesta });
      });
  }

  protected cambiarFiltro(valor: string): void {
    const elegido: FiltroEstado =
      valor === 'TODAS' || valor === 'ACEPTADA' || valor === 'RECHAZADA' || valor === 'CANCELADA'
        ? valor
        : ('PENDIENTE' as const);
    this.cerrarPaneles();
    this.filtro.set(elegido);
    this.cargar();
  }

  /**
   * Una invitacion vencida sigue siendo PENDIENTE, y la fila tiene que decirlo.
   *
   * <p>Es la distincion que evita el reporte de bug del modulo: "le mande la invitacion y no
   * puede entrar". El estado administrativo no cambio; lo que caduco es el enlace, y la salida
   * es reenviar.
   */
  protected rotuloDeEstado(invitacion: InvitacionResponse): string {
    switch (invitacion.estado) {
      case 'ACEPTADA':
        return 'Aceptada';
      case 'RECHAZADA':
        return 'Rechazada';
      case 'CANCELADA':
        return 'Cancelada';
      default:
        // PENDIENTE, y el caso en que el backend mande un estado que este cliente no conoce.
        // Los dos se leen igual: la invitacion sigue esperando respuesta.
        return invitacion.vencida ? 'Pendiente, con el enlace vencido' : 'Pendiente';
    }
  }

  /** `true` si la fila admite reenviar o cancelar: solo las que siguen pendientes. */
  protected estaPendiente(invitacion: InvitacionResponse): boolean {
    return invitacion.estado === 'PENDIENTE';
  }

  /** Como se llama el rol en pantalla; el codigo crudo si no lo conocemos. */
  protected etiquetaDeRol(codigo: string | undefined): string {
    return ROLES.find((rol) => rol.codigo === codigo)?.etiqueta ?? codigo ?? '';
  }

  protected abrirAlta(): void {
    this.cerrarPaneles();
    this.formularioAlta.enable();
    this.formularioAlta.reset({ email: '', roleCode: 'PROFESIONAL', alcance: 'SEDE' });
    this.altaAbierta.set(true);
    afterNextRender(() => this.enfocar('#invitacion-email'), { injector: this.injector });
  }

  protected abrirCancelacion(invitacion: InvitacionResponse): void {
    const id = invitacion.id;
    if (id === undefined) {
      return;
    }
    this.cerrarPaneles();
    this.cancelacionAbierta.set(id);
  }

  protected cerrarPaneles(): void {
    this.altaAbierta.set(false);
    this.cancelacionAbierta.set(null);
    this.enviando.set(false);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    this.intentos.set(0);
  }

  protected mostrarError(campo: 'email' | 'roleCode'): boolean {
    const control = this.formularioAlta.controls[campo];
    return control.invalid && (control.touched || this.intentos() > 0);
  }

  protected enviarAlta(): void {
    const orgId = this.tenantContext.organizationId();
    const consultorioId = this.tenantContext.consultorioId();
    if (orgId === null || this.enviando()) {
      return;
    }

    this.intentos.update((valor) => valor + 1);
    if (this.formularioAlta.invalid) {
      this.formularioAlta.markAllAsTouched();
      this.enfocar('#invitacion-email');
      return;
    }

    const valores = this.formularioAlta.getRawValue();
    const cuerpo: CreateInvitacionRequest = {
      email: valores.email.trim(),
      roleCode: valores.roleCode,
    };

    // Alcance SEDE con contexto de sede: el vinculo se acota a la sede activa. Sin sede en el
    // contexto la unica opcion posible es ORGANIZACION, y la plantilla no ofrece la otra.
    if (valores.alcance === 'SEDE' && consultorioId !== null) {
      cuerpo.consultorioId = consultorioId;
    }

    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);

    this.invitaciones
      .createColaboradorInvitacion({ orgId, createInvitacionRequest: cuerpo })
      .subscribe({
        next: () => {
          this.cerrarPaneles();
          this.avisos.exito('Invitación enviada', {
            descripcion:
              `${cuerpo.email}. Figura como pendiente hasta que responda: el vínculo se crea ` +
              'cuando acepta, no ahora.',
          });
          this.filtro.set('PENDIENTE');
          this.cargar();
        },
        error: (error: unknown) => this.fallar(error),
      });
  }

  /**
   * Rota el token y vuelve a mandar el correo.
   *
   * <p>El aviso de exito dice que el enlace anterior dejo de servir, porque es un efecto que
   * el usuario no pidio y que importa: si el invitado tenia el correo viejo abierto, ese enlace
   * ya no funciona.
   *
   * <p>Es un boton de fila, sin formulario: el error tambien va al aviso global (UX-12), con
   * "Reintentar" solo si reintentar puede cambiar algo (red o falla del servidor) y "Recargar"
   * si la fila quedo vieja (la invitacion ya se resolvio o no existe).
   */
  protected reenviar(invitacion: InvitacionResponse): void {
    const orgId = this.tenantContext.organizationId();
    const id = invitacion.id;
    if (orgId === null || id === undefined || this.enviando()) {
      return;
    }

    this.cerrarPaneles();
    this.enviando.set(true);

    this.invitaciones.resendColaboradorInvitacion({ orgId, invitacionId: id }).subscribe({
      next: () => {
        this.enviando.set(false);
        this.avisos.exito('Invitación reenviada', {
          descripcion:
            `Le mandamos un enlace nuevo a ${invitacion.email ?? 'la persona'}. El anterior dejó ` +
            'de servir en el mismo acto: si todavía tenía el correo viejo abierto, tiene que usar ' +
            'el último.',
        });
        this.cargar();
      },
      error: (error: unknown) => {
        this.enviando.set(false);
        const traducido = traducirErrorInvitacion(error);
        const reintentable = traducido.causa === 'red' || traducido.causa === 'otro';
        const filaVieja = traducido.causa === 'ya-resuelta' || traducido.causa === 'no-encontrado';
        this.avisos.error('No pudimos reenviar la invitación', {
          descripcion: traducido.mensaje,
          accion: reintentable
            ? { etiqueta: 'Reintentar', ejecutar: () => this.reenviar(invitacion) }
            : filaVieja
              ? { etiqueta: 'Recargar', ejecutar: () => this.cargar() }
              : undefined,
        });
      },
    });
  }

  protected enviarCancelacion(motivo: string): void {
    const orgId = this.tenantContext.organizationId();
    const id = this.cancelacionAbierta();
    if (orgId === null || id === null || this.enviando()) {
      return;
    }

    this.enviando.set(true);
    this.errorAccion.set(null);
    this.causaAccion.set(null);
    const email = this.invitacionEnPanel()?.email;

    this.invitaciones
      .cancelColaboradorInvitacion({
        orgId,
        invitacionId: id,
        cancelInvitacionRequest: { reason: motivo },
      })
      .subscribe({
        next: () => {
          this.cerrarPaneles();
          this.avisos.exito('Invitación cancelada', {
            descripcion:
              `${email ?? 'Su enlace'}: el enlace dejó de servir. Podés volver a invitar a esa ` +
              'persona más adelante.',
          });
          this.cargar();
        },
        error: (error: unknown) => this.fallar(error),
      });
  }

  private fallar(error: unknown): void {
    const traducido = traducirErrorInvitacion(error);
    this.enviando.set(false);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);
  }

  private enfocar(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
}
