import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subject, filter, firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { leerEventosSse } from '../sse/lector-sse';
import { AuthTokenStore } from './auth-token.store';
import { PerfilPropioStore } from './perfil-propio.store';
import { SessionService } from './session.service';
import { TenantContextStore } from './tenant-context.store';

export type TemaEnVivo = 'turnos' | 'caja' | 'cobros';

/** Algo se grabo en la sede: lo mando el servidor por el stream de cambios. */
export interface CambioEnVivo {
  readonly tema: TemaEnVivo;
  readonly tipo: 'alta' | 'cambio';
  /** Ids de turno, de movimiento de caja o de cobro; puede venir vacio. */
  readonly ids: readonly number[];
  /** Personas afectadas (turnos y cobros); vacio si no viene. */
  readonly personaIds: readonly number[];
  readonly cuentaId: number | null;
  /** Lo hizo la cuenta de esta sesion: la pantalla se actualiza, pero no se avisa. */
  readonly propio: boolean;
}

/** Espera antes de reconectar, en milisegundos; la ultima se repite. A cada una se le suma azar. */
export const ESPERAS_DE_RECONEXION = [1000, 2000, 5000, 10000, 30000] as const;
const AZAR_MS = 1000;

/**
 * Los cambios de la sede en vivo (`GET /consultorios/{id}/cambios`, SSE).
 *
 * <p><b>Una sola conexion por pestania</b>, y solo mientras alguna pantalla este suscripta a
 * {@link cambios}: se abre con sesion y sede, se cierra al salir de la ultima pantalla, al cerrar
 * sesion o al cambiar de sede (y se abre la de la nueva). El cliente generado no lee streams, asi
 * que va con `fetch`, el `Authorization` a mano y un refresco ante el 401, como la consulta a la
 * biblioteca. La reconexion es silenciosa: no hay indicador en pantalla.
 *
 * <p>El destino se arma con la identidad y la sede, <b>no con `contextEpoch`</b>: ese avanza en cada
 * refresco del token y cortaria la conexion sin que nada haya cambiado.
 */
@Injectable({ providedIn: 'root' })
export class CambiosEnVivo {
  private readonly token = inject(AuthTokenStore);
  private readonly sesion = inject(SessionService);
  private readonly tenant = inject(TenantContextStore);
  private readonly perfil = inject(PerfilPropioStore);

  private readonly suscriptores = signal(0);
  private readonly eventos = new Subject<CambioEnVivo>();
  private readonly reconexiones = new Subject<void>();

  /** La conexion volvio: pudo perderse algo, las pantallas releen en silencio. */
  readonly reconectado: Observable<void> = this.reconexiones.asObservable();

  private readonly destino = computed(() => {
    const consultorioId = this.tenant.consultorioId();
    return this.suscriptores() > 0 && consultorioId !== null && this.sesion.estado() === 'activa'
      ? `${this.sesion.epocaDeIdentidad()}:${this.tenant.organizationId()}:${consultorioId}`
      : null;
  });

  private conectadoA: string | null = null;
  private aborto: AbortController | null = null;

  constructor() {
    effect(() => {
      const destino = this.destino();
      untracked(() => this.ajustar(destino));
    });
  }

  /** Los cambios de un tema. Mientras haya alguien suscripto, la conexion queda abierta. */
  cambios(tema: TemaEnVivo): Observable<CambioEnVivo> {
    return new Observable<CambioEnVivo>((suscriptor) => {
      const suscripcion = this.eventos
        .pipe(filter((cambio) => cambio.tema === tema))
        .subscribe(suscriptor);
      untracked(() => this.suscriptores.update((n) => n + 1));
      return () => {
        suscripcion.unsubscribe();
        untracked(() => this.suscriptores.update((n) => n - 1));
      };
    });
  }

  private ajustar(destino: string | null): void {
    if (destino === this.conectadoA) {
      return;
    }
    this.aborto?.abort();
    this.aborto = null;
    this.conectadoA = destino;
    const consultorioId = this.tenant.consultorioId();
    if (destino === null || consultorioId === null) {
      return;
    }
    this.perfil.asegurarCargado();
    this.aborto = new AbortController();
    this.mantener(consultorioId, this.aborto.signal).catch(() => undefined);
  }

  private async mantener(consultorioId: number, signal: AbortSignal): Promise<void> {
    let intento = 0;
    // Hubo una conexion, o un intento fallido: en el medio pudo grabarse algo.
    let pudoPerderse = false;
    while (!signal.aborted) {
      try {
        let respuesta = await this.pedir(consultorioId, signal);
        if (respuesta.status === 401) {
          try {
            await firstValueFrom(this.sesion.refrescar());
          } catch (error) {
            const estado = (error as { status?: number }).status;
            // La sesion termino: insistir no la trae de vuelta.
            if (estado === 401 || estado === 403) {
              return;
            }
            throw error;
          }
          respuesta = await this.pedir(consultorioId, signal);
        }
        // Sin permiso, o la sede de la sesion ya no es esta.
        if (respuesta.status === 403 || respuesta.status === 404) {
          return;
        }
        if (respuesta.ok && respuesta.body) {
          for await (const { evento, datos } of leerEventosSse(respuesta.body)) {
            if (signal.aborted) {
              return;
            }
            if (evento === 'listo') {
              intento = 0;
              if (pudoPerderse) {
                this.reconexiones.next();
              }
              pudoPerderse = true;
            } else if (evento === 'cambio') {
              this.publicar(datos);
            }
          }
        }
      } catch {
        // Corte de red o del servidor: se reintenta abajo.
      }
      if (signal.aborted) {
        return;
      }
      pudoPerderse = true;
      const base = ESPERAS_DE_RECONEXION[Math.min(intento, ESPERAS_DE_RECONEXION.length - 1)];
      intento++;
      await esperar(base + Math.random() * AZAR_MS, signal);
    }
  }

  private pedir(consultorioId: number, signal: AbortSignal): Promise<Response> {
    const token = this.token.token();
    return fetch(`${environment.apiBaseUrl}/api/v1/consultorios/${consultorioId}/cambios`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        Accept: 'text/event-stream',
      },
      credentials: 'include',
      signal,
    });
  }

  /** Un evento ilegible se ignora: la conexion sigue. */
  private publicar(datos: string): void {
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = JSON.parse(datos) as Record<string, unknown>;
    } catch {
      return;
    }
    const tema = cuerpo?.['tema'];
    const tipo = cuerpo?.['tipo'];
    if (
      (tema !== 'turnos' && tema !== 'caja' && tema !== 'cobros') ||
      (tipo !== 'alta' && tipo !== 'cambio')
    ) {
      return;
    }
    const ids = numeros(cuerpo['ids']);
    const personaIds = numeros(cuerpo['personaIds']);
    const cuentaId = typeof cuerpo['cuentaId'] === 'number' ? cuerpo['cuentaId'] : null;
    const propio = cuentaId !== null && cuentaId === this.perfil.perfil()?.accountId;
    this.eventos.next({ tema, tipo, ids, personaIds, cuentaId, propio });
  }
}

function numeros(valor: unknown): number[] {
  return Array.isArray(valor) ? valor.filter((n): n is number => typeof n === 'number') : [];
}

function esperar(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolver) => {
    const terminar = (): void => {
      clearTimeout(temporizador);
      signal.removeEventListener('abort', terminar);
      resolver();
    };
    const temporizador = setTimeout(terminar, ms);
    signal.addEventListener('abort', terminar);
  });
}
