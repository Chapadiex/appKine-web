import { AccesoAlPortal } from '../../components/acceso-al-portal/acceso-al-portal';
import {
  Component,
  ComponentRef,
  DestroyRef,
  Type,
  ViewContainerRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgTemplateOutlet } from '@angular/common';
import { AccionesDeFila } from '../../../../shared/components/acciones-de-fila/acciones-de-fila';
import { PanelLateral } from '../../../../shared/components/panel-lateral/panel-lateral';
import { cabeceraDePersona } from '../../../../core/services/cabecera-de-persona';
import { CabeceraDeFicha } from '../../../../shared/components/cabecera-de-ficha/cabecera-de-ficha';
import { RouterLink } from '@angular/router';
import { Subscription, catchError, filter, forkJoin, of } from 'rxjs';

import {
  AvisoDelResumen,
  CARGADOR_DEL_RESUMEN_CLINICO,
  EntradasDelResumenClinico,
  LineaDeTurnoDelResumen,
} from '../../../../core/resumen-clinico/resumen-clinico';
import { avisoDeCobros } from '../../../../core/models/avisos-en-vivo';
import { CambioEnVivo, CambiosEnVivo } from '../../../../core/services/cambios-en-vivo';
import {
  AvisoEnVivo,
  AvisoFlotante,
} from '../../../../shared/components/aviso-en-vivo/aviso-en-vivo';
import { juntar } from '../../../../shared/utils/juntar';
import { MarcasTemporales } from '../../../../shared/utils/marcas-temporales';
import { CobrosDePersonaApi } from '../../services/cobros-de-persona-api';
import { TurnoDelDia } from '../../../../api/generated/model/turno-del-dia';
import { conOrigen } from '../../../../shared/navegacion/origen';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { PerfilPropioStore } from '../../../../core/services/perfil-propio.store';

import { ConfirmacionConMotivo } from '../../../../shared/components/confirmacion-con-motivo/confirmacion-con-motivo';
import { HitoResponse } from '../../../../api/generated/model/hito-response';
import { esSinPermiso } from '../../../../core/interceptors/error.interceptor';
import {
  PERMISO_COBRO_REGISTER,
  PERMISO_PASE_READ,
  PERMISO_HC_READ,
  PERMISO_SESION_REGISTER,
  PERMISO_PACIENTE_MANAGE,
  PERMISO_TURNO_MANAGE,
} from '../../../../core/models/permisos';
import type { VistaInicialDeTurno } from '../../../../core/models/contexto-de-turno';
import { FlujoDeTurnosStore } from '../../../../core/services/flujo-de-turnos.store';
import { Icono, type NombreDeIcono } from '../../../../shared/components/icono/icono';
import { PermisoDirective } from '../../../../shared/directives/permiso.directive';
import { formatearHora, formatearInstante } from '../../../../shared/utils/instantes';
import { PersonApi } from '../../services/person-api';
import { TurnosDePersonaApi } from '../../services/turnos-de-persona-api';
import { PrecargaDeFicha } from '../../services/precarga-de-ficha';
import { PersonaResponse } from '../../../../api/generated/model/persona-response';
import { ResumenDePersonaResponse } from '../../../../api/generated/model/resumen-de-persona-response';
import { SeccionResponse } from '../../../../api/generated/model/seccion-response';
import { TurnosDePersona } from '../../../../api/generated/model/turnos-de-persona';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { CausaPersona, hayQueRecargar, traducirErrorPersona } from '../../models/person-errors';
import {
  documentoEnUnaLinea,
  nombreCompleto,
  perfilEnPalabras,
  personaInactiva,
} from '../../models/etiquetas-de-person';
import {
  SECCION_TURNOS,
  etiquetaDeIndicador,
  fechaEnPalabras,
  hitoEnPalabras,
  importeEnPalabras,
  nombreDeCategoria,
  nombreDeSeccion,
  omisionEnPalabras,
  valorDeIndicador,
} from '../../models/etiquetas-de-ficha';
import {
  SECCION_COBERTURAS,
  coberturaDelResumen,
  credencialEnPalabras,
} from '../../models/etiquetas-de-cobertura';
import { DiaDeLaSede, hoyEnZona } from '../../../../core/services/dia-de-la-sede';
import { CoberturaResponse } from '../../../../api/generated/model/cobertura-response';
import { CoberturasApi } from '../../services/coberturas-api';
import { ContratacionStore } from '../../../../core/services/contratacion.store';
import { Alerta } from '../../../../shared/components/alerta/alerta';
import { AvisosStore, OpcionesDeAviso } from '../../../../core/services/avisos.store';

/** Confirmacion abierta sobre la ficha. Solo una a la vez. */
type TipoDeBaja = 'persona' | 'perfil';

/** Algo que falta cargar o está vencido, con a dónde ir a resolverlo (resumen del 05/12/2026). */
interface Pendiente {
  readonly texto: string;
  readonly accion: string;
  readonly ruta: string | null;
  readonly query: Record<string, string | number> | null;
}

/** Una categoria de adjunto con cuantos documentos hay, ya ordenada para mostrar. */
interface ConteoPorCategoria {
  readonly categoria: string;
  readonly cantidad: number;
}

