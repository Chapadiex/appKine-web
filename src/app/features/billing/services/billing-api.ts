import { Injectable, inject } from '@angular/core';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';

import { ClasesService } from '../../../api/generated/api/clases.service';
import { Cobro } from '../../../api/generated/model/cobro';
import { CobrosService } from '../../../api/generated/api/cobros.service';
import { ImputarSaldoAFavor } from '../../../api/generated/model/imputar-saldo-a-favor';
import { ReintegrarSaldoAFavor } from '../../../api/generated/model/reintegrar-saldo-a-favor';
import { ReintegroDeCobro } from '../../../api/generated/model/reintegro-de-cobro';
import { Obligacion } from '../../../api/generated/model/obligacion';
import { ObligacionesService } from '../../../api/generated/api/obligaciones.service';
import { PersonaResponse } from '../../../api/generated/model/persona-response';
import { PersonasService } from '../../../api/generated/api/personas.service';
import { RegistrarCobro } from '../../../api/generated/model/registrar-cobro';

/**
 * Unico punto de la feature `billing` que toca el cliente generado (M18, AKINE-07.01).
 *
 * <p>Mismo criterio que `ClinicalApi` y `PersonApi`: la pantalla depende de esta clase y de los
 * tipos del contrato, nunca del servicio generado directo.
 *
 * <h2>La deuda es de la ORGANIZACION, aunque la URL lleve una sede</h2>
 *
 * <p>`consultorioId` viaja porque es de donde el backend saca el tenant y contra donde evalua
 * `cobro:register`, <b>no</b> porque filtre. Lo que vuelve es la deuda del paciente en todo el
 * centro: una persona que se atendio en dos sedes tiene una sola cuenta corriente, y partirla
 * obligaria al administrativo a sumar de memoria. La pantalla no puede presentarla como "la deuda
 * de esta sede" — seria falso.
 *
 * <h2>Obligacion, Cobro y Caja siguen siendo tres cosas (regla maestra 5)</h2>
 *
 * <p>Desde AKINE-07.02 esta fachada cubre las dos primeras, y <b>los metodos no se mezclan</b>:
 * `deLaPersona` devuelve deuda y `cobrosDeLaPersona` devuelve dinero recibido. No hay ningun
 * metodo que devuelva "el estado de cuenta" fusionando las dos, porque no es una fusion: una
 * deuda y un cobro no son el mismo hecho ni se anulan entre si en una lista.
 *
 * <p><b>La Caja no esta aca.</b> Es M20 y tiene su propia fachada (`CajaApi`). Desde F-3
 * (contrato 0.54.0) esta clase si anula cobros y reintegra saldo a favor, que <b>mueven</b> la
 * caja, pero lo hacen del lado del servidor: la pantalla no asienta ningun movimiento.
 *
 * <h2>Lo que esta fachada NO tiene</h2>
 *
 * <p><b>No hay crear una obligacion.</b> No es una omision: la deuda se <b>deriva</b> del
 * cierre de la sesion, del lado del backend, y no se carga a mano. Un metodo de alta aca abriria
 * la puerta a una cuenta corriente sin prestacion que la justifique.
 *
 * <p>Y no hay devolucion: cuando la deuda ya tiene cobros imputados lo que corresponde es una
 * devolucion, que es M19 y tiene su propio registro. Fuera de alcance por DP-10.
 */
@Injectable({ providedIn: 'root' })
export class BillingApi {
  private readonly api = inject(ObligacionesService);
  private readonly cobros = inject(CobrosService);
  private readonly personas = inject(PersonasService);
  private readonly clases = inject(ClasesService);

  /**
   * De quien es esta cuenta corriente.
   *
   * <p><b>Por que la lee `billing` y no la pide prestada al padron.</b> Un feature no importa de
   * otro (AGENT.md 4.4), asi que inyectar `PersonApi` estaria mal; lo que se consume aca es el
   * cliente generado, que es lo que la regla manda. Y hace falta de verdad: anular una deuda es
   * irreversible y la pantalla tiene que decir a nombre de quien, no un numero de la URL.
   *
   * <p>El fallo de esta lectura <b>no</b> voltea la pantalla: la cuenta corriente se muestra igual
   * con el encabezado generico. Perder la deuda entera porque no cargo un apellido seria peor.
   */
  verPersona(personaId: number): Observable<PersonaResponse> {
    return this.personas.verPersona({ personaId });
  }

