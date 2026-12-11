import * as nodeFs from 'node:fs';
import * as nodeOs from 'node:os';
import * as nodePath from 'node:path';
import { randomUUID } from 'node:crypto';

import {
  APIRequestContext,
  APIResponse,
  expect,
  request as fabricaDeRequest,
} from '@playwright/test';

import { PASSWORD, conReintentoPor429, emailUnico, nonce, terminosAceptados } from './akine';

/**
 * Sembrado por la API REAL para los E2E de agenda, ciclo del turno y recepcion (AKINE E-2).
 *
 * <h2>Por que todo pasa por la API y nada por SQL</h2>
 *
 * <p>Los E2E de agenda de 05.01/05.02 sintetizaban las respuestas con `route.fulfill` porque
 * "el backend real no produce a pedido" los conflictos. Resulto que si los produce, y sin tocar
 * la base: `slot-completo` es reservar el mismo horario dos veces, `recurso-ocupado` es reservar
 * al mismo profesional desde otra oferta, `slot-no-disponible` es una excepcion de cierre cargada
 * despues de leer la agenda, y `persona-sin-perfil-paciente` es una persona del padron sin perfil.
 * Todo eso se monta con los mismos endpoints que usa la aplicacion, asi que lo que se prueba es
 * el producto y no el sembrado.
 *
 * <p>Tampoco la activacion de la cuenta pasa por SQL, a diferencia de `support/akine.ts`: con el
 * perfil `local` el backend manda el correo por SMTP a <b>Mailpit</b>, y el enlace se lee de su
 * API. Es el mismo camino que recorre una persona.
 *
 * <h2>Un centro por corrida, un dia por test</h2>
 *
 * <p>El alta self-service esta limitada a 5 por minuto y por IP, asi que el centro (cuenta
 * administradora, profesional, disponibilidad) se siembra UNA vez, en el proyecto `agenda-setup`,
 * y se comparte por archivo. Cada test crea lo suyo encima —su oferta, sus personas, sus turnos—
 * y trabaja en <b>su propio dia</b> ({@link DIAS}): el profesional es uno solo, y dos tests en el
 * mismo dia se ocuparian el horario entre si.
 *
 * <p>El profesional atiende de 00:00 a 23:45 los siete dias. No es realista y es a proposito: la
 * recepcion necesita un turno HOY a una hora todavia futura, y con una franja corta la suite solo
 * podria correr de mañana.
 */

/** Backend directo, sin el proxy de dev: el sembrado no es parte de lo que se prueba. */
export const API = process.env['AKINE_E2E_API'] ?? 'http://localhost:8080';

/** API HTTP de Mailpit (contenedor `akine-mailpit` de `appKine-api/compose.yaml`). */
export const MAILPIT = process.env['AKINE_E2E_MAILPIT'] ?? 'http://localhost:8025';

const ARCHIVO_DEL_CENTRO = nodePath.join(nodeOs.tmpdir(), 'akine-e2e-centro-agenda.json');

/**
 * Dia de trabajo de cada test, como desplazamiento desde HOY en la fecha local de la sede.
 *
 * <p>Centralizado para que dos tests no compartan dia por descuido: el profesional es uno solo y
 * un turno de un test le ocuparia el horario al otro (`recurso-ocupado`, o un slot `Completo` que
 * el otro no esperaba). El 0 es de la recepcion, que solo opera turnos del dia.
 *
 * <p>Cada valor es el comienzo de un BLOQUE de tres dias y no un dia fijo: el backend trae cargado
 * el calendario de feriados nacionales, y un dia fijo cae tarde o temprano en uno (el 12 de
 * octubre lo hizo en la primera corrida). El test usa el primer dia del bloque con turnos.
 */
export const DIAS = {
  recepcion: 0,
  reservaFeliz: 2,
  reservaCompleto: 5,
  reservaNoDisponible: 8,
  reservaRecursoOcupado: 11,
  reservaSinPerfil: 14,
  reservaDobleClick: 17,
  buscadorSlotCompleto: 20,
  cicloCancelar: 23,
  cicloReprogramar: 26,
  cicloConflicto: 29,
  // El buscador de motivos necesita cinco dias habiles seguidos y los busca desde aca.
  buscadorMotivos: 40,
  // Una serie ocupa el MISMO dia de la semana durante tres semanas: el bloque arranca lejos de
  // todo lo anterior (que llega hasta ~60 con la ventana del buscador) y busca su propio inicio.
  serie: 63,
  // Turnos que terminan en una sesion cerrada (la sesion admite turnos futuros).
  cobro: 90,
  presentacion: 93,
  // Las verticales del 11/10: cada una reserva o cierra turnos propios.
  autorizacion: 96,
  cobrosPosteriores: 99,
  notificacion: 102,
  // Clases grupales (F9): la clase ocupa al profesional del centro en su horario.
  clases: 105,
} as const;

/** Cada test busca su dia dentro de su bloque: ver {@link diaDeTrabajo}. */
const LARGO_DEL_BLOQUE = 3;

/** Lo que el proyecto `agenda-setup` deja escrito para el resto de la corrida. */
export interface Centro {
  readonly emailAdmin: string;
  /**
   * Cuenta de la profesional del centro. Ingresa SOLO por la API y SOLO para iniciar y cerrar
   * sesiones: `sesion:register` es exclusivo del rol PROFESIONAL y la sesion es de quien atiende el
   * turno (`turno-no-atendible` / `sesion-ajena`), asi que la administradora no puede cerrarlas.
   */
  readonly emailProfesional: string;
  readonly organizationId: number;
  readonly consultorioId: number;
  readonly nombreCentro: string;
  readonly timezone: string;
  readonly servicioId: number;
  readonly profesional: { readonly membershipId: number; readonly nombre: string };
}

export interface Oferta {
  readonly id: number;
  readonly nombre: string;
  readonly version: number;
  /** Práctica del catálogo de una práctica de la sede (individual); nula en una actividad grupal. */
  readonly practicaId?: number;
}

export interface Persona {
  readonly id: number;
  readonly nombre: string;
  readonly apellido: string;
}

export interface Slot {
  readonly desde: string;
  readonly hasta: string;
  readonly profesionalId?: number;
  readonly cupoTotal?: number;
  readonly cupoLibre?: number;
}

export interface DiaDeAgenda {
  readonly fecha: string;
  readonly motivoSinSlots?: string;
  readonly slots: readonly Slot[];
}

export interface Turno {
  readonly id: number;
  readonly inicio: string;
  readonly fin: string;
  readonly estado: string;
  readonly version: number;
  readonly personaId: number;
}

// ---------------------------------------------------------------------------------------------
// Fechas y horas en la zona de la sede
// ---------------------------------------------------------------------------------------------

/** Fecha local `YYYY-MM-DD` de la sede, `dias` despues de hoy. */
export function fechaLocal(timezone: string, dias = 0): string {
  const hoy = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  return sumarDias(hoy, dias);
}

