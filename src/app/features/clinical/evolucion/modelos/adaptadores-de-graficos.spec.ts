import { EvolucionDelCasoMedicionResponseGrupoEnum } from '../../../../api/generated/model/evolucion-del-caso-medicion-response';
import { EVOLUCION_LUCAS, EVOLUCION_MARTA } from '../pruebas/datos-de-prueba';
import {
  GRUPO_FUNCION,
  filaDeMedida,
  grupoDeMedida,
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

  it('arma la tabla agrupada en el orden de la maqueta, con la lectura que manda el servidor', () => {
    const filas = medidasDeLaTabla(EVOLUCION_MARTA);
    expect(filas.map((f) => `${f.grupo}: ${f.nombre}`)).toEqual([
      'Función: LEFS (cuestionario de miembro inferior)',
      'Función: Subir escaleras',
      'Función: Caminar 30 minutos',
      'Dolor: Dolor',
      'Movilidad: Flexión de rodilla',
      'Fuerza: Fuerza de cuádriceps',
      'Edema: Perímetro de rodilla',
    ]);
    const [lefs, escaleras, , dolor, flexion, , perimetro] = filas;
    expect(dolor.esDolor).toBe(true);
    expect(dolor.lectura).toEqual({ estado: 'MEJORA_IMPORTANTE', texto: 'Mejora importante' });
    expect(dolor.cambio).toBe(-4);
    expect(lefs.codigo).toBe('LEFS');
    expect(lefs.referencia).toBe('Referencia: 9 puntos');
    expect(lefs.cambioImportante).toBe(9);
    expect(lefs.esActividad).toBe(false);
    expect(escaleras.esActividad).toBe(true);
    expect(escaleras.detalle).toBe('0 a 10 · mejora cuando sube');
    expect(flexion.detalle).toBe('° · lado derecho · mejora cuando sube');
    expect(flexion.referencia).toBe('Referencia: 10°');
    expect(flexion.meta).toEqual({ valor: 125, fecha: '2026-12-30', faltan: 7 });
    expect(perimetro.sesionesDesdeUltima).toBe(3);
    expect(perimetro.meta).toBeNull();
  });

  it('las actividades se distinguen por código aunque su id coincida con una definición', () => {
    const claves = medidasDeLaTabla(EVOLUCION_MARTA).map((f) => f.clave);
    expect(new Set(claves).size).toBe(claves.length);
    expect(claves).toContain('ACTIVIDAD_11-NO_APLICA');
    expect(claves).toContain('GONIO_RODILLA_FLEXION-DERECHA');
  });

  it('nombra cada grupo de la API y, sin grupo conocido, lo deja en «Otro»', () => {
    expect(
      ['FUNCION', 'MOVILIDAD', 'FUERZA', 'EDEMA', 'EQUILIBRIO', 'OTRO', undefined, 'RARO'].map(
        grupoDeMedida,
      ),
    ).toEqual(['Función', 'Movilidad', 'Fuerza', 'Edema', 'Equilibrio', 'Otro', 'Otro', 'Otro']);
  });

  it('con grupo y meta (PR2) va a Función y calcula cuánto falta', () => {
    const [medida] = EVOLUCION_LUCAS.indicadores!.mediciones!;
    const fila = filaDeMedida({
      ...medida,
      grupo: EvolucionDelCasoMedicionResponseGrupoEnum.FUNCION,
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

  it('la fila de una medida lleva el mínimo y el máximo; una actividad, 0 a 10 aunque falten (P4)', () => {
    const subir = EVOLUCION_MARTA.indicadores!.mediciones!.find(
      (m) => m.codigo === 'ACTIVIDAD_11',
    )!;
    const conRango = filaDeMedida(subir)!;
    expect([conRango.minimo, conRango.maximo]).toEqual([0, 10]);
    const sinRango = filaDeMedida({ ...subir, minimo: undefined, maximo: undefined })!;
    expect([sinRango.minimo, sinRango.maximo]).toEqual([0, 10]);
    const medida = filaDeMedida({
      ...subir,
      actividad: false,
      codigo: 'OTRA',
      minimo: undefined,
      maximo: undefined,
    })!;
    expect([medida.minimo, medida.maximo]).toEqual([null, null]);
  });
});