  /** Personas activas de la organización que coinciden con el texto. Sin filtro de perfil: se cobra a quien tenga deuda, aunque no tenga perfil de paciente. */
  buscarPacientes(q: string): Observable<readonly PersonaResponse[]> {
    return this.personas
      .buscarPersonas({ q, estado: 'ACTIVO', size: 8 })
      .pipe(map((pagina) => pagina.content ?? []));
  }

  /**
   * Cuando empezo cada clase de las deudas de origen `ASISTENCIA_CLASE` (U-39), por `claseId`.
   *
   * <p>La obligacion trae el `claseId` y no la fecha de la clase, y `devengadaEn` es cuando se
   * registro la asistencia, que no es lo mismo si se corrigio dias despues. Se lee el detalle de
   * cada clase distinta (`clase:read`, que tiene quien mira la cuenta corriente). Una clase que no
   * se pudo leer <b>no voltea la cuenta corriente</b>: queda afuera del mapa y la fila dice
   * "Clase asistida" sin fecha.
   *
   * <p>Cada clase se pide a <b>su</b> sede: un paciente puede asistir a clases de otra sede del
   * mismo centro, y pedirla a la sede activa da 404 "La clase no existe".
   */
  inicioDeClases(
    clases: readonly { readonly claseId: number; readonly consultorioId: number }[],
  ): Observable<Readonly<Record<number, string>>> {
    const sedeDe = new Map<number, number>();
    for (const { claseId, consultorioId } of clases) {
      if (!sedeDe.has(claseId)) sedeDe.set(claseId, consultorioId);
    }
    if (sedeDe.size === 0) {
      return of({});
    }
    return forkJoin(
      [...sedeDe].map(([claseId, consultorioId]) =>
        this.clases.verClase({ consultorioId, claseId }).pipe(
          map((clase) => [claseId, clase.inicio] as const),
          catchError(() => of([claseId, undefined] as const)),
        ),
      ),
    ).pipe(
      map((pares) =>
        Object.fromEntries(pares.filter((par): par is readonly [number, string] => !!par[1])),
      ),
    );
  }

  /**
   * La cuenta corriente del paciente, de la mas reciente a la mas vieja.
   *
   * <p>Hasta el contrato 0.21.0 este metodo se llamaba `deLaPersona1`, con un `1` que no era un
   * typo: `GET /obligaciones` y `GET /cobros` declaraban el <b>mismo</b> `operationId` y el
   * generador desambiguaba sufijando el segundo. El numero se asignaba por orden de aparicion, asi
   * que agregar o renombrar cualquier operacion homonima se lo pasaba a otra y esta linea dejaba de
   * compilar en un archivo que nadie habia tocado.
   *
   * <p>Corregido en el backend en 0.22.0 —`operationId` unicos, con un gate del contrato que falla
   * si alguno vuelve a venir sufijado—. Queda anotado porque explica por que estos nombres son
   * largos: `obligacionesDeLaPersona` y no `deLaPersona` es lo que los mantiene unicos.
   */
  deLaPersona(consultorioId: number, personaId: number): Observable<readonly Obligacion[]> {
    return this.api.obligacionesDeLaPersona({ consultorioId, personaId });
  }

  /**
   * Anula una deuda con motivo obligatorio.
   *
   * <p><b>No la borra.</b> Una deuda que desaparece de la base es una cuenta corriente que no
   * cuadra y que nadie puede auditar despues, y por eso el motivo no es opcional aca aunque otras
   * bajas del sistema lo dejen vacio.
   *
   * <p>`version` es la que se leyo: sin ella dos administrativos mirando la misma pantalla se
   * pisan en silencio. La respuesta trae la obligacion anulada —con su estado y su version nueva—
   * y no un 204, justamente para que la pantalla pueda seguir operando sin releer.
   */
  anular(
    consultorioId: number,
    obligacionId: number,
    motivo: string,
    version: number,
  ): Observable<Obligacion> {
    return this.api.anularObligacion({
      consultorioId,
      obligacionId,
      anularObligacion: { motivo, version },
    });
  }

  // -------------------------------------------------------------------------------------
  // Cobros — M19, AKINE-07.02
  // -------------------------------------------------------------------------------------