export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** `09:00` en la zona de la sede, en reloj de 24 horas. */
export function hora(instante: string, timezone: string): string {
  return new Intl.DateTimeFormat('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: timezone,
  }).format(new Date(instante));
}

/** `09:00 a 09:45`, el mismo texto que dibuja la grilla. */
export function rango(slot: Slot, timezone: string): string {
  return `${hora(slot.desde, timezone)} a ${hora(slot.hasta, timezone)}`;
}

/** Literal de un `type` de Problem Details. Lo verifica `npm run api:check` contra el contrato. */
export function uriDeProblema(slug: string): string {
  return `https://akine.app/problems/${slug}`;
}

// ---------------------------------------------------------------------------------------------
// Logins de la misma cuenta, de a uno
// ---------------------------------------------------------------------------------------------

const CERROJO_DE_LOGIN = nodePath.join(nodeOs.tmpdir(), 'akine-e2e-login-agenda.lock');

/**
 * Ejecuta `accion` sin ningun otro login de la cuenta compartida en curso, en ningun worker.
 *
 * <p><b>Rodeo de un defecto del backend, no una preferencia.</b> Dos logins simultaneos de la misma
 * cuenta chocan: el login reescribe la fila `cuenta` (`ultimo_login_en`) con `@Version`, y de
 * cinco logins en paralelo uno entra, otro recibe 409 `concurrent-modification` y tres reciben
 * 500 por deadlock de InnoDB. Medido el 07/10/2026 contra `main` (contrato 0.67.0). Le pasa a
 * cualquier persona que abra AKINE en dos dispositivos a la vez; aca le pasaba a dos workers.
 *
 * <p>`mkdir` es atomico entre procesos. Un cerrojo huerfano de mas de 60 s se fuerza.
 */
