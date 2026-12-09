import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import {
  FilaDeIa,
  atajoDeIa,
  contenidoDeIa,
  necesitaLecturaDeIa,
  porcentajeDeLaBarra,
} from './frases-de-ia';

const integrada: FilaDeIa = { ia: true };

function ficha(parcial: Partial<IaDePlataforma> = {}): IaDePlataforma {
  return {
    adminConfigurada: false,
    nivelIa: 'INTEGRADA' as IaDePlataforma['nivelIa'],
    estado: 'ACTIVA' as IaDePlataforma['estado'],
    modelo: 'claude-sonnet-5-5',
    consumo: {
      mes: '2026-12',
      consultas: 40,
      costoEstimadoUsd: 3.42,
      cupoUsd: 10,
      porcentajeDelCupo: 34,
    },
    ...parcial,
  };
}

describe('contenidoDeIa', () => {
  it('integrada funcionando: titular, datos y sin avisos', () => {
    const c = contenidoDeIa(integrada, ficha());
    expect(c).toEqual({
      titular: 'US$ 3,42 de 10',
      datos: ['34 %', 'Sonnet 5.5', 'alcanza el mes'],
      avisos: [],
    });
  });

  it('con fecha de agotamiento dice hasta cuándo alcanza', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, fechaEstimadaDeAgotamiento: '2026-12-20' } }),
    );
    expect(c.datos).toEqual(['34 %', 'Sonnet 5.5', 'alcanza hasta el 20/12']);
  });

  it('el cupo con centavos conserva el formato', () => {
    const base = ficha();
    const c = contenidoDeIa(integrada, ficha({ consumo: { ...base.consumo!, cupoUsd: 12.5 } }));
    expect(c.titular).toBe('US$ 3,42 de 12,50');
  });

  it('cerca del cupo: aviso', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, porcentajeDelCupo: 85, superoAviso: true } }),
    );
    expect(c.avisos).toEqual(['cerca del cupo']);
    expect(c.datos[0]).toBe('85 %');
  });

  it('cupo agotado: aviso con hasta cuándo se detiene', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, agotado: true, porcentajeDelCupo: 100 } }),
    );
    expect(c.titular).toBe('US$ 3,42 de 10');
    expect(c.avisos).toEqual(['cupo agotado hasta enero']);
  });

  it('falta la clave, por la ficha o por la fila', () => {
    const esperado = { titular: 'Falta la clave', datos: [], avisos: ['falta cargar la clave'] };
    expect(contenidoDeIa(integrada, ficha({ estado: 'FALTA_CLAVE' as never }))).toEqual(esperado);
    expect(contenidoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual(esperado);
  });

  it('no funciona: aviso y detalle del último error si viene', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        consumo: undefined,
        ultimoError: { detalle: 'La clave fue revocada.', ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.titular).toBe('No funciona');
    expect(c.datos).toEqual(['Sonnet 5.5']);
    expect(c.avisos).toEqual(['no funciona', 'La clave fue revocada']);
  });

  it('no funciona: recorta el detalle largo con "…"', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        ultimoError: { detalle: 'x'.repeat(80), ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.avisos[1]).toHaveLength(40);
    expect(c.avisos[1]?.endsWith('…')).toBe(true);
  });

  it('no funciona sin error: un solo aviso y sin undefined', () => {
    const c = contenidoDeIa(integrada, ficha({ estado: 'NO_FUNCIONA' as never }));
    expect(c.avisos).toEqual(['no funciona']);
    expect(JSON.stringify(c)).not.toContain('undefined');
  });

  it('con su propia clave: sin barra ni consumo', () => {
    expect(contenidoDeIa({ ia: true, iaPropia: true }, null)).toEqual({
      titular: 'IA con su propia clave',
      datos: ['AKINE no ve su consumo'],
      avisos: [],
    });
  });

  it('sin IA: por la fila o por la ficha, sin datos', () => {
    const esperado = { titular: 'No contrató IA', datos: [], avisos: [] };
    expect(contenidoDeIa({ ia: false }, null)).toEqual(esperado);
    expect(contenidoDeIa(integrada, ficha({ nivelIa: 'NINGUNA' as never }))).toEqual(esperado);
  });

  it('sin consumo todavía: titular y modelo', () => {
    expect(contenidoDeIa(integrada, ficha({ consumo: undefined }))).toEqual({
      titular: 'Sin consumo este mes',
      datos: ['Sonnet 5.5'],
      avisos: [],
    });
  });

  it('sin cupo: titular sin "de" y sin porcentaje ni alcance', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, cupoUsd: undefined, porcentajeDelCupo: undefined } }),
    );
    expect(c.titular).toBe('US$ 3,42 este mes');
    expect(c.datos).toEqual(['Sonnet 5.5']);
  });

  it('modelo desconocido: muestra el id; sin modelo, no hay dato', () => {
    expect(contenidoDeIa(integrada, ficha({ modelo: 'otro-modelo' })).datos).toContain(
      'otro-modelo',
    );
    expect(contenidoDeIa(integrada, ficha({ modelo: undefined })).datos).toEqual([
      '34 %',
      'alcanza el mes',
    ]);
  });
});

describe('atajoDeIa, necesitaLecturaDeIa y porcentajeDeLaBarra', () => {
  it('elige el atajo según el caso', () => {
    expect(atajoDeIa({ ia: false }, null)).toEqual({
      texto: 'Cambiar',
      seccion: 'suscripcion',
      etiqueta: 'Cambiar la contratación',
    });
    expect(atajoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual({
      texto: 'Cargar clave',
      seccion: 'ia',
      destacado: true,
      etiqueta: 'Cargar la clave de IA',
    });
    expect(atajoDeIa(integrada, ficha())).toEqual({
      texto: 'Abrir',
      seccion: 'ia',
      destacado: true,
      etiqueta: 'Abrir la inteligencia artificial del centro',
    });
  });

  it('solo pide al back con IA integrada', () => {
    expect(necesitaLecturaDeIa({ ia: true })).toBe(true);
    expect(necesitaLecturaDeIa({ ia: true, iaPropia: true })).toBe(false);
    expect(necesitaLecturaDeIa({ ia: false })).toBe(false);
  });

  it('la barra solo va con consumo y cupo de la IA integrada', () => {
    expect(porcentajeDeLaBarra(ficha())).toBe(34);
    expect(porcentajeDeLaBarra(null)).toBeNull();
    expect(porcentajeDeLaBarra(ficha({ consumo: undefined }))).toBeNull();
    expect(porcentajeDeLaBarra(ficha({ estado: 'FALTA_CLAVE' as never }))).toBeNull();
    expect(porcentajeDeLaBarra(ficha({ nivelIa: 'PROPIA' as never }))).toBeNull();
  });

  it('sin consumo en el mes no hay barra', () => {
    const base = ficha().consumo!;
    expect(
      porcentajeDeLaBarra(
        ficha({ consumo: { ...base, consultas: 0, costoEstimadoUsd: 0, porcentajeDelCupo: 0 } }),
      ),
    ).toBeNull();
  });
});
