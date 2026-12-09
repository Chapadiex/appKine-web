import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import {
  FilaDeIa,
  atajoDeIa,
  contenidoDeIa,
  necesitaLecturaDeIa,
  porcentajeDeLaBarra,
} from './frases-de-ia';

const integrada: FilaDeIa = { ia: true };
const frases = (c: ReturnType<typeof contenidoDeIa>): string[] => c.frases.map((f) => f.texto);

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
  it('integrada funcionando: titular, porcentaje con "alcanza todo el mes" y modelo', () => {
    const c = contenidoDeIa(integrada, ficha());
    expect(c.titular).toBe('US$ 3,42 de US$ 10');
    expect(c.estado).toEqual({ texto: 'Funcionando', tono: 'activa' });
    expect(frases(c)).toEqual([
      '34 % del cupo de diciembre; al ritmo actual alcanza todo el mes.',
      'Usa Sonnet 5.5.',
    ]);
    expect(c.frases.some((f) => f.aviso)).toBe(false);
  });

  it('con fecha de agotamiento dice hasta cuándo alcanza', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, fechaEstimadaDeAgotamiento: '2026-12-20' } }),
    );
    expect(frases(c)[0]).toBe(
      '34 % del cupo de diciembre; al ritmo actual alcanza hasta el 20/12.',
    );
  });

  it('cerca del cupo: marca existente y frase con aviso', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({
        consumo: { ...base.consumo!, porcentajeDelCupo: 85, superoAviso: true },
      }),
    );
    expect(c.estado).toEqual({ texto: 'Cerca del cupo', tono: 'suspendida' });
    expect(c.frases[0]?.aviso).toBe(true);
    expect(c.frases[0]?.texto).toContain('85 %');
  });

  it('cupo agotado: titular, aviso y hasta cuándo se detiene', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, agotado: true, porcentajeDelCupo: 100 } }),
    );
    expect(c.titular).toBe('Cupo agotado');
    expect(c.estado).toEqual({ texto: 'Cupo agotado', tono: 'revocada' });
    expect(c.frases[0]).toEqual({
      texto: 'Usó todo el cupo de diciembre; la IA se detiene hasta enero.',
      aviso: true,
    });
  });

  it('falta la clave, por la ficha o por la fila', () => {
    const esperado = {
      estado: { texto: 'Falta la clave', tono: 'suspendida' },
      titular: 'Falta cargar la clave',
      frases: [{ texto: 'La IA de este centro no funciona todavía.', aviso: true }],
    };
    expect(contenidoDeIa(integrada, ficha({ estado: 'FALTA_CLAVE' as never }))).toEqual(esperado);
    expect(contenidoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual(esperado);
  });

  it('no funciona: marca, aviso y último error si viene', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        consumo: undefined,
        ultimoError: { detalle: 'La clave fue revocada.', ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.estado).toEqual({ texto: 'No funciona', tono: 'revocada' });
    expect(c.titular).toBe('No funciona');
    expect(c.frases[0]).toEqual({
      texto: 'La IA de este centro no está funcionando.',
      aviso: true,
    });
    expect(c.frases[1]?.aviso).toBe(true);
    expect(c.frases[1]?.texto).toMatch(/^Último error: La clave fue revocada \(.+\)\.$/);
  });

  it('no funciona sin error: una sola frase de aviso y sin undefined', () => {
    const c = contenidoDeIa(integrada, ficha({ estado: 'NO_FUNCIONA' as never }));
    expect(c.frases.filter((f) => f.aviso)).toHaveLength(1);
    expect(JSON.stringify(c)).not.toContain('undefined');
  });

  it('con su propia clave: sin barra ni consumo', () => {
    const c = contenidoDeIa({ ia: true, iaPropia: true }, null);
    expect(c).toEqual({
      titular: 'IA con su propia clave',
      frases: [{ texto: 'Por privacidad, AKINE no ve su consumo ni su configuración.' }],
    });
  });

  it('sin IA: por la fila o por la ficha', () => {
    expect(contenidoDeIa({ ia: false }, null).titular).toBe('No contrató IA');
    expect(contenidoDeIa(integrada, ficha({ nivelIa: 'NINGUNA' as never })).titular).toBe(
      'No contrató IA',
    );
  });

  it('sin consumo todavía: titular y última consulta si hay', () => {
    const sin = contenidoDeIa(integrada, ficha({ consumo: undefined }));
    expect(sin.titular).toBe('Sin consumo este mes');
    expect(frases(sin)).toEqual(['Usa Sonnet 5.5.']);
    const con = contenidoDeIa(
      integrada,
      ficha({ consumo: undefined, ultimaConsultaRespondida: '2026-11-30T12:00:00Z' }),
    );
    expect(frases(con)[0]).toMatch(/^Última consulta respondida el .+\.$/);
  });

  it('sin cupo: titular sin "de" y sin frase de porcentaje', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({
        consumo: { ...base.consumo!, cupoUsd: undefined, porcentajeDelCupo: undefined },
      }),
    );
    expect(c.titular).toBe('US$ 3,42 este mes');
    expect(frases(c)).toEqual(['Usa Sonnet 5.5.']);
  });

  it('modelo desconocido: muestra el id; sin modelo, no hay frase', () => {
    expect(frases(contenidoDeIa(integrada, ficha({ modelo: 'otro-modelo' })))).toContain(
      'Usa otro-modelo.',
    );
    expect(frases(contenidoDeIa(integrada, ficha({ modelo: undefined })))).toHaveLength(1);
  });
});

describe('atajoDeIa, necesitaLecturaDeIa y porcentajeDeLaBarra', () => {
  it('elige el atajo según el caso', () => {
    expect(atajoDeIa({ ia: false }, null)).toEqual({
      texto: 'Cambiar la contratación',
      seccion: 'suscripcion',
    });
    expect(atajoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual({
      texto: 'Cargar la clave',
      seccion: 'ia',
      destacado: true,
    });
    expect(atajoDeIa(integrada, ficha())).toEqual({
      texto: 'Abrir Inteligencia artificial',
      seccion: 'ia',
      destacado: true,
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
