import {
  HttpContextToken,
  HttpErrorResponse,
  HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, of, switchMap, tap, throwError } from 'rxjs';

import type { ProblemType } from '../../api/generated/model/problem-type';
import { PROBLEMAS_DEL_CONTRATO } from '../models/problemas-del-contrato';
import { ServicioNoDisponibleStore } from '../services/servicio-no-disponible.store';
import { TerminosPendientesStore } from '../services/terminos-pendientes.store';
import { PARAM_VOLVER_A, RUTA_ACEPTAR_TERMINOS } from '../models/rutas';

/**
 * Formato de error del backend: RFC 7807 Problem Details.
 *
 * <p>Coincide con lo que produce `GlobalExceptionHandler` en appKine-api. El backend nunca
 * expone detalles internos, asi que lo que llega aca ya es apto para mostrar.
 *
 * <p><b>Hueco de contrato conocido.</b> El `ProblemDetail` generado desde
 * `akine-api.yaml` 0.6.0 declara `detail`, `instance`, `status`, `title`, `type` y un
 * `properties` generico, pero <b>no declara `errors`</b>. En el cable, Spring serializa
 * las extensiones de `setProperty(...)` como claves de primer nivel, asi que el mapa de
 * errores de validacion llega como `errors` al lado de `detail`. Se aceptan las dos formas
 * -raiz y anidada bajo `properties`- porque una de las dos es lo que hay hoy y la otra es
 * lo que diria el contrato si se lo tomara al pie de la letra.
 */
export interface ProblemDetail {
  readonly type?: string;
  readonly title?: string;
  readonly status?: number;
  readonly detail?: string;
  readonly instance?: string;
  /** Presente en errores de validacion: campo -> mensaje. */
  readonly errors?: Readonly<Record<string, string>>;
  /** Extensiones RFC 7807 tal como las declara el contrato generado. */
  readonly properties?: Readonly<Record<string, unknown>>;
}

/**
 * Ultimo segmento de una URI, a nivel de tipo.
 *
 * <p>`'https://akine.app/problems/conflict'` -&gt; `'conflict'`. Es recursivo a proposito y no
 * un match contra `/problems/`: si el backend publicara alguna vez una URI con otra base,
 * esto sigue dando el ultimo segmento en vez de colapsar a `never` sin que nadie se entere.
 */
type UltimoSegmento<T extends string> = T extends `${string}/${infer Resto}`
  ? UltimoSegmento<Resto>
  : T;

/**
 * Uno de los problemas del catalogo del contrato, o `null` si es otro.
 *
 * <p>Se deriva del enum `ProblemType` del cliente generado -el catalogo cerrado que el
 * contrato publica desde 0.6.0-, no de una copia a mano. Esa copia se mantenia
 * transcribiendo los handlers del backend y ya se habia desincronizado: tenia 27 entradas
 * contra las 29 del catalogo real, sin `organization-slug-taken` ni
 * `consultorio-has-active-references`.
 *
 * <p>Al ser una union cerrada de literales, comparar `problemType` contra un valor que no
 * esta en el catalogo <b>no compila</b>. Ese es todo el punto: un codigo inventado o mal
 * escrito se cae en el build y no en produccion.
 *
 * <p><b>Hueco de contrato.</b> `ProblemDetail.type` sigue declarado como `string`/`uri` y
 * <b>no referencia</b> a `ProblemType`, que en 0.6.0 queda como un schema suelto que ningun
 * otro schema usa. Por eso el reconocimiento se hace aca a mano contra el enum en vez de
 * salir tipado del cuerpo de la respuesta.
 */
export type AkineProblemType = UltimoSegmento<`${ProblemType}`>;

/**
 * Los mismos valores, en runtime.
 *
 * <p>El catalogo es cerrado <b>en compilacion</b>, no en el cable: un backend mas nuevo
 * puede mandar un `type` que este cliente no conoce. Ante eso
 * {@link AkineHttpError.problemType} devuelve `null` y la pantalla cae en su rama generica,
 * que es el comportamiento seguro.
 */
const PROBLEMAS_CONOCIDOS: ReadonlySet<string> = new Set(PROBLEMAS_DEL_CONTRATO);

function ultimoSegmento(uri: string): string {
  return uri.split('/').pop() ?? '';
}

