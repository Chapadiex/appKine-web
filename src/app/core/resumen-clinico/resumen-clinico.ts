import { InjectionToken, Type } from '@angular/core';

/**
 * Puente entre la ficha (feature person) y el resumen clínico (feature clinical) sin que una
 * feature importe de la otra (ADR-0004, regla 4). `app.config.ts` provee el cargador; la ficha lo
 * pinta con `NgComponentOutlet` y le pasa las entradas de `EntradasDelResumenClinico`.
 *
 * Maquetación: el componente clínico tiene `:host { display: contents }` y sus cuatro tarjetas se
 * ubican solas en la grilla de la ficha con `grid-area`: `caso`, `hoy`, `antecedentes` y `casos`.
 * La ficha define la grilla y pone la tarjeta del turno en el área `turno`.
 */
export interface AvisoDelResumen {
  readonly texto: string;
  /** En ámbar, con su ícono: pide hacer algo. */
  readonly requiereAccion: boolean;
  /** Ruta absoluta del destino, como arreglo de `routerLink`. */
  readonly ruta: readonly (string | number)[];
  readonly query?: Readonly<Record<string, string>>;
}

export interface EntradasDelResumenClinico {
  readonly personaId: number;
  /** Avisos que conoce la ficha y van al final de «Para hoy» (credencial vencida, etc.). */
  readonly avisosExtra: readonly AvisoDelResumen[];
  /** «Cubre UOM» o null si es particular; la autorización la agrega el resumen clínico si la conoce. */
  readonly financiador: string | null;
  /** URL de la ficha, para el «Volver al Resumen» de los destinos. */
  readonly urlDelResumen: string;
}

export const CARGADOR_DEL_RESUMEN_CLINICO = new InjectionToken<() => Promise<Type<unknown>>>(
  'CARGADOR_DEL_RESUMEN_CLINICO',
);
