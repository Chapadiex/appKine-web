import { esInitPointDeMercadoPago } from './init-point-de-mercado-pago';

describe('esInitPointDeMercadoPago', () => {
  it.each([
    ['https://www.mercadopago.com.ar/checkout/v1/redirect?pref_id=1', true],
    ['https://sandbox.mercadopago.com.ar/checkout/v1/redirect?pref_id=1', true],
    ['http://www.mercadopago.com.ar/checkout', false],
    ['https://evilmercadopago.com/checkout', false],
    ['https://mercadopago.com.evil.com/checkout', false],
    ['https://www.mercadopago.com.ar@evil.com/checkout', false],
    ['no es una url', false],
    [undefined, false],
  ])('%s → %s', (url, esperado) => {
    expect(esInitPointDeMercadoPago(url)).toBe(esperado);
  });
});
