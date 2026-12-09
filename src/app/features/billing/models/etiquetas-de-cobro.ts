import { MedioDeCobroMedioEnum } from '../../../api/generated/model/medio-de-cobro';
import { formatearInstante } from '../../../shared/utils/instantes';

/**
 * Textos del cobro (M19, AKINE-07.02).
 *
 * <p>Igual que `etiquetas-de-obligacion.ts`: <b>aca no se hace aritmetica de plata</b>. El
 * formateo de importes sigue siendo de ese archivo —hay una sola forma de escribir un importe en
 * esta feature— y las cuentas viven en `dinero.ts`, en centavos enteros.
 */

/**
 * Los cinco medios, en el orden en que se usan en un mostrador.
 *
 * <p>Sale del enum generado y no de una lista escrita a mano: si el backend agrega un medio, esto
 * lo ofrece solo. Una lista propia se quedaria vieja en silencio y el operador elegiria
 * "efectivo" para algo que no lo es, que es exactamente lo que descuadra un arqueo sin dejar
 * rastro.
 */
export const MEDIOS_DE_COBRO: readonly MedioDeCobroMedioEnum[] = [
  MedioDeCobroMedioEnum.EFECTIVO,
  MedioDeCobroMedioEnum.TRANSFERENCIA,
  MedioDeCobroMedioEnum.TARJETA_DEBITO,
  MedioDeCobroMedioEnum.TARJETA_CREDITO,
  MedioDeCobroMedioEnum.OTRO,
];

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

/**
 * Dibujo de cada medio para `app-icono [trazo]`: viven en la feature y no en `TRAZOS` para no
 * sumar al bundle inicial. Billete, flechas de ida y vuelta, tarjeta y billetera.
 */
const TARJETA = 'M3 6.5h18v11H3zM3 10h18M6.5 14.5h4';
export function iconoDelMedio(medio: string | undefined): string {
  switch (medio) {
    case MedioDeCobroMedioEnum.EFECTIVO:
      return 'M2.5 7h19v10h-19zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5M5.5 12h.01M18.5 12h.01';
    case MedioDeCobroMedioEnum.TRANSFERENCIA:
      return 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4';
    case MedioDeCobroMedioEnum.TARJETA_DEBITO:
    case MedioDeCobroMedioEnum.TARJETA_CREDITO:
      return TARJETA;
    default:
      return 'M4 7.5h14.5a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18zM4 7.5l11-3v3M16 13.5h.01';
  }
}

/**
 * Fecha y hora legibles de un instante UTC, en la zona de la sede (`DiaDeLaSede.zona()`). Un
 * comprobante sin hora no se puede ubicar en el dia, y con la hora del navegador se ubica en otro.
 */
export function instanteEnPalabras(instante: string | undefined, zona = ''): string {
  return formatearInstante(instante, zona) ?? '';
}
