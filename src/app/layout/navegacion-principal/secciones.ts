import { RUTA_HORARIOS } from '../../features/resource/models/rutas-de-horarios';
import {
  RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA,
  RUTA_CATALOGO_FINANCIADORES_DE_PLATAFORMA,
  RUTA_INICIO_DE_PLATAFORMA,
  RUTA_CONSUMO_DE_IA_DE_PLATAFORMA,
  RUTA_PAGOS_DE_PLATAFORMA,
  RUTA_SOLICITUDES_DE_CENTROS_DE_PLATAFORMA,
  RUTA_PRECIOS_DE_PLATAFORMA,
  RUTA_REPORTE_DE_PLATAFORMA,
  RUTA_SOLICITUDES_DE_PLATAFORMA,
  RUTA_SUSCRIPCIONES_DE_PLATAFORMA,
} from '../../features/platform/models/rutas-de-plataforma';
import {
  PERMISO_BIBLIOTECA_CONSULTAR,
  PERMISO_ASISTENTE_USE,
  PERMISO_AUDITORIA_READ,
  PERMISO_BIBLIOTECA_MANAGE,
  PERMISO_CAJA_OPERATE,
  PERMISO_CATALOGO_READ,
  PERMISO_CLASE_READ,
  PERMISO_COBRO_REGISTER,
  PERMISO_COLABORADOR_READ,
  PERMISO_CONVENIO_READ,
  PERMISO_INSCRIPCION_READ,
  PERMISO_PACIENTE_READ,
  PERMISO_REPORTE_READ,
  PERMISO_SESION_REGISTER,
  PERMISO_TENANT_READ,
  PERMISO_TENANT_UPDATE,
} from '../../core/models/permisos';
import { RUTA_CLASES } from '../../features/activity/models/rutas-de-clases';
import { RUTA_MI_PERFIL, RUTA_PREFERENCIAS } from '../../features/cuenta/models/rutas-de-cuenta';
import { NombreDeIcono } from '../../shared/components/icono/icono';
import { FuncionIa } from '../../core/services/funciones-ia.store';
import { ServicioContratable } from '../../core/services/contratacion.store';
import { ContadorDePlataforma } from '../../core/services/contadores-de-plataforma.store';
import { ContadorDelCentro } from '../../core/services/contadores-del-centro.store';

/** Una entrada de la navegacion principal. */
export interface Seccion {
  readonly etiqueta: string;

  readonly ruta: string;

  /** Ícono de la entrada dentro de su grupo (01/12/2026, consola de plataforma). */
  readonly icono?: NombreDeIcono;

  /**
   * Permisos de los que al menos uno tiene que estar presente para mostrar la entrada. Sin
   * `permisos`, la seccion se ve con solo tener contexto.
   */
  readonly permisos?: readonly string[];

  /**
   * Otras rutas que se ven como esta seccion: pantallas que son pestañas suyas pero viven bajo otra
   * raiz (la politica de enmienda es de `/atencion` y se llega desde Organizacion).
   */
  readonly tambien?: readonly string[];

  /**
   * Funcion de IA de la que depende la pantalla: si el centro la apago, o el servidor no la ofrece,
   * la seccion no se muestra (Organizacion → Inteligencia artificial).
   */
  readonly funcionIa?: FuncionIa;

  /**
   * Servicio contratado del que depende la pantalla (18/11/2026): un centro de solo actividades no
   * ve la parte clinica, y uno de solo kinesiologia no ve las clases.
   */
  readonly servicio?: ServicioContratable;

  /**
   * Numero que la barra muestra en una insignia junto al enlace (consola de plataforma, 19/11/2026).
   * Lo resuelve `ContadoresDePlataformaStore`; con cero o sin dato no se dibuja.
   */
  readonly contador?: ContadorDePlataforma | ContadorDelCentro;
}

/** Un grupo de secciones con su rotulo. Un grupo sin secciones visibles no se dibuja. */
export interface GrupoDeSecciones {
  readonly etiqueta: string;

  /** Icono del grupo en la barra. Un grupo con una sola seccion visible lo presta a su enlace. */
  readonly icono: NombreDeIcono;

  readonly secciones: readonly Seccion[];
}