  /**
   * Registra un cobro y lo imputa a las deudas indicadas.
   *
   * <p><b>`idempotencyKey` no es opcional en la practica.</b> El contrato la declara opcional
   * porque el backend acepta un cuerpo sin ella, pero sin clave un doble click cobra dos veces y
   * emite dos comprobantes correlativos. Por eso esta fachada la exige en el tipo: dejarla
   * opcional aca seria dejar abierta la unica puerta por la que este circuito duplica dinero.
   *
   * <p>Reintentar con la <b>misma</b> clave y el mismo contenido devuelve el mismo cobro con el
   * mismo comprobante; con otro contenido devuelve 409 `idempotency-key-conflict`.
   *
   * <p>El cuerpo se arma afuera, y afuera se garantiza que las dos sumas den el total: el servidor
   * lo revalida y responde 400 `cobro-no-cuadra`. Los importes llegan aca ya convertidos desde
   * centavos enteros —ver `models/dinero.ts`—: esta clase no hace ninguna cuenta.
   */
  registrarCobro(
    consultorioId: number,
    cobro: RegistrarCobro & { readonly idempotencyKey: string },
  ): Observable<Cobro> {
    return this.cobros.registrarCobro({ consultorioId, registrarCobro: cobro });
  }

  /** Los cobros del paciente en toda la organizacion, del mas reciente al mas viejo. */
  cobrosDeLaPersona(consultorioId: number, personaId: number): Observable<readonly Cobro[]> {
    return this.cobros.cobrosDeLaPersona({ consultorioId, personaId });
  }

  /**
   * Un cobro con su comprobante, sus medios y sus imputaciones.
   *
   * <p><b>Es la reimpresion, y por eso existe.</b> Sin esta lectura, un operador que necesita el
   * comprobante otra vez tendria como unica salida volver a registrar el cobro, que es
   * exactamente lo que la clave de idempotencia trata de evitar.
   *
   * <p>El listado ya trae medios e imputaciones, asi que releer no agrega campos: agrega
   * <b>frescura</b>. El comprobante que se reimprime es el que esta guardado ahora, no el que se
   * cargo en memoria hace veinte minutos.
   */
  verCobro(consultorioId: number, cobroId: number): Observable<Cobro> {
    return this.cobros.verCobro({ consultorioId, cobroId });
  }

  // -------------------------------------------------------------------------------------
  // Anulacion, reintegro e imputacion posterior — F-3, contrato 0.54.0
  // -------------------------------------------------------------------------------------

  /**
   * Anula un cobro con motivo. <b>No lo borra</b>: el comprobante queda usado, las imputaciones
   * devuelven saldo a sus deudas y los movimientos de caja se revierten del lado del servidor.
   * Pide `cobro:register` y `caja:operate`.
   */
  anularCobro(consultorioId: number, cobroId: number, motivo: string): Observable<Cobro> {
    return this.cobros.anularCobro({ consultorioId, cobroId, anularCobro: { motivo } });
  }

  /**
   * Devuelve en dinero parte del saldo a favor. Sale de la caja: en efectivo exige jornada abierta
   * y plata en el cajon. Pide `cobro:register` y `caja:operate`. La clave es obligatoria en el tipo
   * por la misma razon que en `registrarCobro`: sin ella un doble click devuelve dos veces.
   */
  reintegrarSaldoAFavor(
    consultorioId: number,
    cobroId: number,
    reintegro: ReintegrarSaldoAFavor & { readonly idempotencyKey: string },
  ): Observable<ReintegroDeCobro> {
    return this.cobros.reintegrarSaldoAFavor({
      consultorioId,
      cobroId,
      reintegrarSaldoAFavor: reintegro,
    });
  }

  /**
   * Aplica parte del saldo a favor a <b>una</b> deuda. No mueve caja: la plata entro al cobrar.
   * Una deuda por pedido —la clave de idempotencia es de la fila—, asi que imputar a varias son
   * varios pedidos en serie.
   */
  imputarSaldoAFavor(
    consultorioId: number,
    cobroId: number,
    imputacion: ImputarSaldoAFavor & { readonly idempotencyKey: string },
  ): Observable<Cobro> {
    return this.cobros.imputarSaldoAFavor({
      consultorioId,
      cobroId,
      imputarSaldoAFavor: imputacion,
    });
  }
}