/** Error de dominio del frontend, ya traducido a algo mostrable. */
export class AkineHttpError extends Error {
  constructor(
    readonly status: number,
    readonly problem: ProblemDetail | null,
    readonly esDeRed: boolean,
    /** Segundos de `Retry-After` (429 o 503), o `null` si el backend no lo dijo. */
    readonly reintentarEnSegundos: number | null = null,
  ) {
    super(detalleDelProblema(problem) ?? problem?.title ?? 'Error de comunicacion con el servidor');
    this.name = 'AkineHttpError';
  }

  /**
   * Mensaje literal del backend, para mostrar tal cual.
   *
   * <p>AGENT.md 8: "los errores del backend se muestran con su mensaje real, no con un
   * generico". El backend ya redacta pensando en el usuario final y nunca filtra internos;
   * reemplazarlo por "Ocurrio un error" tira a la basura la unica informacion accionable.
   */
  get mensaje(): string {
    return this.message;
  }

  /**
   * Lo que el backend redacto para esta falla, o `undefined` si no redacto nada.
   *
   * <p>Es lo que una pantalla con su propio respaldo tiene que leer, y no `problem.detail`: un 400
   * de validacion trae ahi la misma frase para cualquier formulario ("La solicitud contiene campos
   * invalidos") y lo que hay que corregir viaja en `errors`. Ver {@link mensajeDeCampos}.
   */
  get detalle(): string | undefined {
    return detalleDelProblema(this.problem);
  }

  /** Errores de validacion por campo, para pintar el formulario. */
  get erroresPorCampo(): Readonly<Record<string, string>> {
    return leerErrores(this.problem);
  }

  /** {@link erroresPorCampo} en una frase para mostrar, o `null` si no vino ningun campo. */
  get mensajeDeCampos(): string | null {
    return mensajeDeCampos(this.problem);
  }

  /**
   * El cartel de un formulario que ya muestra `marcado` junto a cada campo, para no repetirlo: los
   * campos restantes, o un aviso si no queda ninguno. `null` si no marca ninguno de los que vinieron.
   */
  mensajeSinCampos(marcado: (campo: string) => boolean): string | null {
    if (!Object.keys(this.erroresPorCampo).some(marcado)) {
      return null;
    }
    return (
      mensajeDeCampos(this.problem, (campo) => !marcado(campo)) ?? 'Revisá los campos marcados.'
    );
  }

  /**
   * Extension RFC 7807 del cuerpo, o `undefined` si no vino.
   *
   * <p>Algunos problemas traen datos que la pantalla necesita para redactar un mensaje util
   * en vez de uno generico: `plan-limit-exceeded` manda `limitCode`, `limitValue` y
   * `currentUsage`, y sin ellos lo unico que se puede decir es "conflicto".
   *
   * <p>Se busca en la raiz y despues bajo `properties` por la misma razon que
   * {@link erroresPorCampo}: Spring serializa las extensiones de `setProperty(...)` como
   * claves de primer nivel, mientras que el `ProblemDetail` del contrato las declararia
   * anidadas. Una de las dos formas es lo que hay hoy y la otra es lo que dice el contrato.
   *
   * <p>Devuelve `unknown` a proposito: el contrato no tipa estas claves, asi que quien la
   * usa tiene que verificar la forma antes de confiar en ella.
   */
  extension(clave: string): unknown {
    const problem = this.problem as Readonly<Record<string, unknown>> | null;
    const enRaiz = problem?.[clave];
    return enRaiz === undefined ? this.problem?.properties?.[clave] : enRaiz;
  }

  /** Extension numerica, o `null` si no vino o no es un numero. */
  numeroDeExtension(clave: string): number | null {
    const valor = this.extension(clave);
    return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
  }

  /**
   * Identificador estable del problema, o `null` si no es uno de los conocidos.
   *
   * <p>Es el ultimo segmento de `ProblemDetail.type`
   * (`https://akine.app/problems/conflict` -&gt; `'conflict'`). Se devuelve `null` -y no el
   * segmento crudo- ante un tipo desconocido para que el `switch` de la pantalla no pueda
   * quedar creyendo que reconocio algo que no reconoce.
   */
  get problemType(): AkineProblemType | null {
    const type = this.problem?.type;
    if (typeof type !== 'string') {
      return null;
    }

    const segmento = ultimoSegmento(type);
    return PROBLEMAS_CONOCIDOS.has(segmento) ? (segmento as AkineProblemType) : null;
  }