/**
 * Las secciones de AKINE agrupadas por tarea, en el orden en que se muestran (UX-01, grupos y
 * nombres del canvas "AKINE · Pantallas" del 22/10/2026).
 *
 * <p>El orden sigue el dia de un centro: lo que el mostrador usa cien veces por dia va arriba
 * (Operacion), lo que el administrador configura una vez por mes va abajo (Configuracion). La
 * consola de plataforma no esta aca: no es una seccion del centro y la plantilla la agrega al pie
 * solo para `PLATFORM_ADMIN`.
 *
 * <h2>De donde sale el permiso de cada una</h2>
 *
 * <p>De ningun lado que no sea el archivo de rutas de la propia feature. Para cada seccion se
 * miro que `canActivate` lleva la ruta <b>que este enlace abre</b> —no una hermana ni una
 * hija—, y el permiso es el que ese `permissionGuard` exige. Adivinarlo tiene las dos formas
 * de estar mal: de mas, y el enlace lleva a un `403`; de menos, y la seccion desaparece para
 * quien si podia entrar.
 *
 * <ul>
 *   <li><b>Agenda</b> — `scheduling.routes.ts`: solo `contextGuard`. Consultar la agenda lo
 *       hace cualquiera que atienda; `turno:manage` gobierna el boton de reservar y eso lo
 *       resuelve la pantalla, no este menu.</li>
 *   <li><b>Recepcion del dia</b> — `scheduling.routes.ts`: `permissionGuard(PERMISO_TURNO_READ)`.
 *       Entra a la barra por ser la pantalla mas usada del mostrador; sus hermanas (series,
 *       atencion sin turno) son pestanas de la agenda.</li>
 *   <li><b>Calendario de turnos</b> — `scheduling.routes.ts`:
 *       `permissionGuard(PERMISO_TURNO_READ)`, como la recepcion (DP-45).</li>
 *   <li><b>Pacientes</b> — `person.routes.ts`: `permissionGuard(PERMISO_PACIENTE_READ)` en todas
 *       las rutas (DP-22): la lectura de personas exige `paciente:read`, que el staff tiene y el
 *       paciente no. `paciente:manage` gobierna el alta, que es de la pantalla.</li>
 *   <li><b>Clases, Asistencia</b> (Productos de pack salió del menú el 04/12/2026) — `activity.routes.ts`,
 *       `asistencia.routes.ts`, `pases.routes.ts`: `clase:read`, `inscripcion:read` y
 *       `producto:read` respectivamente.</li>
 *   <li><b>Caja y Egresos</b> — `caja.routes.ts` y `egresos.routes.ts`: `caja:operate`.</li>
 *   <li><b>Presentaciones</b> — `presentaciones.routes.ts`: `cobro:register`.</li>
 *   <li><b>Reportes</b> — `reporting.routes.ts`: `reporte:read` (DP-15).</li>
 *   <li><b>Organizacion</b> — `organization.routes.ts`: la ruta vacia no lleva
 *       `permissionGuard`; sus hijas si, y lo resuelve cada pantalla.</li>
 *   <li><b>Espacios</b> — `resource.routes.ts`: el listado NO lleva `permissionGuard`
 *       (`GET .../espacios` exige solo ser miembro), ni la disponibilidad por periodo. El alta si,
 *       con `consultorio:manage`.</li>
 *   <li><b>Horarios</b> — `horarios.routes.ts`: las <b>cuatro</b> rutas llevan
 *       `permissionGuard(PERMISO_COLABORADOR_READ)`, la ruta vacia incluida.</li>
 *   <li><b>Servicios</b> — `offering.routes.ts`: ninguna lleva `permissionGuard`; las ofertas
 *       (Actividades de la sede) llevan solo `contextGuard`.</li>
 *   <li><b>Catalogo</b> — `catalog.routes.ts`: las tres rutas llevan
 *       `permissionGuard(PERMISO_CATALOGO_READ)` (DP-36).</li>
 *   <li><b>Biblioteca</b> — `biblioteca.routes.ts`: las dos rutas llevan
 *       `permissionGuard(PERMISO_BIBLIOTECA_MANAGE)`, solo del ORG_ADMIN.</li>
 *   <li><b>Consultar biblioteca</b> — `consulta.routes.ts`: la ruta lleva
 *       `permissionGuard(PERMISO_BIBLIOTECA_CONSULTAR)`.</li>
 *   <li><b>Contratacion</b> — `contracting.routes.ts`: todas las rutas llevan
 *       `permissionGuard(PERMISO_CONVENIO_READ)` (DP-36).</li>
 * </ul>
 *
 * <p>Las etiquetas son nombres accesibles que los E2E buscan con `getByRole('link', { name })`
 * (`riesgo-permisos-*`): cambiar una es cambiar el E2E en el mismo PR.
 */
