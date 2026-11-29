/**
 * Si el `initPoint` que devolvió el servidor es una dirección a la que se puede mandar al
 * navegador: https y un dominio de Mercado Pago. El valor viene de la red, así que nunca se
 * redirige a otra cosa.
 *
 * <p>Vive en `shared/utils` porque lo usan la landing (compra directa) y `organization` (pago de la
 * suscripción), y un feature no importa de otro. No sabe de dominio: sólo valida una URL.
 */
import { isDevMode } from '@angular/core';

const HOST_DE_MERCADO_PAGO = /(^|\.)(mercadopago\.com|mercadopago\.com\.ar|mercadolibre\.com)$/;

/**
 * Simulador local de Mercado Pago (`AKINE/.claude/mp-falso.mjs`). Sólo se acepta en modo
 * desarrollo: el build de producción apaga `isDevMode()` y no lo admite nunca.
 */
const SIMULADOR_LOCAL = 'http://localhost:8098';

export function esInitPointDeMercadoPago(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (isDevMode() && u.origin === SIMULADOR_LOCAL) return true;
    return u.protocol === 'https:' && HOST_DE_MERCADO_PAGO.test(u.hostname);
  } catch {
    return false;
  }
}
