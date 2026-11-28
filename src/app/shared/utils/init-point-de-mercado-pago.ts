/**
 * Si el `initPoint` que devolvió el servidor es una dirección a la que se puede mandar al
 * navegador: https y un dominio de Mercado Pago. El valor viene de la red, así que nunca se
 * redirige a otra cosa.
 *
 * <p>Vive en `shared/utils` porque lo usan la landing (compra directa) y `organization` (pago de la
 * suscripción), y un feature no importa de otro. No sabe de dominio: sólo valida una URL.
 */
const HOST_DE_MERCADO_PAGO = /(^|\.)(mercadopago\.com|mercadopago\.com\.ar|mercadolibre\.com)$/;

export function esInitPointDeMercadoPago(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && HOST_DE_MERCADO_PAGO.test(u.hostname);
  } catch {
    return false;
  }
}