export const GRUPOS: readonly GrupoDeSecciones[] = [
  {
    // Agenda va sola y primera, como enlace directo (04/12/2026). Buscar disponibilidad,
    // Recepción del día, Series de turnos y Lista de espera se abren desde sus pestañas.
    etiqueta: 'Agenda',
    icono: 'operacion',
    secciones: [{ etiqueta: 'Agenda', ruta: '/agenda' }],
  },
  {
    etiqueta: 'Atención',
    icono: 'operacion',
    secciones: [
      {
        etiqueta: 'Atender sin turno',
        ruta: '/atencion/sin-turno',
        permisos: [PERMISO_SESION_REGISTER],
        servicio: 'KINESIOLOGIA',
      },
    ],
  },
  {
    // Todo lo de IA junto (25/11/2026): antes el asistente y la consulta estaban en Atención y la
    // bibliografía en Configuración. Cada entrada sigue atada a su función: si el centro la apaga,
    // desaparece, y si no queda ninguna el grupo no se dibuja.
    etiqueta: 'Inteligencia artificial',
    icono: 'chispa',
    secciones: [
      {
        etiqueta: 'Asistente de datos',
        ruta: '/asistente',
        permisos: [PERMISO_ASISTENTE_USE],
        funcionIa: 'ASISTENTE',
      },
      {
        etiqueta: 'Consultar bibliografía',
        ruta: '/consulta',
        permisos: [PERMISO_BIBLIOTECA_CONSULTAR],
        funcionIa: 'BIBLIOTECA',
      },
      {
        etiqueta: 'Bibliografía de la IA',
        ruta: '/biblioteca',
        permisos: [PERMISO_BIBLIOTECA_MANAGE],
        funcionIa: 'BIBLIOTECA',
      },
      // "Configurar la IA" salió de acá el 04/12/2026: repetía Configuración → Inteligencia
      // artificial. Con todas las funciones apagadas, el grupo no se dibuja.
    ],
  },
  {
    etiqueta: 'Pacientes',
    icono: 'pacientes',
    secciones: [
      // Un solo enlace (27/11/2026): el padrón de personas. La historia clínica se abre desde el paciente.
      {
        etiqueta: 'Pacientes',
        ruta: '/pacientes',
        permisos: [PERMISO_PACIENTE_READ],
        tambien: ['/historia-clinica'],
      },
    ],
  },
  {
    etiqueta: 'Clases',
    icono: 'actividades',
    secciones: [
      {
        etiqueta: 'Clases de la semana',
        ruta: RUTA_CLASES,
        permisos: [PERMISO_CLASE_READ],
        servicio: 'ACTIVIDADES',
      },
      {
        etiqueta: 'Asistencia',
        ruta: '/asistencia',
        permisos: [PERMISO_INSCRIPCION_READ],
        servicio: 'ACTIVIDADES',
      },
    ],
  },
  {
    etiqueta: 'Economía',
    icono: 'economia',
    secciones: [
      // Caja diaria y Egresos por pagar son una sola pantalla desde el 08/12/2026.
      // El detalle de un egreso (/egresos/:id) cuelga de la Caja: ahí está su pestaña.
      {
        etiqueta: 'Caja y movimientos',
        ruta: '/caja',
        permisos: [PERMISO_CAJA_OPERATE],
        tambien: ['/egresos'],
      },
      { etiqueta: 'Honorarios', ruta: '/egresos/honorarios', permisos: [PERMISO_CAJA_OPERATE] },
      {
        etiqueta: 'Presentaciones',
        ruta: '/presentaciones',
        permisos: [PERMISO_COBRO_REGISTER],
        servicio: 'KINESIOLOGIA',
      },
      { etiqueta: 'Reportes', ruta: '/reportes', permisos: [PERMISO_REPORTE_READ] },
    ],
  },
  {
    // Prácticas y clases (08/12/2026): primero lo que se da en turno y se cobra, después las clases
    // grupales. El catálogo clínico pasó a Configuración: se toca al armar el centro, no a diario.
    etiqueta: 'Prácticas y clases',
    icono: 'servicios',
    secciones: [
      // Catálogo de servicios sale del menú del centro (02/12/2026): las actividades se eligen del
      // catálogo precargado al darlas de alta. La plataforma lo sigue teniendo en su menú.
      // Sin servicio: una sede publica tanto kinesiologia como actividades (offering.routes.ts).
      // Turno por práctica (contrato 0.222.0): lo individual se habilita acá, con el mismo criterio
      // de acceso que las clases (lectura por pertenencia, acciones con consultorio:manage).
      { etiqueta: 'Prácticas', ruta: '/servicios/practicas' },
      { etiqueta: 'Clases grupales', ruta: '/servicios/ofertas' },
    ],
  },
  {
    etiqueta: 'Coberturas',
    icono: 'contratacion',
    // Dos entradas (02/12/2026): primero quién paga (la obra social y sus planes), después cuánto
    // (aranceles, reglas y coseguro). Los convenios viejos siguen marcando la de aranceles.
    secciones: [
      {
        etiqueta: 'Obras sociales',
        ruta: '/contratacion/financiadores',
        permisos: [PERMISO_CONVENIO_READ],
        servicio: 'KINESIOLOGIA',
      },
      {
        etiqueta: 'Aranceles y coseguro',
        ruta: '/contratacion/coberturas',
        tambien: ['/contratacion/convenios'],
        permisos: [PERMISO_CONVENIO_READ],
        servicio: 'KINESIOLOGIA',
      },
    ],
  },
  {
    etiqueta: 'Espacios y horarios',
    icono: 'horarios',
    secciones: [
      { etiqueta: 'Espacios y boxes', ruta: '/espacios' },
      {
        etiqueta: 'Horarios de profesionales',
        ruta: RUTA_HORARIOS,
        permisos: [PERMISO_COLABORADOR_READ],
      },
      {
        // Cierres y aperturas se saco el 04/12/2026 (pedido del usuario).
        etiqueta: 'Calendario de la sede',
        ruta: `${RUTA_HORARIOS}/calendario`,
        permisos: [PERMISO_COLABORADOR_READ],
      },
    ],
  },
  {
    etiqueta: 'Configuración',
    icono: 'configuracion',
    secciones: [
      // Organizacion queda con datos, marca, recepcion y politica de enmienda en pestañas; el resto
      // son entradas propias (04/12/2026, pedido del usuario).
      {
        etiqueta: 'Organización',
        ruta: '/organizacion',
        tambien: ['/atencion/politica-de-enmienda'],
      },
      { etiqueta: 'Sedes', ruta: '/organizacion/sedes', contador: 'sedes' },
      {
        etiqueta: 'Colaboradores',
        ruta: '/organizacion/colaboradores',
        permisos: [PERMISO_COLABORADOR_READ],
        contador: 'colaboradores',
      },
      { etiqueta: 'Catálogo clínico', ruta: '/catalogo', permisos: [PERMISO_CATALOGO_READ] },
      // `GET .../subscription` exige `tenant:read` (requireOrgAdmin): sin él la pantalla era un 403.
      // Si el centro se lo otorga a un rol por Permisos por rol, la entrada aparece.
      {
        etiqueta: 'Suscripción',
        ruta: '/organizacion/suscripcion',
        permisos: [PERMISO_TENANT_READ],
      },
      {
        etiqueta: 'Inteligencia artificial',
        ruta: '/organizacion/inteligencia-artificial',
        permisos: [PERMISO_TENANT_UPDATE],
      },
      {
        etiqueta: 'Portal del paciente',
        ruta: '/organizacion/portal',
        permisos: [PERMISO_TENANT_UPDATE],
      },
      {
        etiqueta: 'Auditoría',
        ruta: '/organizacion/auditoria',
        permisos: [PERMISO_AUDITORIA_READ],
      },
    ],
  },
];

