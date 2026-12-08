import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import {
  ContextoDeTurno,
  SolicitudDeTurnos,
  VistaInicialDeTurno,
} from '../models/contexto-de-turno';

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
  private readonly router = inject(Router);
  private readonly regreso = signal<{ turnoId: number; url: string } | null>(null);

  readonly solicitud = this.actual.asReadonly();
  readonly cambios = this.contador.asReadonly();
  /** Turno del que se salió a otra pantalla: el shell ofrece «Volver al turno» (08/12/2026). */
  readonly turnoDeRegreso = this.regreso.asReadonly();

  /** Recuerda el turno y la pantalla desde la que se abrió, antes de navegar a otra. */
  recordarRegreso(turnoId: number, url: string): void {
    this.regreso.set({ turnoId, url });
  }

  /** Vuelve a la pantalla de origen y reabre el detalle del turno. */
  volverAlTurno(): void {
    const regreso = this.regreso();
    if (regreso === null) {
      return;
    }
    this.regreso.set(null);
    this.router
      .navigateByUrl(regreso.url)
      .then(() => this.verTurno(regreso.turnoId))
      .catch(() => undefined);
  }

  olvidarRegreso(): void {
    this.regreso.set(null);
  }

  nuevoTurno(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'nuevo', contexto });
  }

  programacionMultiple(contexto: ContextoDeTurno): void {
    this.actual.set({ tipo: 'multiple', contexto });
  }

  verTurno(turnoId: number, vista?: VistaInicialDeTurno): void {
    this.regreso.set(null);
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
