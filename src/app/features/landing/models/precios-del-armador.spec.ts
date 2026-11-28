import { PrecioResponseConceptoEnum } from '../../../api/generated/model/precio-response';
import { PreciosVigentesResponse } from '../../../api/generated/model/precios-vigentes-response';
import { cotizar } from './precios-del-armador';

const precios = {
  precios: [
    { concepto: PrecioResponseConceptoEnum.PLAN, codigo: 'CRECIMIENTO', montoMensual: 30000 },
    { concepto: PrecioResponseConceptoEnum.SEGUNDO_SERVICIO, montoMensual: 15000 },
    { concepto: PrecioResponseConceptoEnum.ADICIONAL, codigo: 'IA', montoMensual: 20000 },
  ],
  escalones: [
    { mesesDesde: 3, porcentaje: 5 },
    { mesesDesde: 6, porcentaje: 10 },
    { mesesDesde: 12, porcentaje: 15 },
  ],
} as PreciosVigentesResponse;

describe('cotizar', () => {
  it('suma segundo servicio e IA y aplica el escalón de 12 meses', () => {
    const c = cotizar(precios, 'crecimiento', 'ambos', 'si', 12);
    expect(c?.mensual).toBe(65000);
    expect(c?.total).toBe(663000);
    expect(c?.porcentajeDescuento).toBe(15);
  });

  it('no aplica descuento por debajo del primer escalón', () => {
    expect(cotizar(precios, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(30000);
  });

  it('sin precios no hay montos', () => {
    expect(cotizar(null, 'base', 'ambos', 'si', 3)).toBeNull();
    expect(cotizar({}, 'crecimiento', 'kinesiologia', 'no', 3)).toBeNull();
  });

  it('sin precio del segundo servicio no hay montos si se eligen los dos', () => {
    const sinSegundo = {
      ...precios,
      precios: precios.precios!.filter((p) => p.concepto !== 'SEGUNDO_SERVICIO'),
    };
    expect(cotizar(sinSegundo, 'crecimiento', 'ambos', 'no', 1)).toBeNull();
    expect(cotizar(sinSegundo, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(30000);
  });

  it('sin precio de la IA no hay montos si se suma la IA', () => {
    const sinIa = {
      ...precios,
      precios: precios.precios!.filter((p) => p.concepto !== 'ADICIONAL'),
    };
    expect(cotizar(sinIa, 'crecimiento', 'kinesiologia', 'si', 1)).toBeNull();
    expect(cotizar(sinIa, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(30000);
  });
});
