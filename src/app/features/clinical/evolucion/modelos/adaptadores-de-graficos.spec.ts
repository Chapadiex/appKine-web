import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../pruebas/datos-de-prueba';
import {
  GRUPO_FUNCION,
  filaDeMedida,
  medidasDeLaTabla,
  sesionesDelGrafico,
  tratamientosDelGrafico,
} from './adaptadores-de-graficos';

describe('adaptadores-de-graficos', () => {
  it('pasa las sesiones y los tratamientos del contrato a la forma de los gráficos', () => {
    const sesiones = sesionesDelGrafico(EVOLUCION_MARTA);
    expect(sesiones).toHaveLength(13);
    expect(sesiones[0]).toEqual({
      sesionId: '1001',
      fecha: '2026-10-05',
      numero: 1,
      dolor: 7,
      refiere: null,
      practicas: ['1', '2', '3'],
      presente: true,
    });
    expect(tratamientosDelGrafico(EVOLUCION_MARTA).map((t) => `${t.nombre} · ${t.total}`)).toEqual([
      'Ejercicios terapéuticos · 13',
      'Crioterapia · 4',
      'TENS · 6',
      'Magnetoterapia · 9',
    ]);
  });

  it('arma la tabla con el dolor primero y la lectura que manda el servidor', () => {
    const filas = medidasDeLaTabla(EVOLUCION_MARTA);
    expect(filas.map((f) => f.nombre)).toEqual([
      'Dolor',
      'Flexión de rodilla',
      'Perímetro de rodilla',
    ]);
    const [dolor, flexion, perimetro] = filas;
    expect(dolor.esDolor).toBe(true);
    expect(dolor.lectura).toEqual({ estado: 'MEJORA_IMPORTANTE', texto: 'Mejora importante' });
    expect(dolor.cambio).toBe(-4);
    expect(flexion.detalle).toBe('° · lado derecho · mejora cuando sube');
    expect(flexion.referencia).toBeNull();
    expect(perimetro.sesionesDesdeUltima).toBe(3);
  });

  it('con grupo y meta (PR2) va a Función y calcula cuánto falta', () => {
    const [medida] = EVOLUCION_LUCAS.indicadores!.mediciones!;
    const fila = filaDeMedida({
      ...medida,
      grupo: 'FUNCION',
      cambioImportante: 9,
      meta: { valor: 20, fechaObjetivo: '2026-12-29' },
    })!;
    expect(fila.grupo).toBe(GRUPO_FUNCION);
    expect(fila.referencia).toBe('Referencia: 9°');
    expect(fila.meta).toEqual({ valor: 20, fecha: '2026-12-29', faltan: 6 });
  });

  it('una medida sin tomas no entra en la tabla', () => {
    const [medida] = EVOLUCION_LUCAS.indicadores!.mediciones!;
    expect(filaDeMedida({ ...medida, serie: { puntos: [] } })).toBeNull();
  });
});