/**
 * La ficha 360 de una persona (RF-M07-004, M07/M25, AKINE-03.02).
 *
 * <p>Es la pantalla a la que se llega desde el padron cuando la pregunta deja de ser "quien es" y
 * pasa a ser "que pasa con esta persona": que turnos tiene, que debe, que documentacion presento y
 * a que otras pantallas se sigue.
 *
 * <h2>1. Una seccion vacia y una seccion prohibida no se ven igual, y esa es la pantalla</h2>
 *
 * <p>El backend <b>recorta por permisos y no rechaza</b>: la seccion cuyo permiso el actor no tiene
 * <b>no se pide</b>, y viaja en `seccionesOmitidas` con el codigo que falta. Devolver 403 sobre la
 * ficha entera por no poder ver la deuda dejaria al profesional sin poder abrir a ningun paciente;
 * omitirla en silencio seria peor, porque la pantalla leeria "sin turnos" donde en realidad dice
 * "no podes ver los turnos".
 *
 * <p>Por eso las omitidas se renderizan como <b>secciones de primera clase</b>, con su titulo y su
 * explicacion, mezcladas visualmente con las que si vinieron. Ponerlas en una nota al pie las
 * convertiria en letra chica, y el hueco que producen es exactamente el que el usuario no puede
 * detectar por su cuenta.
 *
 * <h2>2. Aca no hay nada clinico, y no es que falte</h2>
 *
 * <p>AKINE-04.01 fijo que todo acceso clinico exige justificacion declarada y queda auditado. Una
 * ficha de mostrador que muestre casos al abrirla convertiria ese control en un formalismo. La
 * pantalla lo dice explicitamente en vez de dejar la ausencia como una duda: sin el cartel, quien
 * atiende busca la historia clinica en esta pantalla y concluye que el sistema no la tiene.
 *
 * <h2>3. Las dos bajas son distintas y no se encadenan</h2>
 *
 * <ul>
 *   <li><b>Dar de baja la persona</b> cierra la ficha <b>y su perfil de paciente</b> en la misma
 *       transaccion del backend. El estado "persona cerrada, paciente vigente" no existe, asi que
 *       la pantalla no ofrece hacer las dos cosas en orden: ofrecerlo sugeriria que hay un caso en
 *       el que hace falta.</li>
 *   <li><b>Dar de baja el perfil</b> deja a la persona vigente. Es el caso de RN-M07-006: alguien
 *       que sigue viniendo a actividades no clinicas y ya no es paciente.</li>
 * </ul>
 *
 * <p>Las dos exigen motivo, y las dos usan {@link ConfirmacionConMotivo} <b>con su default</b>
 * —`motivoObligatorio` vale `true`—: la operacion que restringe es la que alguien va a tener que
 * justificar despues. Es al reves que activar el perfil, donde el motivo es opcional y el panel
 * tiene que pasar `false` explicito.
 *
 * <p><b>Ninguna baja borra nada.</b> Los turnos siguen existiendo, las obligaciones se siguen
 * debiendo, los adjuntos se siguen descargando y la historia clinica —si la habia— no se toca. La
 * pantalla lo dice en la confirmacion, porque "dar de baja" en cualquier otro sistema significa
 * otra cosa.
 *
 * <h2>4. El caso que rompe la pantalla</h2>
 *
 * <p>Cambiar de organizacion con la ficha abierta. La persona pertenece a la <b>organizacion</b>:
 * bajo otra, ese id o no existe o es de otra persona. El `effect` de contexto cierra los paneles y
 * recarga, y la lectura responde 404 —que es el 403 disfrazado a proposito, para que probar ids no
 * mida el padron ajeno—. Lo que la pantalla no hace es quedarse mostrando el nombre viejo.
 */
@Component({
  selector: 'app-ficha-de-persona-page',
  imports: [
    AccesoAlPortal,
    AccionesDeFila,
    Alerta,
    Icono,
    NgTemplateOutlet,
    PanelLateral,
    CabeceraDeFicha,
    RouterLink,
    ConfirmacionConMotivo,
    PermisoDirective,
    AvisoEnVivo,
  ],
  templateUrl: './ficha-de-persona-page.html',
  styleUrls: [
    '../../person.css',
    './ficha-de-persona-page.css',
    '../../../../shared/styles/en-vivo.css',
  ],
})
export class FichaDePersonaPage {
  private readonly diaDeLaSede = inject(DiaDeLaSede);
  private readonly coberturasApi = inject(CoberturasApi);
  private readonly contratacion = inject(ContratacionStore);

  /**
   * Coberturas son de KINESIOLOGIA: en un centro de solo actividades la API responde 409 a su
   * lectura y su pantalla no existe, así que ni se pide el afiliado ni se muestra la tarjeta.
   */
  protected readonly conKinesiologia = computed(
    () => this.contratacion.tiene('KINESIOLOGIA') || this.contratacion.enLectura('KINESIOLOGIA'),
  );

  /**
   * El número de afiliado completo (05/12/2026). El resumen del 360 lo trae enmascarado; el
   * mostrador lo necesita entero para validar con la obra social, así que se lee de las coberturas
   * del paciente, como en su pestaña. Si no se puede (sin permiso, no es paciente), queda el
   * enmascarado.
   */
  protected readonly afiliadoCompleto = signal<string | null>(null);

  /** La cobertura principal tal como la lista el padrón: copago y credencial para recepción. */
  protected readonly coberturaDeLista = signal<CoberturaResponse | null>(null);

  private leerAfiliado(personaId: number): void {
    this.afiliadoCompleto.set(null);
    this.coberturaDeLista.set(null);
    this.coberturasApi
      .listar(personaId, 'ACTIVA', this.diaDeLaSede.hoy())
      .pipe(catchError(() => of([] as CoberturaResponse[])))
      .subscribe((lista) => {
        const principal = lista.find((c) => c.principal) ?? lista[0];
        this.afiliadoCompleto.set(principal?.numeroAfiliado || null);
        this.coberturaDeLista.set(principal ?? null);
      });
  }
  private readonly api = inject(PersonApi);
  private readonly turnosDePersona = inject(TurnosDePersonaApi);
  private readonly cobrosDePersona = inject(CobrosDePersonaApi);
  private readonly avisos = inject(AvisosStore);
  private readonly precarga = inject(PrecargaDeFicha);
  private readonly tenantContext = inject(TenantContextStore);
  private readonly flujo = inject(FlujoDeTurnosStore);
  private readonly permisos = inject(PermissionsStore);
  private readonly perfilPropio = inject(PerfilPropioStore);
  private readonly cargadorClinico = inject(CARGADOR_DEL_RESUMEN_CLINICO, { optional: true });

