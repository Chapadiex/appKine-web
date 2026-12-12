/**
 * Contrato entre el resumen clínico del paciente y sus tarjetas «Para hoy», «Antecedentes» y
 * «Casos anteriores». El resumen arma estos datos ya listos para mostrar; las tarjetas solo los
 * pintan.
 */

/** Un renglón de «Para hoy». */
export interface ItemParaHoyDelResumen {
  readonly texto: string;
  /** En ámbar, con su ícono: pide hacer algo. */
  readonly requiereAccion: boolean;
  /** Ruta absoluta del destino, como arreglo de `routerLink`. */
  readonly ruta: readonly (string | number)[];
  readonly query?: Readonly<Record<string, string>>;
}

/** Un renglón de «Antecedentes»: «Quirúrgico: apendicectomía (2012)». */
export interface AntecedenteDelResumen {
  /** «Quirúrgico», «Familiar», … ya con mayúscula inicial. */
  readonly tipo: string;
  readonly texto: string;
  /**
   * Cambia lo que se puede hacer en la sesión: una alergia o una condición médica de la lista
   * (marcapasos, embarazo, cáncer, epilepsia, cardiopatía, anticoagulado, osteoporosis).
   */
  readonly precaucion: boolean;
  readonly esAlergia: boolean;
  /** Lo cargó el paciente en su formulario de ingreso. */
  readonly declarado: boolean;
}

/** Un renglón de «Casos anteriores»: nombre arriba, «mm/aaaa → mm/aaaa · N sesiones · alta» abajo. */
export interface CasoAnteriorDelResumen {
  readonly casoId: number;
  /** «Hombro izquierdo». */
  readonly zona: string;
  /** mm/aaaa */
  readonly desde: string;
  /** mm/aaaa */
  readonly hasta: string;
  readonly sesiones: number;
  /** «alta» o el motivo de cierre en minúscula. */
  readonly cierre: string;
  /** Ruta absoluta de la página del caso. */
  readonly ruta: readonly (string | number)[];
}
