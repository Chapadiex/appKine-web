import { MedioDeCobroMedioEnum } from '../../api/generated/model/medio-de-cobro';

/**
 * Rotulo de un medio de pago.
 *
 * <p>`OTRO` no se rotula "Otro" a secas: existe para billeteras virtuales, cheques y descuentos de
 * convenio, y un rotulo que no lo diga hace que nadie lo elija.
 */
export function medioEnPalabras(medio: string | undefined): string {
  switch (medio) {
    case MedioDeCobroMedioEnum.EFECTIVO:
      return 'Efectivo';
    case MedioDeCobroMedioEnum.TRANSFERENCIA:
      return 'Transferencia';
    case MedioDeCobroMedioEnum.TARJETA_DEBITO:
      return 'Tarjeta de debito';
    case MedioDeCobroMedioEnum.TARJETA_CREDITO:
      return 'Tarjeta de credito';
    case MedioDeCobroMedioEnum.OTRO:
      return 'Otro (billetera, cheque, convenio)';
    default:
      return medio ?? '';
  }
}