  /** De la ruta. `withComponentInputBinding` lo liga solo. */
  readonly personaId = input.required<string>();
  protected readonly personaIdNumerico = computed(() => Number(this.personaId()));

  protected readonly permisoManage = PERMISO_PACIENTE_MANAGE;
  protected readonly permisoCobro = PERMISO_COBRO_REGISTER;
  protected readonly permisoPase = PERMISO_PASE_READ;
  protected readonly permisoHistoria = PERMISO_HC_READ;
  protected readonly permisoTurnos = PERMISO_TURNO_MANAGE;
  protected readonly permisoAtender = PERMISO_SESION_REGISTER;

  protected readonly documentoEnUnaLinea = documentoEnUnaLinea;
  protected readonly nombreCompleto = nombreCompleto;
  protected readonly perfilEnPalabras = perfilEnPalabras;
  protected readonly personaInactiva = personaInactiva;
  protected readonly nombreDeSeccion = nombreDeSeccion;

  /** El icono del titulo de cada tarjeta del resumen. */
  protected iconoDeSeccion(seccion: string | undefined): NombreDeIcono {
    switch (seccion) {
      case 'economia':
        return 'economia';
      case 'coberturas':
        return 'contratacion';
      case 'turnos':
        return 'calendario';
      default:
        return 'info';
    }
  }
  protected readonly omisionEnPalabras = omisionEnPalabras;
  protected readonly etiquetaDeIndicador = etiquetaDeIndicador;
  protected readonly valorDeIndicador = valorDeIndicador;
  protected readonly hitoEnPalabras = (hito: HitoResponse): string =>
    hitoEnPalabras(hito, this.diaDeLaSede.zona());
  protected readonly nombreDeCategoria = nombreDeCategoria;
  protected readonly fechaEnPalabras = (valor: string | undefined | null): string =>
    fechaEnPalabras(valor, this.diaDeLaSede.zona());
  /** La seccion de coberturas (B-5) se pinta con forma propia; las demas, con la generica. */
  protected readonly seccionCoberturas = SECCION_COBERTURAS;
  protected readonly coberturaDelResumen = coberturaDelResumen;
  protected readonly seccionTurnos = SECCION_TURNOS;

  /**
   * Los proximos turnos, que no vienen en el resumen. `null` mientras no hay nada que mostrar: sin
   * sede elegida, sin leer todavia o sin `turno:read`, y en ese caso la seccion ya figura omitida.
   */
  protected readonly proximos = signal<TurnosDePersona | null>(null);
  /** La lectura fallo por otra cosa que el permiso: "sin turnos" mentiria, y se dice. */
  protected readonly errorDeProximos = signal(false);
  /** Sin sede o sin `turno:read` no hay próximo turno que mostrar: la tarjeta no aparece. */
  protected readonly sinProximos = signal(false);
  private pedidoDeProximos: Subscription | null = null;
  private pedidoDeResumen: Subscription | null = null;

  // ------------------------------------------------------------------ En vivo

  /** Lo que acaba de mover un cambio en vivo. */
  protected readonly marcadas = new MarcasTemporales<'saldo' | 'turno'>();
  private readonly turnosNuevos = new MarcasTemporales<number>();
  protected readonly aviso = signal<AvisoFlotante | null>(null);
  /** Separados: un turno y un cobro que entran juntos no se cancelan el aviso. */
  private avisoDeCobroPendiente?: Subscription;
  private avisoDeTurnoPendiente?: Subscription;

  protected readonly resumen = signal<ResumenDePersonaResponse | null>(null);
  protected readonly cargando = signal(true);
  protected readonly errorDeCarga = signal<string | null>(null);
  protected readonly faltaContexto = signal(false);

  protected readonly baja = signal<TipoDeBaja | null>(null);
  protected readonly enviando = signal(false);
  protected readonly errorAccion = signal<string | null>(null);
  protected readonly causaAccion = signal<CausaPersona | null>(null);

  protected readonly hayQueRecargar = computed(() => hayQueRecargar(this.causaAccion()));

  protected readonly persona = computed<PersonaResponse | null>(
    () => this.resumen()?.persona ?? null,
  );

  /** La persona ya leida y sin error: recien ahi la banda ofrece sus acciones. */
  protected readonly fichaLista = computed(() =>
    this.cargando() || this.errorDeCarga() !== null ? null : this.persona(),
  );

  protected readonly secciones = computed<readonly SeccionResponse[]>(
    () => this.resumen()?.secciones ?? [],
  );

  protected readonly omitidas = computed(() => this.resumen()?.seccionesOmitidas ?? []);
  /**
   * El profesional no ve saldo, cobertura ni documentos en su Resumen: avisarle que no tiene
   * permiso para una sección que su vista no muestra es ruido. Solo queda el aviso del turno.
   */
  protected readonly omitidasVisibles = computed(() =>
    this.vistaProfesional()
      ? this.omitidas().filter((o) => o.seccion === this.seccionTurnos)
      : this.omitidas(),
  );

  protected readonly totalDeAdjuntos = computed(() => this.resumen()?.adjuntosTotal ?? 0);

  /**
   * El recuento de adjuntos por categoria, como lista y ordenado.
   *
   * <p>El contrato lo entrega como mapa, y un mapa no tiene orden garantizado: renderizarlo tal
   * cual haria que las categorias bailen entre dos cargas de la misma ficha. Se ordena por nombre
   * de categoria, que es estable y no depende de cuantos documentos haya.
   */
  protected readonly adjuntosPorCategoria = computed<readonly ConteoPorCategoria[]>(() => {
    const mapa = this.resumen()?.adjuntosPorCategoria ?? {};
    return Object.entries(mapa)
      .map(([categoria, cantidad]) => ({ categoria, cantidad }))
      .sort((a, b) => a.categoria.localeCompare(b.categoria));
  });

