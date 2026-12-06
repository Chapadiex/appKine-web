import {
  SELECCION_POR_DEFECTO,
  adicionalesDeLaIa,
  almacenDeLaCompra,
  leerSeleccion,
  olvidarSeleccion,
  recordarSeleccion,
  seleccionRecordada,
} from './compra-directa';

const CLAVE = 'akine.compra.seleccion';

function almacenFalso(inicial: Record<string, string> = {}): Storage {
  const datos = new Map(Object.entries(inicial));
  return {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => {
      datos.set(k, v);
    },
    removeItem: (k: string) => {
      datos.delete(k);
    },
    clear: () => datos.clear(),
    key: () => null,
    get length() {
      return datos.size;
    },
  };
}

const roto = {
  getItem: () => {
    throw new Error('bloqueado');
  },
  setItem: () => {
    throw new Error('lleno');
  },
  removeItem: () => {
    throw new Error('bloqueado');
  },
} as unknown as Storage;

describe('leerSeleccion', () => {
  it('lo que falta o no es válido toma el valor por defecto', () => {
    expect(leerSeleccion(() => null)).toEqual(SELECCION_POR_DEFECTO);
    const invalida = { plan: 'otro', servicios: 'nada', ia: 'quizas', meses: '5' };
    expect(leerSeleccion((k) => invalida[k as keyof typeof invalida])).toEqual(
      SELECCION_POR_DEFECTO,
    );
  });

  it('respeta una selección válida', () => {
    const valida = { plan: 'red', servicios: 'ambos', ia: 'propia', meses: '12' };
    expect(leerSeleccion((k) => valida[k as keyof typeof valida])).toEqual({
      plan: 'red',
      servicios: 'ambos',
      ia: 'propia',
      meses: 12,
    });
  });

  it('el ia=si de los enlaces viejos es la IA integrada', () => {
    expect(leerSeleccion((k) => (k === 'ia' ? 'si' : null)).ia).toBe('integrada');
  });
});

describe('adicionalesDeLaIa', () => {
  it('cada nivel pide su adicional', () => {
    expect(adicionalesDeLaIa('no')).toEqual([]);
    expect(adicionalesDeLaIa('propia')).toEqual(['IA_PROPIA']);
    expect(adicionalesDeLaIa('integrada')).toEqual(['IA']);
  });
});

describe('selección recordada', () => {
  it('guarda, lee y olvida', () => {
    const almacen = almacenFalso();
    recordarSeleccion(almacen, {
      plan: 'crecimiento',
      servicios: 'ambos',
      ia: 'integrada',
      meses: 3,
    });
    expect(seleccionRecordada(almacen)).toEqual({
      plan: 'crecimiento',
      servicios: 'ambos',
      ia: 'integrada',
      meses: '3',
    });
    olvidarSeleccion(almacen);
    expect(seleccionRecordada(almacen)).toEqual({});
  });

  it('sin almacén, vacío o corrupto devuelve nada', () => {
    expect(seleccionRecordada(null)).toEqual({});
    expect(seleccionRecordada(almacenFalso())).toEqual({});
    expect(seleccionRecordada(almacenFalso({ [CLAVE]: '{no es json' }))).toEqual({});
  });

  it('campos que no son texto toman el valor por defecto', () => {
    const almacen = almacenFalso({ [CLAVE]: JSON.stringify({ plan: 3, meses: 6 }) });
    expect(seleccionRecordada(almacen)).toEqual({
      plan: 'base',
      servicios: 'kinesiologia',
      ia: 'no',
      meses: '1',
    });
  });

  it('un almacén que lanza no rompe nada', () => {
    expect(() => recordarSeleccion(roto, SELECCION_POR_DEFECTO)).not.toThrow();
    expect(seleccionRecordada(roto)).toEqual({});
    expect(() => olvidarSeleccion(roto)).not.toThrow();
  });

  it('almacenDeLaCompra: sin ventana o con el storage bloqueado es null', () => {
    expect(almacenDeLaCompra(null)).toBeNull();
    const bloqueada = {} as Window;
    Object.defineProperty(bloqueada, 'sessionStorage', {
      get: () => {
        throw new Error('SecurityError');
      },
    });
    expect(almacenDeLaCompra(bloqueada)).toBeNull();
    expect(almacenDeLaCompra(window)).toBe(window.sessionStorage);
  });
});