  /** `true` cuando la operacion se rechazo porque la suscripcion no esta ACTIVA. */
  get esSuscripcionSuspendida(): boolean {
    return this.problemType === 'subscription-suspended';
  }

  /** `true` cuando falta elegir contexto de tenant: la salida es /seleccionar-contexto. */
  get faltaContexto(): boolean {
    return this.problemType === 'missing-tenant-context';
  }

  /**
   * `true` cuando el login fue rechazado.
   *
   * No dice por que: credenciales incorrectas, cuenta sin activar y cuenta bloqueada son
   * indistinguibles a proposito. La pantalla muestra un solo mensaje para los tres.
   */
  get esCredencialesInvalidas(): boolean {
    return this.problemType === 'invalid-credentials';
  }

  /** `true` cuando la sesion dejo de existir: hay que volver al login. */
  get esSesionExpirada(): boolean {
    const tipo = this.problemType;
    return tipo === 'invalid-refresh' || tipo === 'invalid-token' || tipo === 'unauthorized';
  }

  /**
   * `true` cuando el backend perdio la base o no puede atender (`503 service-unavailable`).
   *
   * <p>Es transitorio y NO dice nada de la sesion: hasta el contrato 0.85.0 esta misma caida
   * salia como `401` y deslogueaba. Ver {@link ServicioNoDisponibleStore}.
   */
  get esServicioNoDisponible(): boolean {
    return this.problemType === 'service-unavailable' || this.status === 503;
  }

  /** `true` cuando el backend pidio bajar el ritmo. Ver `reintentarEnSegundos`. */
  get esRateLimited(): boolean {
    return this.problemType === 'rate-limited' || this.status === 429;
  }

  /**
   * `true` cuando falta un permiso del contexto (`403`), y no es la suscripcion suspendida.
   *
   * <p>Lo usan las pantallas que leen algo <b>accesorio</b> de otro modulo —el catalogo de
   * financiadores, el catalogo clinico, los tipos de medicion— para seguir funcionando sin esa
   * lista cuando el rol no la puede leer (DP-36), en vez de caer enteras.
   */
  get esSinPermiso(): boolean {
    return this.status === 403 && !this.esSuscripcionSuspendida;
  }
}

/** {@link AkineHttpError.esSinPermiso} sobre un error cualquiera de un `subscribe`. */
export function esSinPermiso(error: unknown): boolean {
  return error instanceof AkineHttpError && error.esSinPermiso;
}

/**
 * Los 503 de un modelo local ocupado o caido (sugerencias de evolucion, transcriptor del dictado).
 * No publican el aviso global: el backend anda, y la pantalla que pidio ya muestra el texto del
 * problema.
 */
const PROBLEMAS_DE_MODELO_LOCAL: ReadonlySet<string> = new Set([
  'modelo-ocupado',
  'modelo-no-disponible',
  'dictado-no-disponible',
  // El centro no tiene servicio de IA: el backend anda, el chat muestra el aviso en la burbuja.
  'asistente-sin-servicio',
  // El centro llegó al cupo mensual de IA integrada: igual, el chat y cada función lo muestran.
  'ia-cupo-agotado',
]);

function esDeUnModeloLocal(cuerpo: unknown): boolean {
  return (
    esProblemDetail(cuerpo) && PROBLEMAS_DE_MODELO_LOCAL.has(ultimoSegmento(cuerpo.type ?? ''))
  );
}

/**
 * Traduce los errores HTTP a un tipo unico y accionable.
 *
 * <p><b>Este interceptor NO toca el token.</b> Es traduccion pura. El ciclo de vida de la
 * sesion -renovar ante un 401, limpiar cuando el refresh falla- vive entero en
 * `authInterceptor`, que es el que sabe si ese 401 termino en una sesion recuperada o en
 * una perdida. Cuando el borrado vivia aca, un 401 recuperable dejaba el token en `null`
 * durante todo el refresh y la aplicacion parpadeaba al login antes de volver.
 *
 * <p>Corolario de la regla dura: aca tampoco hay ninguna rama por 403. Un 403 es "falta
 * contexto" o "no tenes permiso" y la sesion sigue siendo valida.
 */
/**
 * Marca una petición cuyo 503 no levanta el aviso global de "servicio no disponible": la pantalla
 * que la pide ya tiene su propio respaldo silencioso (los precios públicos del armador de la
 * landing, que sin respuesta se ve sin montos).
 */