/** Todas las secciones, sin grupo, en el orden de la barra. */
export const SECCIONES: readonly Seccion[] = GRUPOS.flatMap((grupo) => grupo.secciones);

/** La consola de plataforma: no es una seccion del centro y la barra la agrega al pie para `PLATFORM_ADMIN`. */
export const SECCION_PLATAFORMA: Seccion = { etiqueta: 'Plataforma', ruta: '/plataforma' };

/**
 * Las pantallas de la cuenta propia. No estan en la barra lateral: se llega desde el menu del
 * perfil, en la barra superior. Se declaran como secciones para que el cambio de sede sepa a donde
 * volver.
 */
export const SECCIONES_DE_CUENTA: readonly Seccion[] = [
  { etiqueta: 'Mi perfil', ruta: RUTA_MI_PERFIL },
  { etiqueta: 'Preferencias', ruta: RUTA_PREFERENCIAS },
];

/**
 * La barra lateral de la consola de plataforma (19/11/2026): la ve quien administra la plataforma
 * sin un centro elegido. Antes la consola no tenia barra y se recorria por pestañas sueltas.
 */
export const GRUPOS_DE_PLATAFORMA: readonly GrupoDeSecciones[] = [
  {
    etiqueta: 'Inicio',
    icono: 'plataforma',
    secciones: [{ etiqueta: 'Inicio', ruta: RUTA_INICIO_DE_PLATAFORMA }],
  },
  {
    // Agrupado por tarea (01/12/2026): centros, lo pendiente, la plata y los catálogos.
    etiqueta: 'Centros',
    icono: 'edificio',
    secciones: [
      {
        etiqueta: 'Centros y suscripciones',
        ruta: RUTA_SUSCRIPCIONES_DE_PLATAFORMA,
        contador: 'centros-activos',
        icono: 'edificio',
      },
      {
        etiqueta: 'Dar de alta un centro',
        ruta: RUTA_ALTA_DE_CENTRO_DE_PLATAFORMA,
        icono: 'agregar',
      },
    ],
  },
  {
    etiqueta: 'Pendientes',
    icono: 'correo',
    secciones: [
      {
        etiqueta: 'Solicitudes de centros',
        ruta: RUTA_SOLICITUDES_DE_CENTROS_DE_PLATAFORMA,
        contador: 'solicitudes-de-centros',
        icono: 'correo',
      },
      {
        etiqueta: 'Solicitudes de catálogo',
        ruta: RUTA_SOLICITUDES_DE_PLATAFORMA,
        contador: 'solicitudes-pendientes',
        icono: 'documento',
      },
    ],
  },
  {
    etiqueta: 'Cobros',
    icono: 'economia',
    secciones: [
      {
        etiqueta: 'Pagos',
        ruta: RUTA_PAGOS_DE_PLATAFORMA,
        contador: 'pagos-a-revisar',
        icono: 'economia',
      },
      { etiqueta: 'Precios', ruta: RUTA_PRECIOS_DE_PLATAFORMA, icono: 'contratacion' },
      { etiqueta: 'Consumo de IA', ruta: RUTA_CONSUMO_DE_IA_DE_PLATAFORMA, icono: 'chispa' },
    ],
  },
  {
    etiqueta: 'Reportes',
    icono: 'documento',
    secciones: [{ etiqueta: 'Reportes', ruta: RUTA_REPORTE_DE_PLATAFORMA, icono: 'documento' }],
  },
  {
    etiqueta: 'Catálogos',
    icono: 'capas',
    secciones: [
      { etiqueta: 'Catálogo de servicios', ruta: '/servicios/catalogo', icono: 'servicios' },
      {
        etiqueta: 'Catálogo de financiadores',
        ruta: RUTA_CATALOGO_FINANCIADORES_DE_PLATAFORMA,
        icono: 'organizacion',
      },
    ],
  },
];

/** A donde va quien entra por `/`: la agenda es la unica seccion que todo contexto puede abrir. */
export const RUTA_INICIO = '/agenda';

/**
 * La seccion que corresponde a una URL: la de ruta mas larga que sea prefijo de la URL por
 * segmentos. En `/agenda/recepcion` gana "Recepcion del dia" y no "Agenda"; en
 * `/agenda/ofertas/1/reservar` queda "Agenda". Con `routerLinkActive` por prefijo las dos
 * quedaban marcadas a la vez.
 */
export function seccionDe(url: string, secciones: readonly Seccion[]): Seccion | null {
  const camino = url.split(/[?#]/)[0] ?? '';
  let elegida: Seccion | null = null;
  let largo = -1;
  for (const seccion of secciones) {
    for (const ruta of [seccion.ruta, ...(seccion.tambien ?? [])]) {
      const coincide = camino === ruta || camino.startsWith(`${ruta}/`);
      if (coincide && ruta.length > largo) {
        elegida = seccion;
        largo = ruta.length;
      }
    }
  }
  return elegida;
}
