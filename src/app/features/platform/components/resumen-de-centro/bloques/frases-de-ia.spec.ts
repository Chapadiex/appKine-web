import { IaDePlataforma } from '../../../../../api/generated/model/ia-de-plataforma';
import { FilaDeIa, atajoDeIa, contenidoDeIa, necesitaLecturaDeIa } from './frases-de-ia';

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

const AHORA = new Date('2026-12-09T15:00:00Z');

const textos = (c: { renglones: readonly { texto: string }[] }): string[] =>
  c.renglones.map((r) => r.texto);

describe('contenidoDeIa', () => {
  it('con consumo: titular con el cupo, detalle, barra y consultas con la última de hoy', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({ ultimaConsultaRespondida: '2026-12-09T13:42:00Z' }),
      AHORA,
    );
    expect(c.titular).toBe('US$ 3,42 de 10');
    expect(c.detalle).toBe('34 %');
    expect(c.atencion).toBeUndefined();
    expect(c.barra).toEqual({ porcentaje: 34 });
    expect(c.renglones).toHaveLength(1);
    expect(c.renglones[0]?.texto).toMatch(/^40 consultas · última hoy \d{2}:\d{2}$/);
    expect(c.renglones[0]?.aviso).toBeUndefined();
  });

  it('la última consulta de otro día dice la fecha; sin ella, solo las consultas', () => {
    const otro = contenidoDeIa(
      integrada,
      ficha({ ultimaConsultaRespondida: '2026-12-05T15:00:00Z' }),
      AHORA,
    );
    expect(textos(otro)).toEqual(['40 consultas · última el 05/12']);
    expect(textos(contenidoDeIa(integrada, ficha(), AHORA))).toEqual(['40 consultas']);
    expect(
      textos(contenidoDeIa(integrada, ficha({ ultimaConsultaRespondida: 'basura' }), AHORA)),
    ).toEqual(['40 consultas']);
  });

  it('una sola consulta va en singular', () => {
    const base = ficha().consumo!;
    const c = contenidoDeIa(integrada, ficha({ consumo: { ...base, consultas: 1 } }), AHORA);
    expect(textos(c)).toEqual(['1 consulta']);
  });

  it('el cupo con centavos conserva el formato', () => {
    const base = ficha();
    const c = contenidoDeIa(integrada, ficha({ consumo: { ...base.consumo!, cupoUsd: 12.5 } }));
    expect(c.titular).toBe('US$ 3,42 de 12,50');
  });

  it('sin cupo: solo el gasto, sin barra ni detalle', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...base.consumo!, cupoUsd: undefined, porcentajeDelCupo: undefined } }),
    );
    expect(c.titular).toBe('US$ 3,42');
    expect(c.barra).toBeNull();
    expect(c.detalle).toBeNull();
    expect(c.atencion).toBeUndefined();
  });

  it('cerca del cupo: atención, barra en alerta y aviso con la fecha estimada si hay', () => {
    const base = ficha();
    const consumo = { ...base.consumo!, porcentajeDelCupo: 85, superoAviso: true };
    const sin = contenidoDeIa(integrada, ficha({ consumo }), AHORA);
    expect(sin).toMatchObject({
      titular: 'US$ 3,42 de 10',
      detalle: '85 %',
      atencion: true,
      barra: { porcentaje: 85, alerta: true },
    });
    expect(textos(sin)).toEqual(['40 consultas']);
    const con = contenidoDeIa(
      integrada,
      ficha({ consumo: { ...consumo, fechaEstimadaDeAgotamiento: '2026-12-20' } }),
      AHORA,
    );
    expect(con.renglones[0]).toEqual({ texto: 'Al ritmo actual llega al 20/12', aviso: true });
    expect(con.renglones[1]).toEqual({ texto: '40 consultas' });
  });

  it('cupo agotado: atención, barra al tope y el monto en el renglón', () => {
    const base = ficha();
    const c = contenidoDeIa(
      integrada,
      ficha({
        consumo: { ...base.consumo!, costoEstimadoUsd: 10, agotado: true, porcentajeDelCupo: 100 },
      }),
      AHORA,
    );
    expect(c).toMatchObject({
      titular: 'Cupo agotado',
      detalle: '100 %',
      atencion: true,
      barra: { porcentaje: 100, alerta: true },
    });
    expect(textos(c)).toEqual(['US$ 10 de 10']);
  });

  it('falta la clave, por la ficha o por la fila', () => {
    const esperado = { titular: 'Falta la clave', atencion: true, renglones: [] };
    expect(contenidoDeIa(integrada, ficha({ estado: 'FALTA_CLAVE' as never }))).toEqual(esperado);
    expect(contenidoDeIa({ ia: true, iaFaltaClave: true }, null)).toEqual(esperado);
  });

  it('no funciona: atención y detalle corto del último error en aviso, con mayúscula', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        consumo: undefined,
        ultimoError: { detalle: 'la clave fue revocada.', ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.titular).toBe('No funciona');
    expect(c.atencion).toBe(true);
    expect(c.renglones).toEqual([{ texto: 'La clave fue revocada', aviso: true }]);
  });

  it('no funciona: recorta el detalle largo a 30 con "…"', () => {
    const c = contenidoDeIa(
      integrada,
      ficha({
        estado: 'NO_FUNCIONA' as never,
        ultimoError: { detalle: 'x'.repeat(80), ocurridoEn: '2026-12-08T15:00:00Z' },
      }),
    );
    expect(c.renglones[0]?.texto).toHaveLength(30);
    expect(c.renglones[0]?.texto.endsWith('…')).toBe(true);
  });

  it('no funciona sin error: sin renglones y sin undefined', () => {
    const c = contenidoDeIa(integrada, ficha({ estado: 'NO_FUNCIONA' as never }));
    expect(c.renglones).toEqual([]);
    expect(JSON.stringify(c)).not.toContain('undefined');
  });

  it('con su propia clave: sin barra ni consumo', () => {
    expect(contenidoDeIa({ ia: true, iaPropia: true }, null)).toEqual({
      titular: 'Clave propia',
      renglones: [{ texto: 'AKINE no ve su consumo' }],
    });
  });

  it('sin IA: por la fila o por la ficha', () => {
    const esperado = { titular: 'Sin IA', renglones: [] };
    expect(contenidoDeIa({ ia: false }, null)).toEqual(esperado);
    expect(contenidoDeIa(integrada, ficha({ nivelIa: 'NINGUNA' as never }))).toEqual(esperado);
  });

  it('sin consumo: "Nunca consultó" o "Sin consumo este mes" según la última consulta', () => {
    const nunca = contenidoDeIa(integrada, ficha({ consumo: undefined }));
    expect(nunca.titular).toBe('Sin uso');
    expect(textos(nunca)).toEqual(['Nunca consultó']);
    expect(nunca.barra).toBeUndefined();
    const base = ficha().consumo!;
    const hubo = contenidoDeIa(
      integrada,
      ficha({
        consumo: { ...base, consultas: 0, costoEstimadoUsd: 0 },
        ultimaConsultaRespondida: '2026-11-20T15:00:00Z',
      }),
    );
    expect(textos(hubo)).toEqual(['Sin consumo este mes']);
  });

  it('IA integrada sin lectura todavía: sin renglones', () => {
    expect(contenidoDeIa(integrada, null)).toEqual({ titular: 'IA integrada', renglones: [] });
  });
});

describe('atajoDeIa y necesitaLecturaDeIa', () => {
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
});
