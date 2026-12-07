import { PreciosVigentesResponse } from '../../../api/generated/model/precios-vigentes-response';
import { formatearDolares, matrizDePrecios, cotizar } from './precios-del-armador';

const plan = (codigo: string, servicios: string, montoMensual: number) => ({
  concepto: 'PLAN',
  codigo,
  servicios,
  montoMensual,
});

const precios = {
  precios: [
    plan('BASE', 'ACTIVIDADES', 10),
    plan('BASE', 'KINESIOLOGIA', 15),
    plan('BASE', 'AMBOS', 20),
    plan('CRECIMIENTO', 'ACTIVIDADES', 30),
    plan('CRECIMIENTO', 'KINESIOLOGIA', 50),
    plan('CRECIMIENTO', 'AMBOS', 65),
    plan('RED', 'ACTIVIDADES', 60),
    plan('RED', 'KINESIOLOGIA', 100),
    plan('RED', 'AMBOS', 120),
    { concepto: 'ADICIONAL', codigo: 'IA', montoMensual: 15 },
    { concepto: 'ADICIONAL', codigo: 'IA_PROPIA', montoMensual: 5 },
  ],
  escalones: [
    { mesesDesde: 3, porcentaje: 5 },
    { mesesDesde: 6, porcentaje: 10 },
    { mesesDesde: 12, porcentaje: 15 },
  ],
  tipoDeCambio: { arsPorUsd: 1200 },
} as unknown as PreciosVigentesResponse;

describe('cotizar', () => {
  it('Consultorio, ambos servicios e IA por 12 meses: US$ 80 por mes y US$ 816 en total', () => {
    const c = cotizar(precios, 'crecimiento', 'ambos', 'integrada', 12);
    expect(c?.mensual).toBe(80);
    expect(c?.total).toBe(816);
    expect(c?.porcentajeDescuento).toBe(15);
  });

  it('con la key propia suma el adicional IA_PROPIA: US$ 50 + 5 por mes', () => {
    expect(cotizar(precios, 'crecimiento', 'kinesiologia', 'propia', 1)?.mensual).toBe(55);
  });

  it('con tipo de cambio 1200 el total son $ 979.200 y el mensual $ 96.000', () => {
    const c = cotizar(precios, 'crecimiento', 'ambos', 'integrada', 12);
    expect(c?.arsPorUsd).toBe(1200);
    expect(c?.totalArs).toBe(979200);
    expect(c?.mensualArs).toBe(96000);
  });

  it('sin tipo de cambio no hay montos en pesos pero sí en dólares', () => {
    const sinTc = { ...precios, tipoDeCambio: undefined };
    const c = cotizar(sinTc, 'base', 'actividades', 'no', 1);
    expect(c?.total).toBe(10);
    expect(c?.totalArs).toBeNull();
    expect(c?.mensualArs).toBeNull();
  });

  it('no aplica descuento por debajo del primer escalón', () => {
    expect(cotizar(precios, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(50);
  });

  it('sin precios no hay montos', () => {
    expect(cotizar(null, 'base', 'ambos', 'integrada', 3)).toBeNull();
    expect(cotizar({}, 'crecimiento', 'kinesiologia', 'no', 3)).toBeNull();
  });

  it('sin el precio de esa combinación no hay montos', () => {
    const sinAmbos = {
      ...precios,
      precios: precios.precios!.filter((p) => String(p.servicios) !== 'AMBOS'),
    };
    expect(cotizar(sinAmbos, 'crecimiento', 'ambos', 'no', 1)).toBeNull();
    expect(cotizar(sinAmbos, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(50);
  });

  it('sin precio de la IA no hay montos si se suma la IA', () => {
    const sinIa = {
      ...precios,
      precios: precios.precios!.filter((p) => String(p.concepto) !== 'ADICIONAL'),
    };
    expect(cotizar(sinIa, 'crecimiento', 'kinesiologia', 'integrada', 1)).toBeNull();
    expect(cotizar(sinIa, 'crecimiento', 'kinesiologia', 'propia', 1)).toBeNull();
    expect(cotizar(sinIa, 'crecimiento', 'kinesiologia', 'no', 1)?.total).toBe(50);
  });
});

describe('cotizar sin deriva de flotante', () => {
  const conTc = (arsPorUsd: number, escalones: unknown[], ...lista: unknown[]) =>
    ({
      precios: lista,
      escalones,
      tipoDeCambio: { arsPorUsd },
    }) as unknown as PreciosVigentesResponse;

  it('US$ 977,50 a 1024,09 son $ 1.001.047,98, igual que el backend', () => {
    const c = cotizar(conTc(1024.09, [], plan('RED', 'AMBOS', 977.5)), 'red', 'ambos', 'no', 1);
    expect(c?.total).toBe(977.5);
    expect(c?.totalArs).toBe(1001047.98);
  });

  it('US$ 15 por un mes con 12,9 % de descuento son US$ 13,07', () => {
    const c = cotizar(
      conTc(1200, [{ mesesDesde: 1, porcentaje: 12.9 }], plan('BASE', 'KINESIOLOGIA', 15)),
      'base',
      'kinesiologia',
      'no',
      1,
    );
    expect(c?.total).toBe(13.07);
  });
});

describe('matrizDePrecios', () => {
  it('ordena Actividades, Kinesiología y Ambos por plan y trae el adicional de la IA', () => {
    const m = matrizDePrecios(precios);
    expect(m?.filas.map((f) => f.montos)).toEqual([
      [10, 30, 60],
      [15, 50, 100],
      [20, 65, 120],
    ]);
    expect(m?.ia).toBe(15);
    expect(m?.iaPropia).toBe(5);
  });

  it('sin precios no hay matriz', () => {
    expect(matrizDePrecios(null)).toBeNull();
    expect(matrizDePrecios({})).toBeNull();
  });
});

describe('formatearDolares', () => {
  it('muestra US$ sin ceros de más', () => {
    expect(formatearDolares(30).replace(/\s/g, ' ')).toBe('US$ 30');
    expect(formatearDolares(12.5).replace(/\s/g, ' ')).toBe('US$ 12,50');
  });
});
