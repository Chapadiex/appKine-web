import { InjectionToken, Type } from '@angular/core';

/**
 * Puente entre la ficha (feature person) y el resumen clínico (feature clinical) sin que una
 * feature importe de la otra (ADR-0004, regla 4). El token trae su cargador por defecto; la ficha lo
 * pinta con `NgComponentOutlet` y le pasa las entradas de `EntradasDelResumenClinico`.
 *
 * Maquetación: el componente clínico tiene `:host { display: contents }` y sus tarjetas se ubican
 * en la grilla de seis columnas de la ficha, cada una con su ancho según lo que haya: lo vacío no
 * ocupa una tarjeta. El turno va como una línea dentro del caso.
 */
export interface AvisoDelResumen {
  readonly texto: string;
  /** En ámbar, con su ícono: pide hacer algo. */
  readonly requiereAccion: boolean;
  /** Ruta absoluta del destino, como arreglo de `routerLink`. */
  readonly ruta: readonly (string | number)[];
  readonly query?: Readonly<Record<string, string>>;
}

/**
 * El turno del paciente, como una línea dentro del caso (el profesional no tiene tarjeta de turno).
 * `undefined` (cargando o sin permiso de turnos): no se pinta.
 */
export type LineaDeTurnoDelResumen =
  | {
      readonly tipo: 'turno';
      readonly rotulo: 'Próximo turno' | 'Turno de hoy';
      readonly cuando: string;
      /** Acaba de cambiar en vivo (marca) o de entrar («Nuevo»). */
      readonly recien?: boolean;
      readonly nuevo?: boolean;
    }
  | { readonly tipo: 'sin-turno' }
  | { readonly tipo: 'error' };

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
  readonly turno: LineaDeTurnoDelResumen | undefined;
  /** «Ver el turno»: abre el panel del turno, que maneja la ficha. */
  readonly alVerElTurno: () => void;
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
