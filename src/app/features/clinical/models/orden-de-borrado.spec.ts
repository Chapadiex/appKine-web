import {
  CampoBorrable,
  DatoBorrable,
  FilaDeBorrado,
  esOrdenDeBorrado,
  interpretarOrdenDeBorrado,
} from './orden-de-borrado';

const DIABETES: DatoBorrable = {
  id: 1,
  tipo: 'MEDICO',
  descripcion: 'Diabetes',
  codigo: 'DIABETES',
  revisado: false,
};
const ARTROSIS: DatoBorrable = { id: 2, tipo: 'MEDICO', descripcion: 'Artrosis', revisado: false };
const PENICILINA: DatoBorrable = {
  id: 3,
  tipo: 'ALERGIA',
  descripcion: 'Alérgico a la penicilina',
  revisado: false,
};
const POLEN: DatoBorrable = { id: 4, tipo: 'ALERGIA', descripcion: 'Polen', revisado: false };
const RODILLA: DatoBorrable = {
  id: 5,
  tipo: 'QUIRURGICO',
  descripcion: 'Artroscopía de rodilla',
  revisado: true,
};
const DATOS = [DIABETES, ARTROSIS, PENICILINA, POLEN, RODILLA];
const CON_VALOR = new Set<CampoBorrable>(['pesoKg', 'ocupacion', 'observaciones']);

function interpretar(texto: string) {
  return interpretarOrdenDeBorrado(texto, DATOS, CON_VALOR);
}

function resumen(filas: readonly FilaDeBorrado[]): string[] {
  return filas.map((f) =>
    f.tipo === 'dato'
      ? `${f.dato.descripcion}${f.marcado ? ' ✓' : ''}`
      : `${f.campo}${f.marcado ? ' ✓' : ''}`,
  );
}

describe('esOrdenDeBorrado', () => {
  it.each([
    'Borrá la diabetes',
    'sacá el peso',
    'Quitale la alergia',
    'Eliminar artrosis',
    'Bueno, borrá lo último',
    'deshacé',
    '¿Sacá la diabetes?',
  ])('«%s» es una orden', (texto) => {
    expect(esOrdenDeBorrado(texto)).toBe(true);
  });

  it.each([
    'Ocupación docente, peso 70',
    'Tiene diabetes, no tiene hipertensión',
    'No tiene alergias',
    'Antecedentes: le sacaron el apéndice',
  ])('«%s» es un dictado para cargar', (texto) => {
    expect(esOrdenDeBorrado(texto)).toBe(false);
  });
});

describe('interpretarOrdenDeBorrado', () => {
  it('"borrá lo último" o "deshacé" es deshacer', () => {
    expect(interpretar('Borrá lo último').deshacer).toBe(true);
    expect(interpretar('Deshacé').deshacer).toBe(true);
    expect(interpretar('Sacá el último dictado').deshacer).toBe(true);
  });

  it('encuentra una condición por cualquiera de sus nombres', () => {
    expect(resumen(interpretar('Sacá la diabetes').filas)).toEqual(['Diabetes ✓']);
    expect(resumen(interpretar('Borrá diabético').filas)).toEqual(['Diabetes ✓']);
    expect(resumen(interpretar('Quitá la artrosis').filas)).toEqual(['Artrosis ✓']);
  });

  it('varias cosas en una orden, separadas por coma o "y"', () => {
    const orden = interpretar('Borrá la diabetes, la artrosis y el peso');
    expect(resumen(orden.filas)).toEqual(['Diabetes ✓', 'Artrosis ✓', 'pesoKg ✓']);
    expect(orden.deshacer).toBe(false);
  });

  it('por tipo y palabra: la alergia a la penicilina', () => {
    expect(resumen(interpretar('Sacá la alergia a la penicilina').filas)).toEqual([
      'Alérgico a la penicilina ✓',
    ]);
  });

  it('si hay más de uno parecido, los muestra sin marcar', () => {
    expect(resumen(interpretar('Sacá la alergia').filas)).toEqual([
      'Alérgico a la penicilina',
      'Polen',
    ]);
  });

  it('si entre los parecidos uno solo se puede quitar, lo marca', () => {
    const orden = interpretarOrdenDeBorrado(
      'Sacá la alergia',
      [{ ...POLEN, revisado: true }, PENICILINA],
      CON_VALOR,
    );
    expect(resumen(orden.filas)).toEqual(['Polen', 'Alérgico a la penicilina ✓']);
  });

  it('"todas" las marca a todas', () => {
    expect(resumen(interpretar('Borrá todas las alergias').filas)).toEqual([
      'Alérgico a la penicilina ✓',
      'Polen ✓',
    ]);
  });

  it('por palabras de la descripción, sin nombrar el tipo', () => {
    expect(resumen(interpretar('Borrá lo del polen').filas)).toEqual(['Polen ✓']);
  });

  it('lo revisado aparece pero nunca marcado', () => {
    expect(resumen(interpretar('Sacá la cirugía de rodilla').filas)).toEqual([
      'Artroscopía de rodilla',
    ]);
  });

  it('campos: los que tienen valor se marcan; los vacíos se avisan', () => {
    const orden = interpretar('Borrá la ocupación, la altura y las observaciones');
    expect(resumen(orden.filas)).toEqual(['ocupacion ✓', 'observaciones ✓']);
    expect(orden.sinUbicar).toEqual(['la altura (ya está vacía)']);
  });

  it('lo que no está en pantalla queda sin ubicar, sin inventar', () => {
    const orden = interpretar('Sacá la hipertensión y lo del marcapasos');
    expect(orden.filas).toEqual([]);
    expect(orden.sinUbicar).toEqual(['hipertension', 'marcapasos']);
  });

  it('no repite un dato nombrado dos veces', () => {
    expect(resumen(interpretar('Borrá la diabetes y diabetes').filas)).toEqual(['Diabetes ✓']);
  });
});
