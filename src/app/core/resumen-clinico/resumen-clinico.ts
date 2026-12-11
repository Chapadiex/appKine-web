import { InjectionToken, Type } from '@angular/core';

/**
 * Puente entre la ficha (feature person) y el resumen clínico (feature clinical) sin que una
 * feature importe de la otra (ADR-0004, regla 4). El token trae su cargador por defecto; la ficha lo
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
  /**
   * El nombre del financiador («UOM») o null si es particular. El resumen clínico antepone «Cubre »
   * y agrega la autorización si la conoce.
   */
  readonly financiador: string | null;
  /** URL de la ficha, para el «Volver al Resumen» de los destinos. */
  readonly urlDelResumen: string;
}

// El cargador vive acá y no en app.config.ts: así el token solo entra en el chunk de la ficha y no
// suma al bundle inicial. core/ no es una feature, así que puede apuntar a clinical (ADR-0004).
export const CARGADOR_DEL_RESUMEN_CLINICO = new InjectionToken<() => Promise<Type<unknown>>>(
  'CARGADOR_DEL_RESUMEN_CLINICO',
  {
    providedIn: 'root',
    factory: () => () =>
      import('../../features/clinical/resumen/resumen-clinico-del-paciente').then(
        (m) => m.ResumenClinicoDelPaciente,
      ),
  },
);
