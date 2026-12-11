import { SerieDeReporte } from '../../../api/generated/model/serie-de-reporte';
import { MAXIMO_GRUPOS, combinarSeries } from './evolucion';

function dias(desde: string, cantidad: number): string[] {
  const fecha = new Date(`${desde}T00:00:00Z`);
  return Array.from({ length: cantidad }, () => {
    const dia = fecha.toISOString().slice(0, 10);
    fecha.setUTCDate(fecha.getUTCDate() + 1);
    return dia;
  });
}

function serie(fechas: readonly string[], agrupacion: 'DIA' | 'SEMANA' = 'DIA'): SerieDeReporte {
  const puntos = (valor: number) => fechas.map((d) => ({ desde: d, hasta: d, valor }));
  // Los enums del cliente generado son cadenas: la respuesta llega asi del servidor.
  const respuesta = {
    reporte: 'TURNOS',
    desde: fechas[0],
    hasta: fechas.at(-1),
    agrupacion,
    series: [
      {
        clave: 'turnos-ausentes',
        etiqueta: 'Ausentes',
        tipo: 'CONTEO',
        total: fechas.length,
        puntos: puntos(1),
      },
      {
        clave: 'turnos-totales',
        etiqueta: 'Turnos',
        tipo: 'CONTEO',
        total: fechas.length * 3,
        puntos: puntos(3),
      },
    ],
  };
  return respuesta as unknown as SerieDeReporte;
}

describe('combinarSeries', () => {
  it('junta las dos series por día, en el orden pedido y con un valor de cada una', () => {
    const combinada = combinarSeries(serie(dias('2026-12-01', 3)), [
      'turnos-totales',
      'turnos-ausentes',
    ])!;
    expect(combinada.unidad).toBe('día');
    expect(combinada.series.map((s) => [s.etiqueta, s.total])).toEqual([
      ['Turnos', '9'],
      ['Ausentes', '3'],
    ]);
    expect(combinada.grupos[0]).toEqual({
      etiqueta: '01/12',
      detalle: '01/12/2026',
      valores: [3, 1],
      textos: ['3', '1'],
    });
    expect(combinada.descripcion).toBe(
      'Barras agrupadas por día, del 01/12/2026 al 03/12/2026: Turnos, total 9; Ausentes, total 3.',
    );
  });

  it(`con más de ${MAXIMO_GRUPOS} días junta por semana (lunes a domingo), sin perder nada`, () => {
    const combinada = combinarSeries(serie(dias('2026-11-01', 45)), [
      'turnos-totales',
      'turnos-ausentes',
    ])!;
    expect(combinada.unidad).toBe('semana');
    expect(combinada.grupos.length).toBeLessThanOrEqual(MAXIMO_GRUPOS);
    // 01/11/2026 es domingo: la primera semana tiene un solo día.
    expect(combinada.grupos[0]).toMatchObject({ detalle: '01/11/2026', valores: [3, 1] });
    expect(combinada.grupos[1]).toMatchObject({
      detalle: 'Semana del 02/11/2026 al 08/11/2026',
      valores: [21, 7],
    });
    const suma = combinada.grupos.reduce((t, g) => t + g.valores[0], 0);
    expect(suma).toBe(45 * 3);
  });

  it('un año por semana pasa a meses', () => {
    const semanas = dias('2026-01-05', 52 * 7).filter((_, i) => i % 7 === 0);
    const combinada = combinarSeries(serie(semanas, 'SEMANA'), [
      'turnos-totales',
      'turnos-ausentes',
    ])!;
    expect(combinada.unidad).toBe('mes');
    expect(combinada.grupos.length).toBe(12);
    expect(combinada.grupos[0]).toMatchObject({
      etiqueta: 'ene',
      detalle: 'Enero de 2026, del 05/01/2026 al 26/01/2026',
    });
  });

  it('con una sola serie con puntos no combina nada', () => {
    const una = serie(dias('2026-12-01', 3));
    expect(combinarSeries(una, ['turnos-totales', 'otra'])).toBeNull();
  });
});