  /** URL de la ficha: a ella vuelven los destinos del Resumen («Volver al Resumen»). */
  protected readonly urlDelResumen = computed(() => `/pacientes/${this.personaId()}`);
  /** Estado de navegación de todo enlace del Resumen hacia otra pantalla (maqueta 11/12/2026). */
  protected readonly origen = computed(() => conOrigen('Volver al Resumen', this.urlDelResumen()));

  /**
   * Profesional si lee la historia clínica y la persona es paciente; si no, recepción (BRIEF,
   * decisión 1). Mientras los permisos no cargaron se asume recepción: lo clínico nunca aparece
   * por defecto.
   */
  protected readonly vistaProfesional = computed(
    () => this.persona()?.esPaciente === true && this.permisos.tiene(PERMISO_HC_READ),
  );

  /** Rutas hermanas, absolutas: un `..` depende de donde este montada la pantalla. */
  protected readonly rutaDocumentos = computed(
    () => `/pacientes/${this.personaId()}/documentos` as const,
  );
  /** La historia se pide por persona: es la misma URL tenga o no historia abierta todavia. */
  protected readonly rutaHistoriaClinica = computed(
    () => `/historia-clinica/personas/${this.personaId()}` as const,
  );
  protected readonly rutaDatos = computed(() => `/pacientes/${this.personaId()}/datos` as const);
  protected readonly rutaCoberturas = computed(
    () => `/pacientes/${this.personaId()}/coberturas` as const,
  );
  protected readonly rutaAutorizaciones = computed(
    () => `/pacientes/${this.personaId()}/autorizaciones` as const,
  );
  protected readonly rutaCuentaCorriente = computed(
    () => `/pacientes/${this.personaId()}/cuenta-corriente` as const,
  );

  /** La sección del 360 con esa clave, o `null` si no vino (sin permiso o sin módulo). */
  protected seccion(clave: string): SeccionResponse | null {
    return this.secciones().find((s) => s.seccion === clave) ?? null;
  }

  protected omitida(clave: string): boolean {
    return this.omitidas().some((o) => o.seccion === clave);
  }

  protected readonly proximoTurno = computed(() => this.proximos()?.turnos?.[0] ?? null);

  /** El día de la sede de un instante (`aaaa-mm-dd`), para compararlo con «hoy». */
  private diaDe(instante: string | undefined): string | null {
    const fecha = instante ? new Date(instante) : null;
    if (fecha === null || Number.isNaN(fecha.getTime())) {
      return null;
    }
    const zona = this.proximos()?.timezone || undefined;
    try {
      return new Intl.DateTimeFormat('en-CA', { timeZone: zona }).format(fecha);
    } catch {
      return null;
    }
  }

  /** El primer turno de hoy que sigue en pie. Si hay uno, la tarjeta es «Turno de hoy». */
  protected readonly turnoDeHoy = computed(() => {
    const hoy = this.diaDeLaSede.hoy();
    return (
      this.proximos()?.turnos?.find(
        (fila) =>
          this.diaDe(fila.turno?.inicio) === hoy &&
          fila.turno?.estado !== 'CANCELADO' &&
          fila.turno?.estado !== 'AUSENTE',
      ) ?? null
    );
  });
  /** El turno que muestra la tarjeta: el de hoy o, si no hay, el próximo. */
  protected readonly turnoMostrado = computed(() => this.turnoDeHoy() ?? this.proximoTurno());
  protected readonly tituloDelTurno = computed(() =>
    this.turnoDeHoy() === null ? 'Próximo turno' : 'Turno de hoy',
  );
  /** Con turno hoy con quien mira la ficha: «Atender». Si no: «Atender sin turno». */
  protected readonly turnoDeHoyPropio = computed(() => {
    const fila = this.turnoDeHoy();
    const yo = this.perfilPropio.membershipId();
    return fila?.turno?.id !== undefined && yo !== null && fila.turno.profesionalId === yo
      ? fila
      : null;
  });
  protected readonly rutaDeAtencion = computed<readonly (string | number)[]>(() => {
    const id = this.turnoDeHoyPropio()?.turno?.id;
    return id === undefined ? ['/atencion', 'sin-turno'] : ['/atencion', 'turnos', id];
  });
  /** La lectura de turnos ya terminó (bien, mal o sin permiso): recién ahí se decide «Atender». */
  protected readonly turnosListos = computed(
    () => this.proximos() !== null || this.errorDeProximos() || this.sinProximos(),
  );
  protected readonly accionesListas = computed(
    () => this.fichaLista() !== null && (!this.vistaProfesional() || this.turnosListos()),
  );
  protected readonly rutaDeCobro = computed(
    () => `/pacientes/${this.personaId()}/cuenta-corriente/cobrar` as const,
  );

