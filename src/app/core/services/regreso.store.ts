import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

/** A dónde vuelve el botón flotante y qué reabre al llegar. */
export interface Regreso {
  /** Texto del botón, por ejemplo «Volver al turno». */
  readonly etiqueta: string;
  /** URL de la pantalla de origen, con su query (fecha, filtros). */
  readonly url: string;
  /**
   * Lo que la pantalla de origen reabre al volver (un panel, una fila). Lo toma ella con
   * {@link RegresoStore.tomar}: el componente que lo pidió ya no existe cuando se vuelve.
   */
  readonly clave?: string;
  readonly valor?: unknown;
}

/**
 * Ida y vuelta entre pantallas (08/12/2026).
 *
 * <p>Un panel que manda a otra pantalla (el turno a la ficha del paciente, un movimiento de caja a
 * Pagos y saldos) recuerda de dónde salió. El shell muestra abajo un botón «Volver…» que lleva a esa
 * URL; al llegar, la pantalla de origen toma con {@link tomar} lo que tenía abierto y lo reabre.
 * Vive en la carga inicial y no sabe de dominio.
 */
@Injectable({ providedIn: 'root' })
export class RegresoStore {
  private readonly router = inject(Router);
  private readonly actual = signal<Regreso | null>(null);
  private pendiente: { clave: string; valor: unknown } | null = null;

  readonly regreso = this.actual.asReadonly();

  recordar(regreso: Regreso): void {
    this.actual.set(regreso);
  }

  olvidar(): void {
    this.actual.set(null);
  }

  /** Vuelve a la pantalla de origen; `alLlegar` corre cuando la navegación terminó. */
  volver(alLlegar?: (regreso: Regreso) => void): void {
    const regreso = this.actual();
    if (regreso === null) {
      return;
    }
    this.actual.set(null);
    this.pendiente = regreso.clave ? { clave: regreso.clave, valor: regreso.valor } : null;
    this.router
      .navigateByUrl(regreso.url)
      .then(() => alLlegar?.(regreso))
      .catch(() => undefined);
  }

  /** Lo que la pantalla de origen tenía abierto, una sola vez. */
  tomar<T>(clave: string): T | null {
    if (this.pendiente?.clave !== clave) {
      return null;
    }
    const valor = this.pendiente.valor as T;
    this.pendiente = null;
    return valor;
  }
}
