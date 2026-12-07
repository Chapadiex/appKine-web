import { MovimientoDeCajaTipoEnum } from '../../../api/generated/model/movimiento-de-caja';

/** Como se lee el tipo de un movimiento de caja (M20). */
export function tipoDeMovimientoEnPalabras(tipo: string | undefined): string {
  switch (tipo) {
    case MovimientoDeCajaTipoEnum.INGRESO:
      return 'Ingreso';
    case MovimientoDeCajaTipoEnum.EGRESO:
      return 'Egreso';
    case MovimientoDeCajaTipoEnum.REVERSION_DE_INGRESO:
      return 'Reversión de ingreso';
    case MovimientoDeCajaTipoEnum.REVERSION_DE_EGRESO:
      return 'Reversión de egreso';
    default:
      return tipo ?? '';
  }
}

/**
 * `true` si el movimiento saca plata. El importe del contrato es siempre positivo: el signo lo da
 * el tipo, y una reversion de ingreso resta tanto como un egreso.
 */
export function restaDelSaldo(tipo: string | undefined): boolean {
  return (
    tipo === MovimientoDeCajaTipoEnum.EGRESO ||
    tipo === MovimientoDeCajaTipoEnum.REVERSION_DE_INGRESO
  );
}

/** De dónde salió un movimiento de plata, en palabras de la pantalla de Movimientos. */
export function origenDeMovimientoEnPalabras(origen: string | undefined): string {
  switch (origen) {
    case 'COBRO':
      return 'Cobro a paciente';
    case 'PAGO_FINANCIADOR':
      return 'Pago de obra social';
    case 'MANUAL':
      return 'Registro manual';
    case 'PAGO_EGRESO':
      return 'Pago de un egreso';
    case 'REVERSION':
      return 'Reversión';
    case 'REINTEGRO':
      return 'Reintegro al paciente';
    default:
      return origen ?? '';
  }
}

export const ORIGENES_DE_MOVIMIENTO: readonly string[] = [
  'COBRO',
  'PAGO_FINANCIADOR',
  'MANUAL',
  'PAGO_EGRESO',
  'REINTEGRO',
  'REVERSION',
];