export const SIN_AVISO_DE_SERVICIO = new HttpContextToken<boolean>(() => false);

export const errorInterceptor: HttpInterceptorFn = (request, next) => {
  const servicio = inject(ServicioNoDisponibleStore);
  const injector = inject(Injector);

  return next(request).pipe(
    // Una respuesta exitosa prueba que el servicio volvio: el aviso del 503 ya no es cierto.
    tap((evento) => {
      if (evento instanceof HttpResponse) {
        servicio.descartar();
      }
    }),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) {
        return throwError(() => error);
      }

      // status 0 = el request nunca llego: sin red, CORS, o servidor caido.
      // No es lo mismo que un error del servidor y la UI debe distinguirlo.
      const esDeRed = error.status === 0;
      const espera = leerRetryAfter(error);

      // 503: aviso global y NO destructivo. Aca no se toca el token ni se navega -eso es del
      // `authInterceptor`, y solo ante 401-; la pantalla recibe igual su error y decide.
      // Salvo los 503 de un modelo local ocupado o caido (sugerencias de evolucion): el backend
      // anda, y la pantalla que pidio ya muestra el texto del problema con su "Reintentar".
      if (
        error.status === 503 &&
        !esDeUnModeloLocal(error.error) &&
        !request.context.get(SIN_AVISO_DE_SERVICIO)
      ) {
        servicio.avisar(espera);
      }

      // Una peticion binaria -`responseType: 'blob'`, que es como se descarga un adjunto- recibe
      // el cuerpo del ERROR tambien como Blob. Un Blob es un objeto no nulo, asi que pasaba por
      // ProblemDetail sin serlo: `type` quedaba `undefined`, `problemType` daba `null` y la
      // pantalla caia en su mensaje generico. Se perdia justo lo unico accionable -
      // `adjunto-no-disponible`, que le dice al operador que no vuelva a subir el archivo sobre
      // esa fila-. Leer el Blob es asincronico, por eso esta rama devuelve un observable propio.
      if (error.error instanceof Blob) {
        return from(error.error.text()).pipe(
          catchError(() => of('')),
          switchMap((texto) =>
            throwError(
              () => new AkineHttpError(error.status, problemDelTexto(texto), esDeRed, espera),
            ),
          ),
        );
      }

      // Lo mismo con `responseType: 'text'`, que es como se baja un CSV: el cuerpo del error
      // llega como string, y un string no es un ProblemDetail aunque adentro traiga uno.
      if (typeof error.error === 'string') {
        return throwError(
          () => new AkineHttpError(error.status, problemDelTexto(error.error), esDeRed, espera),
        );
      }

      const problem = esProblemDetail(error.error) ? error.error : null;
      const traducido = new AkineHttpError(error.status, problem, esDeRed, espera);

      // Los términos cambiaron con la sesión abierta (19/11/2026): a aceptarlos. La sesión sigue
      // válida, así que no se toca el token; sólo se navega.
      if (traducido.problemType === 'terminos-pendientes') {
        // Se resuelven recién acá: el store lee la sesión, que usa HttpClient, que usa este
        // interceptor. Pedirlos al construir el interceptor cerraría ese círculo.
        injector.get(TerminosPendientesStore).marcarPendiente();
        const router = injector.get(Router);
        // Si hay una navegación en curso (al recargar, la primera), el destino es ésa: router.url
        // todavía dice "/" y se perdería a dónde iba.
        const destino = router.currentNavigation()?.extractedUrl.toString() ?? router.url;
        // Leer los términos o la privacidad no es usar AKINE: esas páginas no se interrumpen,
        // si no "Leer los términos" volvía a la pantalla de aceptarlos (21/11/2026).
        const esPaginaLegal = /^\/(terminos|privacidad)(?:[?#]|$)/.test(destino);
        if (!destino.startsWith(RUTA_ACEPTAR_TERMINOS) && !esPaginaLegal) {
          router
            .navigate([RUTA_ACEPTAR_TERMINOS], { queryParams: { [PARAM_VOLVER_A]: destino } })
            .catch(() => undefined);
        }
      }

      return throwError(() => traducido);
    }),
  );
};

function esProblemDetail(cuerpo: unknown): cuerpo is ProblemDetail {
  return typeof cuerpo === 'object' && cuerpo !== null;
}

