import { Injectable, inject, signal } from '@angular/core';

import {
  ContextoDeTurno,
  SolicitudDeTurnos,
  VistaInicialDeTurno,
} from '../models/contexto-de-turno';
import { RegresoStore } from './regreso.store';

/** Clave con la que el turno se guarda en {@link RegresoStore}. */
export const REGRESO_AL_TURNO = 'turno';

/**
 * La puerta de entrada al flujo unico de turnos (TURNO - Tecnico §1 y §3).
 *
 * <p>Cualquier pantalla pide "nuevo turno" o "ver este turno" con lo que ya sabe, sin importar la
 * feature `scheduling`, que sigue siendo lazy (ADR-0004). El shell escucha la solicitud y monta el
 * panel en su propio chunk. Es chico a proposito: vive en la carga inicial.
 *
 * <p>`cambios` sube cada vez que el flujo toca un turno: las pantallas que muestran turnos lo escuchan
 * y releen en su lugar, sin perder fecha, filtros ni scroll (TURNO - Tecnico §86 a §88).
 */
@Injectable({ providedIn: 'root' })
export class FlujoDeTurnosStore {
  private readonly actual = signal<SolicitudDeTurnos | null>(null);
  private readonly contador = signal(0);
  private readonly regresos = inject(RegresoStore);

  readonly solicitud = this.actual.asReadonly();
  readonly cambios = this.contador.asReadonly();
  /**
   * Recuerda el turno y la pantalla desde la que se abrió, antes de navegar a otra: el shell
   * ofrece «Volver al turno» y al volver reabre el detalle (08/12/2026).
   */
  recordarRegreso(turnoId: number, url: string): void {
    this.regresos.recordar({
      etiqueta: 'Volver al turno',
      url,
      clave: REGRESO_AL_TURNO,
      valor: turnoId,
    });
  }

  nuevoTurno(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'nuevo', contexto });
  }

  programacionMultiple(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'multiple', contexto });
  }

  verTurno(turnoId: number, vista?: VistaInicialDeTurno): void {
    this.regresos.olvidar();
    this.actual.set({ tipo: 'detalle', turnoId, vista });
  }

  listaDeEspera(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'espera', contexto });
  }

  bloqueoDeAgenda(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'bloqueo', contexto });
  }

  cerrar(): void {
    this.actual.set(null);
  }

  notificarCambio(): void {
    this.contador.update((valor) => valor + 1);
  }
}