export async function deAUnLogin<T>(accion: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      nodeFs.mkdirSync(CERROJO_DE_LOGIN);
      break;
    } catch {
      try {
        if (Date.now() - nodeFs.statSync(CERROJO_DE_LOGIN).mtimeMs > 60_000) {
          nodeFs.rmSync(CERROJO_DE_LOGIN, { recursive: true, force: true });
        }
      } catch {
        /* lo solto otro proceso entre medio */
      }
      await new Promise((resolver) => setTimeout(resolver, 100));
    }
  }
  try {
    return await accion();
  } finally {
    nodeFs.rmSync(CERROJO_DE_LOGIN, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------------------------
// Cliente HTTP con sesion
// ---------------------------------------------------------------------------------------------

export interface OpcionesDeSesion {
  readonly password?: string;
  readonly organizationId?: number;
  /**
   * Sede del contexto. Sin ella se toma la primera de la organizacion: las rutas de OTRA sede
   * (`/consultorios/{id}/...`) responden 404 con ese token, porque el contexto fija la sede.
   */
  readonly consultorioId?: number;
  /**
   * Reusa el access token que otro worker —o el intento anterior del mismo test— ya obtuvo para
   * esta cuenta y este centro, en vez de ingresar de nuevo (ver {@link ARCHIVO_DE_SESIONES}). Solo
   * para las cuentas del centro compartido, cuyos permisos no cambian durante la corrida: el token
   * lleva el contexto elegido, y una cuenta a la que un test le cambia el rol necesita un login
   * nuevo para verlo.
   */
  readonly reusarSesion?: boolean;
}

/**
 * Access tokens de las cuentas del centro compartido, por cuenta y centro, con su hora de emision.
 *
 * <p><b>Por que existe.</b> Login y refresh comparten un limite de 30 por minuto y por IP. Cada
 * worker ingresaba una vez por la API, y un test que falla reinicia su worker: con los reintentos
 * del CI, cuatro tests fallando en cadena eran una docena de logins en segundos, el limite se pasaba
 * y los specs SIGUIENTES —que no tenian nada roto— caian con 429 (12/10/2026, feriado: la recepcion
 * fallaba por el feriado y arrastraba a caja, cobros posteriores y colaboradores). Con el token en un
 * archivo, la corrida entera ingresa por la API una vez por cuenta cada {@link VIDA_DEL_TOKEN_MS}.
 * El archivo esta en el tmp del runner, como {@link ARCHIVO_DEL_CENTRO}, y nunca se imprime.
 */
const ARCHIVO_DE_SESIONES = nodePath.join(nodeOs.tmpdir(), 'akine-e2e-sesiones-agenda.json');

/** El access token dura 10 minutos (`akine.security.jwt.access-ttl`); se reusa hasta los 8. */
const VIDA_DEL_TOKEN_MS = 8 * 60_000;

function leerSesiones(): Record<string, { token: string; emitido: number }> {
  try {
    return JSON.parse(nodeFs.readFileSync(ARCHIVO_DE_SESIONES, 'utf8')) as Record<
      string,
      { token: string; emitido: number }
    >;
  } catch {
    return {};
  }
}

/** Segundos que pide esperar un 429 (`Retry-After`), acotados entre 2 y 60. */
export function esperaDel429(respuesta: { headers(): Record<string, string> }): number {
  const segundos = Number(respuesta.headers()['retry-after']);
  return Math.min(60, Math.max(2, Number.isFinite(segundos) ? segundos : 10));
}

/**
 * Cliente de la API autenticado como la administradora del centro, con contexto ya elegido.
 *
 * <p>El access token dura 10 minutos y una corrida puede durar mas: ante un 401 se vuelve a
 * ingresar una vez y se repite el pedido. Se ingresa una vez por worker y no una por test porque
 * login y refresh comparten un limite de 30 por minuto y por IP con el login por pantalla.
 */
export class ApiAkine {
  private token: string | null = null;

  private constructor(
    private readonly http: APIRequestContext,
    private readonly email: string,
    private readonly opciones: OpcionesDeSesion,
  ) {}

  /**
   * Ingresa como `email`. Por defecto con {@link PASSWORD} y en el PRIMER contexto que devuelve
   * `/me/contexts`; `organizationId` elige otro, para la cuenta que es miembro de dos centros.
   */
  static async como(email: string, opciones: OpcionesDeSesion = {}): Promise<ApiAkine> {
    const http = await fabricaDeRequest.newContext({ baseURL: API });
    const api = new ApiAkine(http, email, opciones);
    await api.ingresar();
    return api;
  }

  async cerrar(): Promise<void> {
    await this.http.dispose();
  }

  /**
   * Ingresa, o reusa la sesion guardada si {@link OpcionesDeSesion.reusarSesion}. `renovar` descarta
   * la guardada: es el camino del 401, cuando el token ya no sirve.
   *
   * <p>Ante un 429 espera lo que diga `Retry-After` FUERA del cerrojo —para que los otros workers no
   * lo fuercen por huerfano— y reintenta, hasta tres intentos.
   */
  private async ingresar(renovar = false): Promise<void> {
    const clave = `${this.email}|${this.opciones.organizationId ?? ''}|${this.opciones.consultorioId ?? ''}`;
    for (let intento = 1; ; intento++) {
      const espera = await deAUnLogin(async () => {
        if (this.opciones.reusarSesion && !renovar) {
          const guardada = leerSesiones()[clave];
          if (guardada !== undefined && Date.now() - guardada.emitido < VIDA_DEL_TOKEN_MS) {
            this.token = guardada.token;
            return 0;
          }
        }
        const emitido = Date.now();
        const resultado = await this.ingresarSinCerrojo(intento === 3);
        if (resultado === 0 && this.opciones.reusarSesion && this.token !== null) {
          const sesiones = leerSesiones();
          sesiones[clave] = { token: this.token, emitido };
          nodeFs.writeFileSync(ARCHIVO_DE_SESIONES, JSON.stringify(sesiones));
        }
        return resultado;
      });
      if (espera === 0) {
        return;
      }
      await new Promise((resolver) => setTimeout(resolver, espera * 1_000));
    }
  }

  /** Devuelve 0 si ingreso, o los segundos a esperar si el login respondio 429. */
  private async ingresarSinCerrojo(ultimoIntento: boolean): Promise<number> {
    const login = await this.http.post('/api/v1/auth/login', {
      data: { email: this.email, password: this.opciones.password ?? PASSWORD },
    });
    if (login.status() === 429 && !ultimoIntento) {
      return esperaDel429(login);
    }
    expect(login.status(), `login de ${this.email}: ${await login.text()}`).toBe(200);
    const preContexto = ((await login.json()) as { accessToken: string }).accessToken;

    const contextos = await this.http.get('/api/v1/me/contexts', {
      headers: { authorization: `Bearer ${preContexto}` },
    });
    const disponibles = (await contextos.json()) as {
      organizationId: number;
      consultorioId: number;
    }[];
    const buscado = this.opciones.organizationId;
    const sede = this.opciones.consultorioId;
    const contexto = disponibles.find(
      (c) =>
        (buscado === undefined || c.organizationId === buscado) &&
        (sede === undefined || c.consultorioId === sede),
    );
    if (contexto === undefined) {
      throw new Error(
        `${this.email} no tiene un contexto de trabajo${buscado === undefined ? '' : ` en ${buscado}`}`,
      );
    }

    const elegido = await this.http.post('/api/v1/auth/context', {
      headers: { authorization: `Bearer ${preContexto}` },
      data: { organizationId: contexto.organizationId, consultorioId: contexto.consultorioId },
    });
    expect(elegido.status(), 'seleccion de contexto').toBe(200);
    this.token = ((await elegido.json()) as { accessToken: string }).accessToken;
    return 0;
  }

  /** Pedido crudo: devuelve la respuesta tal cual, para que el test afirme sobre los errores. */
  async pedir(
    metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    ruta: string,
    cuerpo?: unknown,
    cabeceras: Record<string, string> = {},
  ): Promise<APIResponse> {
    const hacer = (): Promise<APIResponse> =>
      this.http.fetch(ruta, {
        method: metodo,
        headers: {
          authorization: `Bearer ${this.token ?? ''}`,
          accept: 'application/json, application/problem+json',
          ...cabeceras,
        },
        data: cuerpo,
      });
    let respuesta = await hacer();
    if (respuesta.status() === 401) {
      await this.ingresar(true);
      respuesta = await hacer();
    }
    return respuesta;
  }

  /** Pedido que tiene que salir bien; si no, falla nombrando la ruta y el cuerpo del error. */
  async exigir<T>(
    metodo: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    ruta: string,
    cuerpo?: unknown,
  ): Promise<T> {
    const respuesta = await this.pedir(metodo, ruta, cuerpo);
    expect(
      respuesta.ok(),
      `${metodo} ${ruta} respondio ${respuesta.status()}: ${await respuesta.text()}`,
    ).toBe(true);
    const texto = await respuesta.text();
    return (texto === '' ? undefined : JSON.parse(texto)) as T;
  }
}

// ---------------------------------------------------------------------------------------------
// Alta y activacion de cuentas
// ---------------------------------------------------------------------------------------------

async function registrar(
  http: APIRequestContext,
  datos: { email: string; firstName: string; lastName: string; organizationName: string },
): Promise<void> {
  const clave = randomUUID();
  const terminos = await terminosAceptados(http);
  const respuesta = await conReintentoPor429(() =>
    http.post('/api/v1/auth/register', {
      headers: { 'Idempotency-Key': clave },
      data: { ...datos, password: PASSWORD, ...terminos },
    }),
  );
  expect(respuesta.status(), `alta de ${datos.email}: ${await respuesta.text()}`).toBe(202);
}

/**
 * Activa una cuenta con el enlace que el backend le mando por correo.
 *
 * <p>Se busca el mensaje en Mailpit por destinatario y se canjea el `token` del enlace contra
 * `POST /auth/activate`, que es lo mismo que hace la pantalla `auth/activar`. El correo sale por
 * el outbox, asi que puede tardar unos segundos en llegar.
 */
export async function activarPorMailpit(http: APIRequestContext, email: string): Promise<void> {
  const correo = await fabricaDeRequest.newContext({ baseURL: MAILPIT });
  try {
    let token: string | undefined;
    await expect(async () => {
      const busqueda = await correo.get('/api/v1/search', {
        params: { query: `to:"${email}" subject:"Activa"` },
      });
      expect(busqueda.ok(), 'Mailpit responde (docker compose up -d en appKine-api)').toBe(true);
      const { messages } = (await busqueda.json()) as { messages: { ID: string }[] };
      expect(messages.length, `llego el correo de activacion a ${email}`).toBeGreaterThan(0);
      const mensaje = await correo.get(`/api/v1/message/${messages[0].ID}`);
      const { Text } = (await mensaje.json()) as { Text: string };
      token = /[?&]token=([A-Za-z0-9_-]+)/.exec(Text)?.[1];
      expect(token, 'el correo trae el enlace con su token').toBeDefined();
    }).toPass({ timeout: 30_000, intervals: [500, 1_000, 2_000] });

    const activacion = await http.post('/api/v1/auth/activate', { data: { token } });
    expect(activacion.status(), `activacion de ${email}: ${await activacion.text()}`).toBe(204);
  } finally {
    await correo.dispose();
  }
}

// ---------------------------------------------------------------------------------------------
// El centro compartido
// ---------------------------------------------------------------------------------------------

/**
 * Siembra el centro de la corrida. Lo llama SOLO `agenda.setup.ts`.
 *
 * <p>Dos altas self-service: la administradora, que es con quien se opera, y una segunda cuenta
 * que se vincula como PROFESIONAL por `POST /memberships` (vincula a alguien ya registrado). La
 * profesional no necesita activarse: nunca ingresa, solo atiende en la agenda.
 */
export async function sembrarCentro(): Promise<Centro> {
  // `AKINE_E2E_ZONA_SEDE` mueve la sede (y el navegador, en `playwright.config.ts`) a otra zona.
  // Sirve para sacar las capturas del manual de noche: la siembra reserva turnos de HOY y en
  // Córdoba, pasadas las 21, ya no quedan tres horarios futuros (ver `support/centro-de-hoy.ts`).
  const zona = process.env['AKINE_E2E_ZONA_SEDE'];
  const centro = await altaDeCentro('agenda', 'Agenda', zona ? { timezone: zona } : {});
  nodeFs.writeFileSync(ARCHIVO_DEL_CENTRO, JSON.stringify(centro));
  return centro;
}

/**
 * Da de alta un centro completo —administradora, profesional activada y vinculada, disponibilidad
 * de 00:00 a 23:45 los siete dias— y lo devuelve SIN escribirlo en el archivo compartido.
 *
 * <p>Es lo que usan los specs de `support/centro-propio.ts`: un spec que suma miembros, abre la caja
 * o arma lotes sobre el centro compartido le cambia el estado a los demas, y el plan BASE tiene
 * tope de miembros (`plan-limit-exceeded` ya rompio el CI asi).
 */
export async function altaDeCentro(
  etiqueta: string,
  nombre: string,
  opciones: {
    /**
     * Zona IANA de la sede, si no sirve la del alta. Se fija ANTES de cargar la disponibilidad y
     * los feriados, que se leen en la hora local de la sede. Ver `support/centro-de-hoy.ts`.
     */
    timezone?: string;
  } = {},
): Promise<Centro> {
  const http = await fabricaDeRequest.newContext({ baseURL: API });
  try {
    const sufijo = nonce();
    const emailAdmin = emailUnico(`e2e.${etiqueta}.admin`);
    const emailProfesional = emailUnico(`e2e.${etiqueta}.profesional`);
    const nombreCentro = `Centro ${nombre} E2E ${sufijo}`;

    await registrar(http, {
      email: emailAdmin,
      firstName: 'Ana',
      lastName: 'Recepcion',
      organizationName: nombreCentro,
    });
    await registrar(http, {
      email: emailProfesional,
      firstName: 'Pablo',
      lastName: `Kinesiologo ${sufijo}`,
      organizationName: `Consultorio Propio ${sufijo}`,
    });
    await activarPorMailpit(http, emailAdmin);
    // La profesional tambien se activa: cierra sesiones por la API (ver `Centro.emailProfesional`).
    await activarPorMailpit(http, emailProfesional);

    const api = await ApiAkine.como(emailAdmin);
    try {
      const [contexto] = await api.exigir<{ organizationId: number; consultorioId: number }[]>(
        'GET',
        '/api/v1/me/contexts',
      );
      const { organizationId, consultorioId } = contexto;
      const rutaDeLaSede = `/api/v1/organizations/${organizationId}/consultorios/${consultorioId}`;
      let sede = await api.exigir<{ timezone: string; version: number }>('GET', rutaDeLaSede);
      if (opciones.timezone !== undefined && opciones.timezone !== sede.timezone) {
        sede = await api.exigir('PATCH', rutaDeLaSede, {
          timezone: opciones.timezone,
          version: sede.version,
        });
        expect(sede.timezone).toBe(opciones.timezone);
      }

      const { membershipId } = await api.exigir<{ membershipId: number }>(
        'POST',
        '/api/v1/memberships',
        {
          email: emailProfesional,
          roleCode: 'PROFESIONAL',
          consultorioId,
          reason: 'Profesional sintetico de los E2E de agenda',
        },
      );

      // De 00:00 a 23:45 los siete dias: ver la cabecera de este archivo.
      for (let diaSemana = 1; diaSemana <= 7; diaSemana++) {
        await api.exigir(
          'POST',
          `/api/v1/consultorios/${consultorioId}/profesionales/${membershipId}/disponibilidad`,
          {
            diaSemana,
            horaDesde: '00:00',
            horaHasta: '23:45',
          },
        );
      }

      await abrirLosFeriadosCercanos(api, consultorioId, membershipId, sede.timezone);

      const centro: Centro = {
        emailAdmin,
        emailProfesional,
        organizationId,
        consultorioId,
        nombreCentro,
        timezone: sede.timezone,
        servicioId: await servicioAgendable(api),
        profesional: { membershipId, nombre: `Pablo Kinesiologo ${sufijo}` },
      };
      return centro;
    } finally {
      await api.cerrar();
    }
  } finally {
    await http.dispose();
  }
}

/**
 * Abre por excepcion, para la profesional, los feriados de HOY y de MAÑANA en la sede.
 *
 * <p><b>Por que.</b> La sede cierra los feriados nacionales por defecto
 * (`CalendarioSede.CIERRA_POR_FERIADO_POR_DEFECTO`), y la recepcion y el prepago solo operan turnos
 * del dia: un feriado dejaba HOY sin slots y esos specs fallaban todo el dia (`el 2026-10-12 tiene
 * slots (motivo: FERIADO)`, 12/10/2026). Los demas tests ya esquivan feriados con su bloque de
 * {@link DIAS}; el dia de hoy no se puede esquivar.
 *
 * <p><b>Por que una APERTURA y no apagar `cierraPorFeriado`.</b> Es como un centro real declara que
 * atiende un feriado (`DisponibilidadEfectivaCalculator`, etapa 3): afecta solo a esa fecha y a esa
 * profesional, y deja intacta la politica de calendario de la sede. La apertura de un feriado
 * REEMPLAZA al horario base de ese dia, asi que se carga con la misma franja de 00:00 a 23:45.
 * Mañana entra para la corrida que cruza la medianoche.
 *
 * <p>Idempotente: el centro es nuevo en cada corrida, y el backend devuelve la excepcion ya
 * existente si se carga dos veces la misma.
 */
export async function abrirLosFeriadosCercanos(
  api: ApiAkine,
  consultorioId: number,
  membershipId: number,
  timezone: string,
): Promise<void> {
  const hoy = fechaLocal(timezone);
  const calendario = await api.exigir<{
    cierraPorFeriado: boolean;
    feriados: { id: number; fecha: string }[];
  }>(
    'GET',
    `/api/v1/consultorios/${consultorioId}/calendario?desde=${hoy}&hasta=${sumarDias(hoy, 2)}`,
  );
  if (!calendario.cierraPorFeriado) {
    return;
  }
  for (const feriado of calendario.feriados) {
    await api.exigir('POST', `/api/v1/consultorios/${consultorioId}/excepciones`, {
      membershipId,
      tipo: 'APERTURA',
      motivo: 'FERIADO',
      fechaDesde: feriado.fecha,
      fechaHasta: sumarDias(feriado.fecha, 1),
      horaDesde: '00:00',
      horaHasta: '23:45',
      feriadoId: feriado.id,
      notes: 'Apertura sintetica de los E2E: la recepcion opera turnos de hoy',
    });
  }
}

/**
 * Casilla del administrador de plataforma de la corrida (AKINE G-9).
 *
 * <p>Tiene que ser la MISMA que el backend recibe en `AKINE_BOOTSTRAP_ADMIN_EMAIL`: el bootstrap
 * de DP-14 re-apunta a ella la cuenta sembrada por `V15` y le manda el enlace de activacion. El
 * job `e2e` del CI arranca el backend con este default.
 */
export const EMAIL_PLATAFORMA =
  process.env['AKINE_E2E_PLATAFORMA_EMAIL'] ?? 'plataforma.e2e@ejemplo.test';

/** Servicio global que el sembrado da de alta cuando el catalogo esta vacio. */
const SERVICIO_E2E = {
  codigo: 'E2E_KINESIOLOGIA',
  nombre: 'Kinesiologia E2E',
  naturaleza: 'TERAPEUTICO',
  modalidadDefault: 'INDIVIDUAL',
  descripcion: 'Servicio sintetico sembrado por los E2E',
} as const;

/**
 * Un servicio ACTIVO del catalogo global, que es de donde cuelga toda oferta.
 *
 * <p>Si ya hay alguno —la base de desarrollo de siempre— se usa el primero y no se toca nada. Si
 * el catalogo esta vacio —una base nueva, como la del CI— se crea {@link SERVICIO_E2E} como
 * administrador de plataforma (ver {@link ingresarComoPlataforma}). Es idempotente: un 409 de
 * codigo repetido significa que otra corrida ya lo creo, y se vuelve a leer el catalogo.
 */
export async function servicioAgendable(api: ApiAkine): Promise<number> {
  const servicios = await api.exigir<{ id: number }[]>('GET', '/api/v1/servicios');
  if (servicios.length > 0) {
    return servicios[0].id;
  }

  const http = await fabricaDeRequest.newContext({ baseURL: API });
  try {
    const token = await ingresarComoPlataforma(http);
    const alta = await http.post('/api/v1/servicios', {
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/json, application/problem+json',
      },
      data: SERVICIO_E2E,
    });
    expect(
      [201, 409],
      `alta del servicio global ${SERVICIO_E2E.codigo}: ${alta.status()} ${await alta.text()}`,
    ).toContain(alta.status());
  } finally {
    await http.dispose();
  }

  const despues = await api.exigir<{ id: number }[]>('GET', '/api/v1/servicios');
  expect(despues.length, 'el catalogo global tiene el servicio recien sembrado').toBeGreaterThan(0);
  return despues[0].id;
}

/**
 * Access token del administrador de plataforma, tomando posesion de la cuenta si hace falta.
 *
 * <p>Primero intenta ingresar: si la cuenta ya se activo en una corrida anterior, alcanza. Si no,
 * es el flujo del bootstrap de DP-14 tal cual lo recorre una persona: el backend arranco con
 * `AKINE_BOOTSTRAP_ADMIN_EMAIL`, re-apunto la cuenta de `V15` a esa casilla y encolo el enlace de
 * activacion; se lo lee de Mailpit y se lo canjea fijando la contrasena (la cuenta no tiene
 * credencial, asi que `password` es obligatorio). Si el enlace no esta —Mailpit reiniciado, o
 * vencido—, se pide el reenvio publico, que vale mientras la cuenta siga pendiente.
 */
export async function ingresarComoPlataforma(http: APIRequestContext): Promise<string> {
  const ingresar = (): Promise<APIResponse> =>
    deAUnLogin(() =>
      http.post('/api/v1/auth/login', { data: { email: EMAIL_PLATAFORMA, password: PASSWORD } }),
    );

  let login = await ingresar();
  if (login.status() !== 200) {
    let token = await tokenDeActivacion(EMAIL_PLATAFORMA, 15_000);
    if (token === undefined) {
      await http.post('/api/v1/auth/activation/resend', { data: { email: EMAIL_PLATAFORMA } });
      token = await tokenDeActivacion(EMAIL_PLATAFORMA, 30_000);
    }
    expect(
      token,
      `El catalogo global esta vacio y no hay enlace de activacion para ${EMAIL_PLATAFORMA} en ` +
        `Mailpit. Arranca el backend con AKINE_BOOTSTRAP_ADMIN_EMAIL=${EMAIL_PLATAFORMA} (DP-14) ` +
        'o define AKINE_E2E_PLATAFORMA_EMAIL con la casilla del admin de plataforma de tu base.',
    ).toBeDefined();
    const activacion = await http.post('/api/v1/auth/activate', {
      data: { token, password: PASSWORD },
    });
    expect(
      activacion.status(),
      `activacion del admin de plataforma ${EMAIL_PLATAFORMA}: ${await activacion.text()}`,
    ).toBe(204);
    login = await ingresar();
  }
  expect(login.status(), `login del admin de plataforma: ${await login.text()}`).toBe(200);
  return ((await login.json()) as { accessToken: string }).accessToken;
}

/**
 * El token del enlace de activacion mas reciente que Mailpit tiene para `email`, o `undefined` si
 * no llega ninguno en `esperaMs`. El correo sale por el outbox, asi que puede tardar unos segundos.
 */
async function tokenDeActivacion(email: string, esperaMs: number): Promise<string | undefined> {
  const correo = await fabricaDeRequest.newContext({ baseURL: MAILPIT });
  try {
    const limite = Date.now() + esperaMs;
    for (;;) {
      const busqueda = await correo.get('/api/v1/search', {
        params: { query: `to:"${email}" subject:"Activa"` },
      });
      expect(busqueda.ok(), 'Mailpit responde (docker compose up -d en appKine-api)').toBe(true);
      const { messages } = (await busqueda.json()) as { messages: { ID: string }[] };
      if (messages.length > 0) {
        // Mailpit ordena del mas nuevo al mas viejo: un reenvio invalida los enlaces anteriores.
        const mensaje = await correo.get(`/api/v1/message/${messages[0].ID}`);
        const { Text } = (await mensaje.json()) as { Text: string };
        const token = /[?&]token=([A-Za-z0-9_-]+)/.exec(Text)?.[1];
        if (token !== undefined) {
          return token;
        }
      }
      if (Date.now() > limite) {
        return undefined;
      }
      await new Promise((resolver) => setTimeout(resolver, 1_000));
    }
  } finally {
    await correo.dispose();
  }
}

/** El centro que sembro `agenda-setup` en esta corrida. */
export function leerCentro(): Centro {
  if (!nodeFs.existsSync(ARCHIVO_DEL_CENTRO)) {
    throw new Error(
      `No existe ${ARCHIVO_DEL_CENTRO}. Estos E2E dependen del proyecto agenda-setup: ` +
        'corre `npx playwright test --project=agenda` y no el archivo suelto.',
    );
  }
  return JSON.parse(nodeFs.readFileSync(ARCHIVO_DEL_CENTRO, 'utf8')) as Centro;
}

// ---------------------------------------------------------------------------------------------
// Lo que cada test siembra encima
// ---------------------------------------------------------------------------------------------

/**
 * Oferta propia del test, con nombre unico para poder elegirla del selector.
 *
 * <p>Desde el turno por práctica (V83, contrato 0.222.0) la oferta individual es una PRÁCTICA DE LA
 * SEDE: práctica del catálogo + duración. Como una práctica se habilita una sola vez por sede
 * (409 `practica-ya-habilitada-en-sede`) y el centro de los E2E es compartido, cada llamada da de
 * alta una práctica propia del centro (tipo PRACTICA) con nombre único. La práctica de la sede no
 * lleva profesionales ni box: la atiende cualquier profesional con horario en la sede, así que
 * `habilitarProfesional` ya no hace nada. Su precio es el arancel de la práctica: con
 * `extra.precioBase` se carga ese arancel (o después, con {@link fijarPrecio}).
 *
 * <p>Con `extra.modalidad: 'GRUPAL'` es una actividad: cuelga del servicio del centro y nunca se
 * cobra a una obra social.
 */
export async function crearOferta(
  api: ApiAkine,
  // La práctica de la sede sólo necesita la sede; la actividad grupal, además el servicio.
  centro: Pick<Centro, 'consultorioId'> & Partial<Centro>,
  opciones: {
    nombre?: string;
    duracionMinutos?: number;
    vigenciaHasta?: string;
    /** Sin efecto desde V83: la práctica de la sede no tiene profesionales propios. */
    habilitarProfesional?: boolean;
    /** Campos de `CreateOfertaRequest` que el test necesita ademas (precio, modalidad grupal). */
    extra?: Record<string, unknown>;
  } = {},
): Promise<Oferta> {
  const nombre = opciones.nombre ?? `Kinesio E2E ${nonce()}`;
  const sede = `/api/v1/consultorios/${centro.consultorioId}`;
  const extra = opciones.extra ?? {};
  if (extra['modalidad'] === 'GRUPAL') {
    const oferta = await api.exigir<{ id: number; version: number }>('POST', `${sede}/ofertas`, {
      servicioId: centro.servicioId,
      nombreComercial: nombre,
      capacidad: 1,
      duracionMinutos: opciones.duracionMinutos ?? 45,
      requiereProfesional: true,
      requiereEspacio: false,
      vigenciaHasta: opciones.vigenciaHasta,
      ...extra,
      admiteObraSocial: false,
    });
    return { id: oferta.id, nombre, version: oferta.version };
  }
  const practica = await api.exigir<{ id: number }>('POST', '/api/v1/catalogos/practicas', {
    codigo: `E2E${nonce()}`.toUpperCase(),
    name: nombre,
    especialidadId: await especialidadCualquiera(api),
    tipoPractica: 'PRACTICA',
  });
  const oferta = await api.exigir<{ id: number; version: number }>('POST', `${sede}/ofertas`, {
    practicaId: practica.id,
    nombreComercial: nombre,
    duracionMinutos: opciones.duracionMinutos ?? 45,
    vigenciaHasta: opciones.vigenciaHasta,
  });
  const creada: Oferta = {
    id: oferta.id,
    nombre,
    version: oferta.version,
    practicaId: practica.id,
  };
  if (typeof extra['precioBase'] === 'number') {
    await definirArancel(api, practica.id, extra['precioBase']);
  }
  return creada;
}

/** Una especialidad vigente del catálogo, la primera que haya: una práctica nueva la exige. */
async function especialidadCualquiera(api: ApiAkine): Promise<number> {
  const respuesta = await api.exigir<{ id: number }[] | { content: { id: number }[] }>(
    'GET',
    '/api/v1/catalogos/especialidades',
  );
  const lista = Array.isArray(respuesta) ? respuesta : respuesta.content;
  expect(
    lista.length,
    'el catalogo tiene alguna especialidad (V83 usa Kinesiologia)',
  ).toBeGreaterThan(0);
  return lista[0].id;
}

/** Arancel de la práctica en el centro: el precio particular y la base de las reglas de cobertura. */
export async function definirArancel(
  api: ApiAkine,
  practicaId: number,
  arancel: number,
): Promise<void> {
  await api.exigir('PUT', `/api/v1/coberturas/practicas/${practicaId}/arancel`, { arancel });
}

/**
 * Regla de cobertura del plan del financiador para la práctica: la obra social paga `importe`
 * (MONTO, con tope en el arancel) y el resto es coseguro. Reemplaza al arancel por convenio, que
 * dejó de existir con el turno por práctica.
 */
export async function cubrirConMonto(
  api: ApiAkine,
  financiador: Financiador,
  practicaId: number,
  importe: number,
  desde: string,
): Promise<void> {
  await api.exigir('POST', `/api/v1/financiadores/${financiador.id}/reglas-de-cobertura`, {
    tipo: 'MONTO',
    valor: importe,
    planId: financiador.planId,
    practicaId,
    vigenciaDesde: desde,
  });
}

/** Persona del padron. Con `conPerfil` le activa el perfil de paciente, que es lo que se reserva. */
export async function crearPersona(
  api: ApiAkine,
  opciones: { conPerfil?: boolean; nombre?: string } = {},
): Promise<Persona> {
  const datos = { nombre: opciones.nombre ?? 'Luis', apellido: `Sintetico${nonce()}` };
  const persona = await api.exigir<{ id: number }>('POST', '/api/v1/personas', datos);
  if (opciones.conPerfil ?? true) {
    await api.exigir('POST', `/api/v1/personas/${persona.id}/perfil-paciente`, {});
  }
  return { id: persona.id, ...datos };
}

export async function agendaDe(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  desde: string,
  hasta: string = sumarDias(desde, 1),
): Promise<readonly DiaDeAgenda[]> {
  const agenda = await api.exigir<{ dias: DiaDeAgenda[] }>(
    'GET',
    `/api/v1/consultorios/${centro.consultorioId}/ofertas/${ofertaId}/agenda?desde=${desde}&hasta=${hasta}`,
  );
  return agenda.dias;
}

/** Los slots de un dia, en el orden de la grilla. Falla si el dia vino vacio. */
export async function slotsDelDia(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  fecha: string,
): Promise<readonly Slot[]> {
  const [dia] = await agendaDe(api, centro, ofertaId, fecha);
  expect(
    dia.slots.length,
    `el ${fecha} tiene slots (motivo: ${dia.motivoSinSlots})`,
  ).toBeGreaterThan(0);
  return dia.slots;
}

/** El primer dia con turnos del bloque que empieza en `desdeHoy` (ver {@link DIAS}). */
export async function diaDeTrabajo(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  desdeHoy: number,
): Promise<{ readonly fecha: string; readonly slots: readonly Slot[] }> {
  const desde = fechaLocal(centro.timezone, desdeHoy);
  const dias = await agendaDe(api, centro, ofertaId, desde, sumarDias(desde, LARGO_DEL_BLOQUE));
  const dia = dias.find((d) => d.slots.length > 0);
  expect(
    dia,
    `ningun dia de ${desde} a ${sumarDias(desde, LARGO_DEL_BLOQUE - 1)} tiene turnos: ` +
      dias.map((d) => `${d.fecha}=${d.motivoSinSlots}`).join(', '),
  ).toBeDefined();
  return { fecha: dia!.fecha, slots: dia!.slots };
}

/**
 * El primer dia desde `desdeHoy` que abre `largo` dias seguidos todos con turnos: una ventana sin
 * feriados en el medio. La da una oferta cualquiera, porque el feriado es de la sede.
 */
export async function ventanaHabil(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  desdeHoy: number,
  largo: number,
): Promise<string> {
  const desde = fechaLocal(centro.timezone, desdeHoy);
  const dias = await agendaDe(api, centro, ofertaId, desde, sumarDias(desde, largo + 14));
  for (let i = 0; i + largo <= dias.length; i++) {
    if (dias.slice(i, i + largo).every((d) => d.slots.length > 0)) {
      return dias[i].fecha;
    }
  }
  throw new Error(`no hay ${largo} dias habiles seguidos desde ${desde}`);
}

/** Reserva por la API. Devuelve la respuesta cruda: hay tests que esperan un 409. */
export function pedirReserva(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  personaId: number,
  inicio: string,
): Promise<APIResponse> {
  return api.pedir(
    'POST',
    `/api/v1/consultorios/${centro.consultorioId}/turnos/ofertas/${ofertaId}`,
    {
      inicio,
      personaId,
      profesionalId: centro.profesional.membershipId,
      idempotencyKey: randomUUID(),
    },
  );
}

export async function reservar(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  personaId: number,
  inicio: string,
): Promise<Turno> {
  const respuesta = await pedirReserva(api, centro, ofertaId, personaId, inicio);
  expect(respuesta.status(), `reserva de ${inicio}: ${await respuesta.text()}`).toBe(201);
  return (await respuesta.json()) as Turno;
}

/** Fila de un turno tal como la lee la recepcion (`GET /turnos/{id}`), con su recepcion. */
export function verTurno(
  api: ApiAkine,
  centro: Centro,
  turnoId: number,
): Promise<Turno & { recepcion?: { estado: string; modalidad?: string } }> {
  return api.exigir('GET', `/api/v1/consultorios/${centro.consultorioId}/turnos/${turnoId}`);
}

/**
 * Reserva el primer horario todavia futuro de HOY que siga libre (la recepcion solo opera turnos
 * del dia). Dos workers pueden competir por el mismo horario: un 409 `recurso-ocupado` es el otro
 * test, y se prueba el siguiente.
 *
 * <p><b>Solo sirve con un centro "de hoy"</b> (`support/centro-de-hoy.ts`), cuya sede esta en una
 * zona donde ahora es media mañana. Con la sede en Cordoba, a partir de las 23:30 de alli ya no
 * queda ningun horario futuro y la agenda del dia viene vacia con motivo `PASADO`: los specs de
 * recepcion y prepago fallaban asi cada vez que el CI corria cerca de la medianoche de Cordoba.
 */
export async function turnoDeHoy(
  api: ApiAkine,
  centro: Centro,
  oferta: Oferta,
  persona: Persona,
): Promise<Turno> {
  const hoy = fechaLocal(centro.timezone);
  const futuros = (await slotsDelDia(api, centro, oferta.id, hoy)).filter(
    (s) => new Date(s.desde).getTime() > Date.now() + 60_000,
  );
  for (const slot of futuros) {
    const respuesta = await pedirReserva(api, centro, oferta.id, persona.id, slot.desde);
    if (respuesta.status() === 201) {
      return (await respuesta.json()) as Turno;
    }
    expect(respuesta.status(), await respuesta.text()).toBe(409);
  }
  throw new Error(
    `ningun horario futuro libre hoy (${hoy}) en ${centro.timezone}, entre ${futuros.length}`,
  );
}

/** Marca la oferta como "exige prepago" (E-6, `PUT /politica-de-prepago`). */
export async function exigirPrepago(
  api: ApiAkine,
  centro: Centro,
  oferta: Oferta,
): Promise<Oferta> {
  const actualizada = await api.exigir<{ version: number; exigePrepago: boolean }>(
    'PUT',
    `/api/v1/consultorios/${centro.consultorioId}/ofertas/${oferta.id}/politica-de-prepago`,
    { exigePrepago: true, expectedVersion: oferta.version },
  );
  expect(actualizada.exigePrepago).toBe(true);
  return { ...oferta, version: actualizada.version };
}

// ---------------------------------------------------------------------------------------------
// Precio, sesion cerrada y caja
// ---------------------------------------------------------------------------------------------

/**
 * Precio particular vigente desde hoy. Sin precio el devengado NO crea la deuda al cerrar la
 * sesion, y no lo avisa: solo deja un `log.warn` en el backend.
 */
export async function fijarPrecio(
  api: ApiAkine,
  centro: Centro,
  oferta: Oferta,
  importe: number,
): Promise<void> {
  // Práctica de la sede: su precio es el arancel de la práctica (V83).
  if (oferta.practicaId !== undefined) {
    await definirArancel(api, oferta.practicaId, importe);
    return;
  }
  await api.exigir(
    'POST',
    `/api/v1/consultorios/${centro.consultorioId}/ofertas/${oferta.id}/precios-particulares`,
    { importe, moneda: 'ARS', vigenciaDesde: fechaLocal(centro.timezone) },
  );
}

/** Cliente de la API como la profesional del centro, con el contexto del centro elegido. */
export function comoProfesional(centro: Centro): Promise<ApiAkine> {
  return ApiAkine.como(centro.emailProfesional, {
    organizationId: centro.organizationId,
    reusarSesion: true,
  });
}

export interface Obligacion {
  readonly id: number;
  readonly sesionId: number;
  readonly personaId: number;
  readonly responsable: string;
  readonly concepto: string;
  readonly estado: string;
  readonly importeOriginal: number;
  readonly saldo: number;
  readonly moneda: string;
  readonly financiadorId?: number;
}

/**
 * Inicia y cierra con asistencia PRESENTE la sesion del turno, como la profesional que lo atiende.
 * El cierre devenga la deuda en la misma transaccion. Devuelve el id de la sesion.
 */
export async function cerrarSesionDelTurno(
  profesional: ApiAkine,
  centro: Centro,
  turnoId: number,
): Promise<number> {
  const sesion = await profesional.exigir<{ id: number; version: number }>(
    'POST',
    `/api/v1/consultorios/${centro.consultorioId}/sesiones/turnos/${turnoId}`,
  );
  await profesional.exigir(
    'POST',
    `/api/v1/consultorios/${centro.consultorioId}/sesiones/${sesion.id}/cierre`,
    {
      asistencia: 'PRESENTE',
      notaDeCierre: 'Sesion sintetica de los E2E: movilidad conservada, sin dolor.',
      version: sesion.version,
    },
  );
  return sesion.id;
}

/** Deudas de la persona, tal como las lee la cuenta corriente. */
export function obligacionesDe(
  api: ApiAkine,
  centro: Centro,
  personaId: number,
): Promise<Obligacion[]> {
  return api.exigir(
    'GET',
    `/api/v1/consultorios/${centro.consultorioId}/obligaciones?personaId=${personaId}`,
  );
}

export interface JornadaDeCaja {
  readonly id: number;
  readonly estado: string;
  readonly saldoTeorico: number;
}

/** La jornada ABIERTA de la sede, o `null`. */
export async function cajaAbierta(api: ApiAkine, centro: Centro): Promise<JornadaDeCaja | null> {
  const [abierta] = await api.exigir<JornadaDeCaja[]>(
    'GET',
    `/api/v1/consultorios/${centro.consultorioId}/caja/jornadas?estado=ABIERTA&limite=1`,
  );
  if (abierta === undefined) {
    return null;
  }
  return api.exigir(
    'GET',
    `/api/v1/consultorios/${centro.consultorioId}/caja/jornadas/${abierta.id}`,
  );
}

/**
 * Deja la caja de la sede cerrada, arqueando lo que diga el teorico. La caja es UNA por sede y la
 * comparten los tests que la usan: si uno fallo con la caja abierta, el siguiente arranca limpio.
 */
export async function dejarLaCajaCerrada(api: ApiAkine, centro: Centro): Promise<void> {
  const abierta = await cajaAbierta(api, centro);
  if (abierta !== null) {
    await api.exigir(
      'POST',
      `/api/v1/consultorios/${centro.consultorioId}/caja/jornadas/${abierta.id}/cierre`,
      { saldoTeoricoEsperado: abierta.saldoTeorico, saldoDeclarado: abierta.saldoTeorico },
    );
  }
}

/** Movimiento manual por la API: "otra computadora" que mueve la caja mientras la pantalla mira. */
export function moverLaCaja(
  api: ApiAkine,
  centro: Centro,
  movimiento: { tipo: 'INGRESO' | 'EGRESO'; importe: number; concepto: string },
): Promise<unknown> {
  return api.exigir('POST', `/api/v1/consultorios/${centro.consultorioId}/caja/movimientos`, {
    ...movimiento,
    medio: 'EFECTIVO',
    idempotencyKey: randomUUID(),
  });
}

// ---------------------------------------------------------------------------------------------
// Contratacion: financiador, plan, convenio y cobertura del paciente
// ---------------------------------------------------------------------------------------------

/** Practica global sembrada por V25 (catalogo de plataforma), por su codigo. */
export async function practicaGlobal(api: ApiAkine, codigo: string): Promise<number> {
  const respuesta = await api.exigir<
    { id: number; codigo: string }[] | { content: { id: number; codigo: string }[] }
  >('GET', `/api/v1/catalogos/practicas?q=${codigo}`);
  const lista = Array.isArray(respuesta) ? respuesta : respuesta.content;
  const practica = lista.find((p) => p.codigo === codigo);
  expect(practica, `la practica global ${codigo} existe (V25)`).toBeDefined();
  return practica!.id;
}

export interface Financiador {
  readonly id: number;
  readonly nombre: string;
  readonly planId: number;
}

/** Obra social con un plan, vigentes desde `desde`. Codigos unicos por llamada. */
export async function crearFinanciador(api: ApiAkine, desde: string): Promise<Financiador> {
  const sufijo = nonce();
  const nombre = `Obra Social E2E ${sufijo}`;
  const financiador = await api.exigir<{ id: number }>('POST', '/api/v1/financiadores', {
    codigo: `OSE2E${sufijo}`.slice(0, 20),
    nombre,
    tipo: 'OBRA_SOCIAL',
  });
  const plan = await api.exigir<{ id: number }>(
    'POST',
    `/api/v1/financiadores/${financiador.id}/planes`,
    { codigo: `P${sufijo}`.slice(0, 20), nombre: `Plan E2E ${sufijo}`, vigenciaDesde: desde },
  );
  return { id: financiador.id, nombre, planId: plan.id };
}

/**
 * Convenio POR_PRESTACION de la sede con el plan del financiador, en ARS. Desde V83 no lleva
 * aranceles (lo que paga la obra social es una regla de cobertura, {@link cubrirConMonto}): sirve
 * para los requisitos de la prestación (orden, autorización, credencial).
 */
export async function crearConvenio(
  api: ApiAkine,
  centro: Centro,
  financiador: Financiador,
  desde: string,
): Promise<{ readonly id: number; readonly nombre: string }> {
  const sufijo = nonce();
  const nombre = `Convenio E2E ${sufijo}`;
  const convenio = await api.exigir<{ id: number }>(
    'POST',
    `/api/v1/consultorios/${centro.consultorioId}/convenios`,
    {
      financiadorId: financiador.id,
      planId: financiador.planId,
      codigo: `CV${sufijo}`.slice(0, 20),
      nombre,
      modalidad: 'POR_PRESTACION',
      vigenciaDesde: desde,
      moneda: 'ARS',
    },
  );
  return { id: convenio.id, nombre };
}

/** Cobertura FINANCIADA y principal de la persona con el plan. Devuelve su id. */
export async function darCobertura(
  api: ApiAkine,
  persona: Persona,
  financiador: Financiador,
  desde: string,
): Promise<number> {
  const cobertura = await api.exigir<{ id: number }>(
    'POST',
    `/api/v1/personas/${persona.id}/coberturas`,
    {
      tipo: 'FINANCIADA',
      planId: financiador.planId,
      numeroAfiliado: `AF-${nonce()}`,
      vigenciaDesde: desde,
      principal: true,
    },
  );
  return cobertura.id;
}

/**
 * Reserva el primer horario libre de `slots`. Un reintento del mismo test (el CI reintenta dos veces)
 * encuentra ocupado el horario que reservo el intento anterior: `recurso-ocupado` es eso, y se prueba
 * el siguiente.
 */
export async function reservarElPrimeroLibre(
  api: ApiAkine,
  centro: Centro,
  ofertaId: number,
  personaId: number,
  slots: readonly Slot[],
): Promise<Turno> {
  for (const slot of slots) {
    const respuesta = await pedirReserva(api, centro, ofertaId, personaId, slot.desde);
    if (respuesta.status() === 201) {
      return (await respuesta.json()) as Turno;
    }
    expect(respuesta.status(), await respuesta.text()).toBe(409);
  }
  throw new Error(`ningun horario libre entre ${slots.length} slots`);
}

/** Abre la caja de la sede por la API con `saldoInicial` en efectivo. Exige que este cerrada. */
export function abrirLaCaja(api: ApiAkine, centro: Centro, saldoInicial: number): Promise<unknown> {
  return api.exigir('POST', `/api/v1/consultorios/${centro.consultorioId}/caja/jornadas`, {
    moneda: 'ARS',
    saldoInicial,
  });
}