/**
 * El `ProblemDetail` que venia dentro de un cuerpo binario, o `null`.
 *
 * <p>Un error de una descarga no siempre trae JSON: puede ser la pagina HTML de un proxy, un
 * cuerpo vacio o el texto de un gateway. Nada de eso es un problema del backend y forzarlo
 * seria inventar un `type`, asi que se devuelve `null` y quien traduce usa su mensaje generico
 * —que es exactamente lo correcto cuando el rechazo no vino de la API—.
 */
function problemDelTexto(texto: string): ProblemDetail | null {
  if (texto.trim() === '') {
    return null;
  }
  try {
    const analizado: unknown = JSON.parse(texto);
    return esProblemDetail(analizado) ? analizado : null;
  } catch {
    return null;
  }
}

/**
 * Segundos del header `Retry-After` de un 429 o de un 503.
 *
 * <p>Se propaga a la UI para que pueda decir "reintenta en 45 segundos" en vez de un
 * "demasiados intentos" o un "no disponible" que no dicen cuanto esperar. Solo se acepta la forma numerica: el
 * RFC admite tambien una fecha HTTP, que el `RateLimitFilter` del backend no usa, y
 * parsear una fecha que nunca llega es codigo muerto con una rama que nadie prueba.
 *
 * <p>El header es visible entre origenes solo si el backend lo expone en
 * `Access-Control-Expose-Headers`. Si no lo hace, esto devuelve `null` y la UI cae en su
 * mensaje sin cuenta regresiva; nunca rompe.
 */
function leerRetryAfter(error: HttpErrorResponse): number | null {
  const crudo = error.headers?.get('Retry-After');
  if (crudo === null || crudo === undefined) {
    return null;
  }

  const segundos = Number(crudo);
  return Number.isFinite(segundos) && segundos >= 0 ? segundos : null;
}

/** Mapa campo -&gt; mensaje, este donde este. Ver la nota de hueco de contrato arriba. */
function leerErrores(problem: ProblemDetail | null): Readonly<Record<string, string>> {
  const enRaiz = problem?.errors;
  if (esMapaDeStrings(enRaiz)) {
    return enRaiz;
  }

  const anidado = problem?.properties?.['errors'];
  return esMapaDeStrings(anidado) ? anidado : {};
}

function esMapaDeStrings(valor: unknown): valor is Readonly<Record<string, string>> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor);
}

/** Los mensajes por campo si vinieron, y si no el `detail`. Ver {@link AkineHttpError.detalle}. */
function detalleDelProblema(problem: ProblemDetail | null): string | undefined {
  return mensajeDeCampos(problem) ?? problem?.detail;
}

function mensajeDeCampos(
  problem: ProblemDetail | null,
  incluir: (campo: string) => boolean = () => true,
): string | null {
  // `esMapaDeStrings` no mira los valores, y esto corre en el constructor: no puede lanzar.
  const frases = Object.entries(leerErrores(problem))
    .filter(([, mensaje]) => typeof mensaje === 'string' && mensaje.trim() !== '')
    .filter(([campo]) => incluir(campo))
    .map(([campo, mensaje]) => fraseDelCampo(campo, mensaje));
  // Dos filas con el mismo error dan la misma frase: el indice no llega a la persona.
  return frases.length === 0 ? null : `${[...new Set(frases)].join('. ')}.`;
}

/**
 * Un mensaje de `errors`, listo para unirlo a los demas.
 *
 * <p>Los `message` que redacta el backend empiezan en mayuscula y ya nombran lo que falla ("El
 * apellido es obligatorio"). Los de Bean Validation por defecto, los de toda anotacion sin
 * `message`, empiezan en minuscula y no: "no debe estar vacio" no le dice a nadie que corregir. A
 * esos se les antepone el campo.
 */
function fraseDelCampo(campo: string, mensaje: string): string {
  const texto = mensaje.trim().replace(/\.+$/, '');
  return /^\p{Ll}/u.test(texto) ? `${nombreDelCampo(campo)}: ${texto}` : texto;
}

/** `items[0].fechaDesde` -&gt; `Fecha desde`. La ruta y el sufijo `Id` no le dicen nada a la persona. */
function nombreDelCampo(campo: string): string {
  const hoja = (campo.split('.').pop() ?? '').replace(/\[\d+\]/g, '').replace(/Id$/, '');
  const palabras = hoja.replace(/\p{Lu}/gu, (letra) => ` ${letra.toLowerCase()}`);
  return palabras.charAt(0).toUpperCase() + palabras.slice(1);
}