  /** «Hoy · 15:30» o «Jue 17/12 · 15:30», en la zona de la sede. */
  protected cuandoEnCorto(inicio: string | undefined): string {
    const hora = formatearHora(inicio, this.proximos()?.timezone);
    if (hora === null || !inicio) {
      return 'Sin fecha';
    }
    if (this.diaDe(inicio) === this.diaDeLaSede.hoy()) {
      return `Hoy · ${hora}`;
    }
    const [, mes, dia] = (this.diaDe(inicio) ?? '').split('-');
    const semana = new Date(inicio)
      .toLocaleDateString('es-AR', {
        weekday: 'short',
        timeZone: this.proximos()?.timezone || undefined,
      })
      .replace('.', '');
    return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${dia}/${mes} · ${hora}`;
  }

  /** «Sesión de kinesiología · con vos · Sede Centro»: oferta, quién atiende y sede. */
  protected detalleDelTurno(fila: {
    profesionalNombre?: string;
    turno?: { ofertaNombre?: string; profesionalId?: number };
  }): string {
    const yo = this.perfilPropio.membershipId();
    const quien =
      fila.turno?.profesionalId !== undefined &&
      fila.turno.profesionalId === yo &&
      this.vistaProfesional()
        ? 'con vos'
        : fila.profesionalNombre;
    return [fila.turno?.ofertaNombre, quien, this.tenantContext.context()?.consultorioName]
      .filter((parte) => !!parte)
      .join(' · ');
  }
  protected readonly turnosRestantes = computed(() =>
    Math.max(0, (this.proximos()?.turnos?.length ?? 0) - 1),
  );

  /** El turno de la tarjeta acaba de entrar. */
  protected readonly turnoEsNuevo = computed(() => {
    const id = this.turnoMostrado()?.turno?.id;
    return id !== undefined && this.turnosNuevos.tiene(id);
  });
  protected readonly turnoMarcado = computed(
    () => this.marcadas.tiene('turno') || this.turnoEsNuevo(),
  );

  private readonly indicadorDeDeuda = computed(
    () => this.seccion('economia')?.indicadores?.find((i) => i.clave === 'deuda-total') ?? null,
  );
  protected readonly deuda = computed(() => this.indicadorDeDeuda()?.importe ?? 0);
  protected readonly deudaEnPalabras = computed(() =>
    importeEnPalabras(this.deuda(), this.indicadorDeDeuda()?.moneda),
  );

  private readonly coberturas = computed(() => {
    const seccion = this.seccion(SECCION_COBERTURAS);
    return seccion ? this.hitosDe(seccion).map((hito) => coberturaDelResumen(hito)) : [];
  });
  protected readonly coberturaPrincipal = computed(
    () => this.coberturas().find((c) => c.principal) ?? this.coberturas()[0] ?? null,
  );
  protected readonly otrasCoberturas = computed(() => Math.max(0, this.coberturas().length - 1));

  /** Copago por sesión de la cobertura principal, o `null` si no tiene. */
  protected readonly copago = computed(() => {
    const cobertura = this.coberturaDeLista();
    return cobertura?.copago ? importeEnPalabras(cobertura.copago, cobertura.moneda) : null;
  });
  /** «Vence el 30/11/2026» / «Vencida el …», solo si la lista del padrón trae la fecha. */
  protected readonly credencialDeRecepcion = computed(() => {
    const cobertura = this.coberturaDeLista();
    return cobertura?.credencialVigenciaHasta
      ? credencialEnPalabras(cobertura).replace('Vigente hasta el', 'Vence el')
      : null;
  });
  /** La principal tiene la credencial vencida, según el resumen o según la lista del padrón. */
  protected readonly credencialVencida = computed(
    () =>
      this.coberturaPrincipal()?.credencialVencida === true ||
      this.coberturaDeLista()?.credencialVencida === true,
  );
  protected readonly financiadorDeLaCobertura = computed(() => {
    const cobertura = this.coberturaPrincipal();
    return cobertura !== null && cobertura.financiador !== 'Particular'
      ? cobertura.financiador
      : null;
  });

  /** Lo que la ficha sabe de la cobertura y va a «Para hoy» del resumen clínico. */
  private readonly avisosDeCobertura = computed<readonly AvisoDelResumen[]>(() =>
    this.coberturas().some((c) => c.credencialVencida)
      ? [
          {
            texto: 'Credencial de la obra social vencida',
            requiereAccion: true,
            ruta: ['/pacientes', this.personaIdNumerico(), 'coberturas'],
          },
        ]
      : [],
  );
  /** El turno del profesional va como una línea dentro del caso, no como tarjeta. */
  private readonly lineaDeTurno = computed<LineaDeTurnoDelResumen | undefined>(() => {
    if (this.omitida(SECCION_TURNOS) || this.sinProximos()) {
      return undefined;
    }
    if (this.errorDeProximos()) {
      return { tipo: 'error' };
    }
    if (this.proximos() === null) {
      return undefined;
    }
    const fila = this.turnoMostrado();
    return fila
      ? {
          tipo: 'turno',
          rotulo: this.tituloDelTurno(),
          cuando: this.cuandoEnCorto(fila.turno?.inicio),
          ...(this.turnoMarcado() ? { recien: true } : {}),
          ...(this.turnoEsNuevo() ? { nuevo: true } : {}),
        }
      : { tipo: 'sin-turno' };
  });

  protected readonly entradasClinicas = computed<Record<string, unknown>>(() => {
    const entradas: EntradasDelResumenClinico = {
      personaId: this.personaIdNumerico(),
      avisosExtra: this.avisosDeCobertura(),
      financiador: this.financiadorDeLaCobertura(),
      urlDelResumen: this.urlDelResumen(),
      turno: this.lineaDeTurno(),
      alVerElTurno: () => this.verTurno(this.turnoMostrado()?.turno?.id),
    };
    return { ...entradas };
  });

  /** El resumen clínico: lo carga el puente del token, sin que person importe de clinical. */
  protected readonly componenteClinico = signal<Type<unknown> | null>(null);
  protected readonly errorDelComponenteClinico = signal(false);

  /**
   * Dónde va el resumen clínico. Se crea a mano y no con `NgComponentOutlet`: esa directiva no la
   * usa nadie más y su código cae en el bundle inicial, que está al límite del presupuesto.
   */
  private readonly anclaClinica = viewChild('anclaClinica', { read: ViewContainerRef });
  private instanciaClinica: ComponentRef<unknown> | null = null;

  private tipoMontado: Type<unknown> | null = null;

  private readonly montaElResumenClinico = effect(() => {
    const ancla = this.anclaClinica();
    const tipo = this.componenteClinico();
    const entradas = this.entradasClinicas();
    untracked(() => {
      if (!ancla || !tipo) {
        this.instanciaClinica?.destroy();
        this.instanciaClinica = null;
        this.tipoMontado = null;
        return;
      }
      if (this.instanciaClinica === null || this.tipoMontado !== tipo) {
        this.instanciaClinica?.destroy();
        ancla.clear();
        this.instanciaClinica = ancla.createComponent(tipo);
        this.tipoMontado = tipo;
      }
      for (const [clave, valor] of Object.entries(entradas)) {
        this.instanciaClinica.setInput(clave, valor);
      }
    });
  });

  protected cargarComponenteClinico(): void {
    if (this.cargadorClinico === null) {
      return;
    }
    this.errorDelComponenteClinico.set(false);
    this.cargadorClinico().then(
      (tipo) => this.componenteClinico.set(tipo),
      () => this.errorDelComponenteClinico.set(true),
    );
  }

  protected readonly categoriasEnPalabras = computed(() =>
    this.adjuntosPorCategoria()
      .map((c) => `${c.cantidad} ${nombreDeCategoria(c.categoria).toLowerCase()}`)
      .join(' · '),
  );

  /**
   * Lo que falta o está vencido. Un dato vacío no es un error (una persona sin DNI es un caso
   * previsto), pero el mostrador tiene que verlo de una para pedirlo.
   */
  protected readonly pendientes = computed<readonly Pendiente[]>(() => {
    const persona = this.persona();
    if (persona === null || personaInactiva(persona)) {
      return [];
    }
    const editar = { ruta: '/pacientes', query: { editar: this.personaId() }, accion: 'Completar' };
    const lista: Pendiente[] = [];
    if (persona.numeroDocumento === undefined) {
      lista.push({ texto: 'Falta el documento', ...editar });
    }
    if (!persona.telefono) {
      lista.push({ texto: 'Falta el teléfono', ...editar });
    }
    if (!persona.fechaNacimiento) {
      lista.push({ texto: 'Falta la fecha de nacimiento', ...editar });
    }
    // En la vista del profesional la credencial vencida va a «Para hoy» del resumen clínico.
    if (
      !this.vistaProfesional() &&
      this.conKinesiologia() &&
      this.coberturas().some((c) => c.credencialVencida)
    ) {
      lista.push({
        texto: 'Credencial de la obra social vencida',
        accion: 'Ver coberturas',
        ruta: this.rutaCoberturas(),
        query: null,
      });
    }
    if (this.deuda() > 0) {
      lista.push({
        texto: `Saldo pendiente de ${this.deudaEnPalabras()}`,
        accion: 'Cobrar',
        ruta: this.rutaCuentaCorriente(),
        query: null,
      });
    }
    return lista;
  });

  protected readonly cabecera = cabeceraDePersona(() => ({
    personaId: this.personaId(),
    persona: this.persona(),
    actual: 'ficha',
  }));
  /** Pases de la persona (M29): ruta de `activity`, aca solo la URL. */
  protected readonly rutaPases = computed(() => `/pacientes/${this.personaId()}/pases` as const);

  constructor() {
    const enVivo = inject(CambiosEnVivo);
    const deEstaPersona = filter((c: CambioEnVivo) =>
      c.personaIds.includes(this.personaIdNumerico()),
    );
    enVivo
      .cambios('cobros')
      .pipe(deEstaPersona, juntar(400), takeUntilDestroyed())
      .subscribe((lote) => this.alCambiarCobros(lote));
    enVivo
      .cambios('turnos')
      .pipe(deEstaPersona, juntar(400), takeUntilDestroyed())
      .subscribe((lote) => this.alCambiarTurnos(lote));
    enVivo.reconectado.pipe(takeUntilDestroyed()).subscribe(() => {
      this.releerResumen();
      this.cargarProximos(true);
    });
    inject(DestroyRef).onDestroy(() => this.olvidarLoEnVivo());
    // Lo de una persona o una sede no puede quedar marcado ni avisado en otra.
    effect(() => {
      this.personaId();
      this.tenantContext.claveDeContexto();
      untracked(() => this.olvidarLoEnVivo());
    });

    effect(() => {
      // Las dos dependencias son explicitas: la persona de la URL y el contexto de trabajo.
      // Cambiar de organizacion con la ficha abierta tiene que recargar, no dejar el nombre viejo
      // en pantalla mientras el id ya significa otra cosa.
      this.personaId();
      this.tenantContext.contextEpoch();
      untracked(() => {
        this.cerrarPaneles();
        this.cargar();
        this.proximos.set(null);
        this.cargarProximos();
      });
    });

    // «Atender» necesita saber quién mira la ficha.
    effect(() => {
      if (this.vistaProfesional()) {
        untracked(() => this.perfilPropio.asegurarCargado());
      }
    });

    // El resumen clínico se baja solo para el profesional y una vez.
    effect(() => {
      if (this.vistaProfesional() && untracked(() => this.componenteClinico() === null)) {
        untracked(() => this.cargarComponenteClinico());
      }
    });

    // Lo que hace el flujo se ve en el lugar: la lista y los indicadores de la seccion, sin el
    // "Cargando" de la ficha entera ni mover el scroll.
    let primera = true;
    effect(() => {
      this.flujo.cambios();
      if (primera) {
        primera = false;
        return;
      }
      untracked(() => {
        this.releerResumen();
        this.cargarProximos(true);
      });
    });
  }

  protected cargar(): void {
    const id = this.identificador();
    if (id === null) {
      // Un `personaId` que no es un numero solo llega por una URL escrita a mano. No se manda la
      // peticion: el backend responderia 400 y el mensaje hablaria de un parametro, no de lo que
      // el usuario hizo.
      this.cargando.set(false);
      this.errorDeCarga.set('La dirección no identifica a ninguna persona del padron.');
      return;
    }

    this.cargando.set(true);
    this.errorDeCarga.set(null);
    this.faltaContexto.set(false);

    // En la primera carga el resumen ya puede venir pedido desde la ruta (AKINE-LCP).
    this.pedidoDeResumen?.unsubscribe();
    this.pedidoDeResumen = (this.precarga.tomar(id) ?? this.api.resumen(id)).subscribe({
      next: (resumen) => {
        this.resumen.set(resumen);
        this.cargando.set(false);
        if (resumen.persona?.esPaciente && this.conKinesiologia()) {
          this.leerAfiliado(id);
        }
      },
      error: (error: unknown) => {
        const traducido = traducirErrorPersona(error);
        this.cargando.set(false);
        this.errorDeCarga.set(traducido.mensaje);
        this.faltaContexto.set(traducido.causa === 'sin-contexto');
      },
    });
  }

  // -------------------------------------------------------------------------------------
  // Turnos
  // -------------------------------------------------------------------------------------

  protected nuevoTurno(): void {
    const id = this.identificador();
    if (id !== null) {
      this.flujo.nuevoTurno({ origen: 'PACIENTE', personaId: id });
    }
  }

  protected verTurno(turnoId: number | undefined, vista?: VistaInicialDeTurno): void {
    if (turnoId !== undefined) {
      this.flujo.verTurno(turnoId, vista);
    }
  }

  /** Fecha y hora en la zona de la respuesta: la de la sede, no la del navegador. */
  protected cuandoEs(inicio: string | undefined): string {
    return formatearInstante(inicio, this.proximos()?.timezone) ?? 'Sin fecha';
  }

  /** En silencio (un cambio en vivo) la tarjeta se queda como esta mientras llega y ante un fallo. */
  protected cargarProximos(enSilencio = false): void {
    const id = this.identificador();
    const consultorioId = this.tenantContext.consultorioId();
    const silencioso = enSilencio && this.proximos() !== null;
    this.pedidoDeProximos?.unsubscribe();
    if (!silencioso) {
      this.errorDeProximos.set(false);
      this.sinProximos.set(false);
    }
    if (id === null || consultorioId === null) {
      this.proximos.set(null);
      this.sinProximos.set(true);
      return;
    }

    this.pedidoDeProximos = this.turnosDePersona.proximos(consultorioId, id).subscribe({
      next: (proximos) => {
        const antes = this.firmaDelTurno();
        this.proximos.set(proximos);
        if (silencioso && this.firmaDelTurno() !== antes) {
          this.marcadas.marcar(['turno']);
        }
      },
      error: (error: unknown) => {
        // Un corte no vacia la tarjeta; haber perdido el permiso, si.
        if (silencioso && !esSinPermiso(error)) {
          return;
        }
        this.proximos.set(null);
        this.errorDeProximos.set(!esSinPermiso(error));
        this.sinProximos.set(esSinPermiso(error));
      },
    });
  }

  /** Sin "Cargando" ni mover el scroll: se cambia lo que vino y se marca el saldo si se movio. */
  private releerResumen(): void {
    const id = this.identificador();
    if (this.cargando()) {
      // Lo que esta en vuelo puede ser anterior al cambio: se vuelve a pedir.
      this.cargar();
      return;
    }
    if (id !== null) {
      this.pedidoDeResumen?.unsubscribe();
      this.pedidoDeResumen = this.api.resumen(id).subscribe({
        next: (resumen) => {
          const antes = this.resumen() === null ? null : this.deuda();
          this.resumen.set(resumen);
          if (antes !== null && this.deuda() !== antes) {
            this.marcadas.marcar(['saldo']);
          }
        },
        error: () => undefined, // La ficha ya esta en pantalla: un indicador viejo no la tira.
      });
    }
  }

  // -------------------------------------------------------------------------------------
  // Cambios en vivo
  // -------------------------------------------------------------------------------------

  private alCambiarCobros(lote: readonly CambioEnVivo[]): void {
    this.releerResumen();
    const ajenos = lote.filter((c) => c.tipo === 'alta' && !c.propio).flatMap((c) => c.ids);
    const consultorioId = this.tenantContext.consultorioId();
    const id = this.identificador();
    if (ajenos.length === 0 || consultorioId === null || id === null) {
      return;
    }
    this.avisoDeCobroPendiente?.unsubscribe();
    this.avisoDeCobroPendiente = this.cobrosDePersona
      .listar(consultorioId, id)
      .pipe(catchError(() => of([])))
      .subscribe((cobros) => {
        const entraron = cobros.filter((c) => ajenos.includes(c.id!) && c.estado !== 'ANULADO');
        if (entraron.length > 0) {
          this.aviso.set(
            avisoDeCobros(
              entraron,
              (c) => importeEnPalabras(c.total, c.moneda),
              this.diaDeLaSede.zona(),
              this.diaDeLaSede.hoy(),
            ),
          );
        }
      });
  }

  private alCambiarTurnos(lote: readonly CambioEnVivo[]): void {
    this.releerResumen();
    this.cargarProximos(true);
    const altas = lote.filter((c) => c.tipo === 'alta');
    this.turnosNuevos.marcar(altas.flatMap((c) => c.ids));
    const ajenos = altas.filter((c) => !c.propio).flatMap((c) => c.ids);
    const consultorioId = this.tenantContext.consultorioId();
    if (ajenos.length === 0 || consultorioId === null) {
      return;
    }
    this.avisoDeTurnoPendiente?.unsubscribe();
    this.avisoDeTurnoPendiente = forkJoin(
      ajenos.map((turnoId) =>
        // Sin permiso para leerlo (o ya no esta): de ese no se avisa.
        this.turnosDePersona.ver(consultorioId, turnoId).pipe(catchError(() => of(null))),
      ),
    ).subscribe((turnos) => {
      const leidos = turnos.filter((t) => t !== null);
      if (leidos.length > 0) {
        this.aviso.set(this.avisoDeTurnos(leidos));
      }
    });
  }

  private avisoDeTurnos(turnos: readonly TurnoDelDia[]): AvisoFlotante {
    if (turnos.length > 1) {
      return {
        titulo: `Entraron ${turnos.length} turnos nuevos`,
        detalle: 'La ficha ya está actualizada.',
      };
    }
    const turno = turnos[0];
    const profesional = turno.operativo?.profesionalNombre;
    return {
      titulo: `Turno nuevo: ${this.diaYHora(turno.inicio)}`,
      detalle: [profesional ? `Con ${profesional}` : null, turno.ofertaNombre]
        .filter(Boolean)
        .join(' · '),
    };
  }

  /** «Jueves 17/12 a las 15:30», como el aviso de la agenda, en la zona de la sede. */
  private diaYHora(inicio: string | undefined): string {
    const zona = this.proximos()?.timezone || this.diaDeLaSede.zona() || undefined;
    const cuando = new Date(inicio ?? '');
    if (Number.isNaN(cuando.getTime())) {
      return 'sin fecha';
    }
    const semana = cuando.toLocaleDateString('es-AR', { weekday: 'long', timeZone: zona });
    const [, mes, dia] = hoyEnZona(zona ?? '', cuando).split('-');
    return `${semana.charAt(0).toUpperCase()}${semana.slice(1)} ${dia}/${mes} a las ${formatearHora(inicio, zona)}`;
  }

  /** Lo que la tarjeta del turno dice; si cambia en una relectura, se marca. */
  private firmaDelTurno(): string {
    const fila = this.turnoMostrado();
    return [
      fila?.turno?.id,
      fila?.turno?.inicio,
      fila?.turno?.estado,
      fila?.turno?.ofertaNombre,
      fila?.profesionalNombre,
      this.turnosRestantes(),
    ].join('|');
  }

  private olvidarLoEnVivo(): void {
    this.avisoDeCobroPendiente?.unsubscribe();
    this.avisoDeTurnoPendiente?.unsubscribe();
    this.marcadas.limpiar();
    this.turnosNuevos.limpiar();
    this.aviso.set(null);
  }

  // -------------------------------------------------------------------------------------
  // Bajas
  // -------------------------------------------------------------------------------------

  protected abrirBaja(tipo: TipoDeBaja): void {
    this.limpiarAvisos();
    this.baja.set(tipo);
  }

  protected confirmarBajaDePersona(motivo: string): void {
    const persona = this.persona();
    const id = this.identificador();
    if (persona === null || id === null) {
      return;
    }

    this.enviando.set(true);
    this.limpiarAvisos();

    // La version es obligatoria en el contrato y opcional en el generado. Ausente se manda 0, que
    // produce el 409 de concurrencia en vez de pisar el cambio ajeno en silencio: mismo criterio
    // que la edicion del padron.
    this.api.darDeBaja(id, motivo, persona.version ?? 0).subscribe({
      next: (actualizada) => {
        this.terminar(`${nombreCompleto(actualizada)} quedó dada de baja del padrón`, {
          descripcion:
            'No se borro nada: sus turnos, sus deudas y sus documentos se siguen consultando.',
        });
      },
      error: (error: unknown) => this.fallo(error),
    });
  }

  protected confirmarBajaDePerfil(motivo: string): void {
    const id = this.identificador();
    if (id === null) {
      return;
    }

    this.enviando.set(true);
    this.limpiarAvisos();

    this.api.darDeBajaPerfil(id, motivo).subscribe({
      next: (actualizada) => {
        this.terminar(`${nombreCompleto(actualizada)} ya no tiene perfil de paciente`, {
          descripcion:
            'Su ficha sigue vigente: puede seguir participando de actividades no clínicas.',
        });
      },
      error: (error: unknown) => this.fallo(error),
    });
  }

  protected cerrarPaneles(): void {
    this.baja.set(null);
    this.limpiarAvisos();
  }

  // -------------------------------------------------------------------------------------
  // Apoyo
  // -------------------------------------------------------------------------------------

  /** Hitos de una seccion. Vacio cuando la seccion vino sin ninguno, que es un caso normal. */
  protected hitosDe(seccion: SeccionResponse): readonly HitoResponse[] {
    return seccion.hitos ?? [];
  }

  /**
   * El `personaId` de la URL como numero, o `null`.
   *
   * <p>Se valida en vez de confiar: la URL la escribe cualquiera, y un `Number('abc')` da `NaN`
   * que despues viaja como `/personas/NaN`.
   */
  private identificador(): number | null {
    const crudo = Number(this.personaId());
    return Number.isInteger(crudo) && crudo > 0 ? crudo : null;
  }

  private terminar(titulo: string, opciones: OpcionesDeAviso): void {
    this.enviando.set(false);
    this.cerrarPaneles();
    this.avisos.exito(titulo, opciones);
    // La ficha se relee entera y no se parchea con la respuesta: la baja de la persona tambien
    // cierra su perfil, y las secciones que aportan otros modulos pueden haber cambiado.
    this.cargar();
  }

  private fallo(error: unknown): void {
    this.enviando.set(false);
    const traducido = traducirErrorPersona(error);
    this.errorAccion.set(traducido.mensaje);
    this.causaAccion.set(traducido.causa);
  }

  private limpiarAvisos(): void {
    this.errorAccion.set(null);
    this.causaAccion.set(null);
  }
}
