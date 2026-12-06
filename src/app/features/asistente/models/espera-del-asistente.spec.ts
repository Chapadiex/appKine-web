import {
  FRASES_DE_COMPANIA,
  PASOS_VISIBLES,
  PRIMERA_FRASE,
  fraseDeCompania,
  nuevoIdDeConsulta,
  vistaDeLaEspera,
} from './espera-del-asistente';

describe('vistaDeLaEspera', () => {
  it('sin pasos devuelve la primera frase', () => {
    expect(vistaDeLaEspera([])).toEqual({ hechos: [], actual: PRIMERA_FRASE, ocultos: 0 });
  });

  it('con cinco pasos muestra los tres últimos hechos, oculta uno y deja el último como actual', () => {
    const vista = vistaDeLaEspera(['uno', 'dos', 'tres', 'cuatro', 'cinco']);

    expect(vista.hechos).toEqual(['dos', 'tres', 'cuatro']);
    expect(vista.hechos).toHaveLength(PASOS_VISIBLES);
    expect(vista.ocultos).toBe(1);
    expect(vista.actual).toBe('cinco');
  });
});

describe('fraseDeCompania', () => {
  it('recorre las quince frases sin repetir antes de volver a la primera', () => {
    const vistas = Array.from({ length: FRASES_DE_COMPANIA.length }, (_, n) => fraseDeCompania(n));

    expect(new Set(vistas).size).toBe(FRASES_DE_COMPANIA.length);
    expect(fraseDeCompania(FRASES_DE_COMPANIA.length)).toBe(fraseDeCompania(0));
  });
});

describe('nuevoIdDeConsulta', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('devuelve un id seguro para la URL', () => {
    expect(nuevoIdDeConsulta()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });

  it('cae a getRandomValues cuando crypto.randomUUID no existe', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (bytes: Uint8Array): Uint8Array => bytes.fill(0xab),
    });

    const id = nuevoIdDeConsulta();

    expect(id).toHaveLength(32);
    expect(id).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });
});
