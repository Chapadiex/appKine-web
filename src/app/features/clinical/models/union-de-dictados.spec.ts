import { AntecedenteResponseTipoEnum as Tipo } from '../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum as Actividad } from '../../../api/generated/model/ficha-de-ingreso-request';
import { FichaDictada, interpretarDictadoDeFicha } from './dictado-de-ficha';
import {
  ItemDeFichaIa,
  fichaDesdeIa,
  mismoAntecedente,
  mismoDato,
  unirDictados,
} from './union-de-dictados';

const VACIA: FichaDictada = { condiciones: [], antecedentes: [] };

function item(
  campo: ItemDeFichaIa['campo'],
  valor: string,
  resto: Partial<ItemDeFichaIa> = {},
): ItemDeFichaIa {
  return { campo, valor, origen: 'MODELO', ...resto };
}

function ia(...items: ItemDeFichaIa[]) {
  return fichaDesdeIa(items);
}

describe('fichaDesdeIa', () => {
  it('mapea cada campo', () => {
    const { ficha, observaciones } = ia(
      item('OCUPACION', 'Programador'),
      item('PESO', '82'),
      item('ALTURA', '184'),
      item('ACTIVIDAD', 'SEDENTARIO'),
      item('DETALLE_ACTIVIDAD', 'Camina dos veces por semana'),
      item('CONDICION', 'DIABETES'),
      item('ANTECEDENTE', 'Alérgico a la penicilina', { tipo: Tipo.ALERGIA }),
      item('ANTECEDENTE', 'Se operó la rodilla', {
        tipo: Tipo.QUIRURGICO,
        anio: 2020,
        zona: 'Rodilla',
      }),
      item('OBSERVACION', 'Trajo estudios', { origen: 'SIN_UBICAR' }),
    );

    expect(ficha).toEqual({
      ocupacion: 'Programador',
      pesoKg: 82,
      alturaCm: 184,
      actividad: Actividad.SEDENTARIO,
      detalle: 'Camina dos veces por semana',
      condiciones: ['DIABETES'],
      antecedentes: [
        { tipo: Tipo.ALERGIA, descripcion: 'Alérgico a la penicilina' },
        { tipo: Tipo.QUIRURGICO, descripcion: 'Se operó la rodilla', anio: 2020, zona: 'Rodilla' },
      ],
    });
    expect(observaciones).toEqual(['Trajo estudios']);
  });

  it('lee números con coma y altura en metros, y descarta lo fuera de rango o ilegible', () => {
    expect(ia(item('PESO', '82,5')).ficha.pesoKg).toBe(82.5);
    expect(ia(item('ALTURA', '1,84')).ficha.alturaCm).toBe(184);
    expect(ia(item('PESO', '900')).ficha.pesoKg).toBeUndefined();
    expect(ia(item('ALTURA', 'alto')).ficha.alturaCm).toBeUndefined();
    expect(ia(item('ACTIVIDAD', 'MUCHA')).ficha.actividad).toBeUndefined();
  });

  it('una típica por nombre y otra condición van como antecedente médico sin código', () => {
    const { ficha } = ia(
      item('CONDICION', 'Hernia de disco'),
      item('OTRA_CONDICION', 'TDAH'),
      item('CONDICION', 'RESPIRATORIA'),
    );

    expect(ficha.condiciones).toEqual(['RESPIRATORIA']);
    expect(ficha.antecedentes).toEqual([
      { tipo: Tipo.MEDICO, descripcion: 'Hernia de disco' },
      { tipo: Tipo.MEDICO, descripcion: 'TDAH' },
    ]);
  });

  it('las observaciones de cualquier origen quedan tal cual, aparte de los antecedentes', () => {
    const r = ia(
      item('OBSERVACION', 'Sin alergias conocidas', { origen: 'NEGADO' }),
      item('OBSERVACION', 'Trajo estudios', { origen: 'SIN_UBICAR' }),
      item('OBSERVACION', 'Dato del modelo'),
      item('ANTECEDENTE', 'Algo más', { tipo: Tipo.OTRO }),
    );

    expect(r.observaciones).toEqual([
      'Sin alergias conocidas',
      'Trajo estudios',
      'Dato del modelo',
      'Algo más',
    ]);
    expect(r.ficha.antecedentes).toEqual([]);
  });

  it('sin ítems no hay nada', () => {
    expect(ia()).toEqual({ ficha: VACIA, observaciones: [], citas: [], menciones: [] });
  });
});

describe('fichaDesdeIa: veces por semana', () => {
  it('toma las veces del ítem DETALLE_ACTIVIDAD y deja el valor como qué hace', () => {
    const { ficha } = ia(item('DETALLE_ACTIVIDAD', 'sale a caminar', { vecesPorSemana: 3 }));

    expect(ficha.detalle).toBe('sale a caminar');
    expect(ficha.vecesPorSemana).toBe(3);
  });

  it('sin vecesPorSemana (o fuera de 1 a 7) no hay veces y el detalle queda tal cual', () => {
    expect(ia(item('DETALLE_ACTIVIDAD', 'camina dos veces por semana')).ficha).not.toHaveProperty(
      'vecesPorSemana',
    );
    expect(
      ia(item('DETALLE_ACTIVIDAD', 'camina', { vecesPorSemana: 9 })).ficha.vecesPorSemana,
    ).toBeUndefined();
    expect(
      ia(item('DETALLE_ACTIVIDAD', 'camina', { vecesPorSemana: 2.5 })).ficha.vecesPorSemana,
    ).toBeUndefined();
  });

  it('las veces van con el primer detalle, no con uno posterior', () => {
    const { ficha } = ia(
      item('DETALLE_ACTIVIDAD', 'natación'),
      item('DETALLE_ACTIVIDAD', 'camina', { vecesPorSemana: 5 }),
    );

    expect(ficha.detalle).toBe('natación');
    expect(ficha.vecesPorSemana).toBeUndefined();
  });
});

describe('unirDictados: campos únicos', () => {
  it('iguales: se carga directo, sin dudas', () => {
    const r = unirDictados(
      {
        ...VACIA,
        ocupacion: 'Programador',
        pesoKg: 82,
        alturaCm: 184,
        actividad: Actividad.REGULAR,
        detalle: 'Corre',
      },
      ia(
        item('OCUPACION', 'programador'),
        item('PESO', '82'),
        item('ALTURA', '1,84'),
        item('ACTIVIDAD', 'REGULAR'),
        item('DETALLE_ACTIVIDAD', ' CORRE '),
      ),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.ocupacion).toBe('programador');
    expect(r.directo.pesoKg).toBe(82);
    expect(r.directo.alturaCm).toBe(184);
    expect(r.directo.actividad).toBe(Actividad.REGULAR);
    expect(r.directo.detalle).toBe(' CORRE '.trim());
    expect(r.via).toBe('ia');
  });

  it('normaliza tildes, mayúsculas y espacios', () => {
    const r = unirDictados(
      { ...VACIA, ocupacion: 'Docente   de matemática' },
      ia(item('OCUPACION', 'docente de MATEMATICA')),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.ocupacion).toBe('docente de MATEMATICA');
  });

  it('solo el modelo (con cita válida): se carga directo', () => {
    const r = unirDictados(VACIA, ia(item('PESO', '82'), item('ACTIVIDAD', 'SEDENTARIO')));

    expect(r.directo).toEqual({
      pesoKg: 82,
      actividad: Actividad.SEDENTARIO,
      condiciones: [],
      antecedentes: [],
    });
    expect(r.porConfirmar).toEqual([]);
  });

  it('distintos: gana el modelo y no hay duda (n-corr-01, n-corr-06, n-pa-02, n-largo-03)', () => {
    // Peso: el modelo pasó el control de citas, las reglas se quedan con el primer número o truncan.
    for (const [reglas, modelo, esperado] of [
      [80, '82', 82], // «Pesa 80, no, perdón, 82 kilos»
      [90, '82', 82], // «Peso 90 kilos. No, el peso son 82»
      [72, '72.5', 72.5], // «setenta y dos kilos y medio»
      [62, '62.5', 62.5], // «sesenta y dos kilos y medio»
    ] as const) {
      const r = unirDictados({ ...VACIA, pesoKg: reglas }, ia(item('PESO', modelo)));
      expect(r.directo.pesoKg).toBe(esperado);
      expect(r.porConfirmar).toEqual([]);
    }
  });

  it('altura distinta: gana el modelo (n-corr-02, «Mide 1,70, perdón, 1,75»)', () => {
    const r = unirDictados({ ...VACIA, alturaCm: 170 }, ia(item('ALTURA', '175')));

    expect(r.directo.alturaCm).toBe(175);
    expect(r.porConfirmar).toEqual([]);
  });

  it('actividad y ocupación distintas: gana el modelo, sin dudas', () => {
    const r = unirDictados(
      { ...VACIA, actividad: Actividad.OCASIONAL, ocupacion: 'Chofer' },
      ia(item('ACTIVIDAD', 'SEDENTARIO'), item('OCUPACION', 'Docente')),
    );

    expect(r.directo.actividad).toBe(Actividad.SEDENTARIO);
    expect(r.directo.ocupacion).toBe('Docente');
    expect(r.porConfirmar).toEqual([]);
  });

  it('solo las reglas: aceptar', () => {
    const r = unirDictados({ ...VACIA, alturaCm: 184, ocupacion: 'Chofer' }, ia());

    expect(r.directo.alturaCm).toBeUndefined();
    expect(r.porConfirmar).toEqual([
      {
        clave: 'ocupacion',
        campo: 'ocupacion',
        texto: 'Ocupación: Chofer',
        valor: 'Chofer',
        origen: 'reglas',
      },
      {
        clave: 'altura',
        campo: 'altura',
        texto: 'Altura: 184 cm',
        valor: 184,
        origen: 'reglas',
      },
    ]);
  });

  it('cada campo único usa su clave estable', () => {
    const r = unirDictados(
      {
        ...VACIA,
        ocupacion: 'A',
        pesoKg: 1,
        alturaCm: 100,
        actividad: Actividad.REGULAR,
        detalle: 'x',
      },
      ia(),
    );

    expect(r.porConfirmar.map((d) => d.clave)).toEqual([
      'ocupacion',
      'peso',
      'altura',
      'actividad',
      'detalle',
    ]);
  });
});

describe('unirDictados: listas', () => {
  it('condiciones: en ambas o solo el modelo van directo; solo las reglas, aceptar', () => {
    const r = unirDictados(
      { ...VACIA, condiciones: ['DIABETES', 'EPILEPSIA'] },
      ia(item('CONDICION', 'DIABETES'), item('CONDICION', 'RESPIRATORIA')),
    );

    expect(r.directo.condiciones).toEqual(['DIABETES', 'RESPIRATORIA']);
    expect(r.porConfirmar).toEqual([
      {
        clave: 'condicion:EPILEPSIA',
        campo: 'condicion',
        texto: 'Condición: Epilepsia',
        valor: 'EPILEPSIA',
        origen: 'reglas',
      },
    ]);
  });

  it('antecedentes: por tipo y texto normalizado, sin duplicados; los que solo vieron las reglas no se ofrecen', () => {
    const r = unirDictados(
      {
        ...VACIA,
        antecedentes: [
          { tipo: Tipo.ALERGIA, descripcion: 'Alérgico a la penicilina' },
          { tipo: Tipo.MEDICACION, descripcion: 'Toma enalapril' },
          { tipo: Tipo.HABITO, descripcion: 'Fuma' },
        ],
      },
      ia(
        item('ANTECEDENTE', 'alergico a la penicilina', { tipo: Tipo.ALERGIA }),
        item('ANTECEDENTE', 'Alergico a la penicilina', { tipo: Tipo.ALERGIA }),
        item('ANTECEDENTE', 'Fractura de muñeca', { tipo: Tipo.MEDICO }),
      ),
    );

    expect(r.directo.antecedentes).toEqual([
      { tipo: Tipo.ALERGIA, descripcion: 'alergico a la penicilina' },
      { tipo: Tipo.MEDICO, descripcion: 'Fractura de muñeca' },
    ]);
    expect(r.porConfirmar).toEqual([]);
  });

  it('el mismo texto con otro tipo no es el mismo antecedente, pero tampoco se ofrece', () => {
    const r = unirDictados(
      { ...VACIA, antecedentes: [{ tipo: Tipo.FAMILIAR, descripcion: 'Diabetes' }] },
      ia(item('ANTECEDENTE', 'Diabetes', { tipo: Tipo.MEDICO })),
    );

    expect(r.directo.antecedentes.length).toBe(1);
    expect(r.porConfirmar).toEqual([]);
  });

  it('típicas y otra condición coinciden con las de las reglas como antecedente médico', () => {
    const reglas = interpretarDictadoDeFicha('Tiene hernia, TDAH');
    const r = unirDictados(
      reglas,
      ia(item('CONDICION', 'Hernia de disco'), item('OTRA_CONDICION', 'tdah')),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes.map((a) => a.descripcion)).toEqual(['Hernia de disco', 'tdah']);
  });
});

describe('unirDictados: observaciones y caída', () => {
  it('con el modelo, las observaciones salen solo de él; los «Otro» de las reglas se ignoran', () => {
    const r = unirDictados(
      { ...VACIA, antecedentes: [{ tipo: Tipo.OTRO, descripcion: 'Trajo estudios' }] },
      ia(item('OBSERVACION', 'Dato sin ubicar', { origen: 'SIN_UBICAR' })),
    );

    expect(r.observaciones).toEqual(['Dato sin ubicar']);
    expect(r.directo.antecedentes).toEqual([]);
    expect(r.porConfirmar).toEqual([]);
  });

  it('caída: manda lo de las reglas tal cual, con sus «Otro» dentro de los antecedentes', () => {
    const reglas: FichaDictada = {
      pesoKg: 70,
      condiciones: ['DIABETES'],
      antecedentes: [{ tipo: Tipo.OTRO, descripcion: 'Trajo estudios' }],
    };

    const r = unirDictados(reglas, null);

    expect(r).toEqual({
      directo: reglas,
      porConfirmar: [],
      observaciones: [],
      quitar: [],
      via: 'reglas',
    });
  });

  it('con el modelo respondiendo vacío, todo lo de las reglas queda por confirmar', () => {
    const r = unirDictados({ ...VACIA, pesoKg: 70, condiciones: ['DIABETES'] }, ia());

    expect(r.via).toBe('ia');
    expect(r.directo).toEqual(VACIA);
    expect(r.porConfirmar.map((d) => d.clave)).toEqual(['peso', 'condicion:DIABETES']);
  });
});

describe('unirDictados: casos reales', () => {
  it('«Tiene diabetes, sedentario»: el modelo y las reglas coinciden, todo directo y cero dudas', () => {
    const reglas = interpretarDictadoDeFicha('Tiene diabetes, sedentario');
    const r = unirDictados(
      reglas,
      ia(item('CONDICION', 'DIABETES'), item('ACTIVIDAD', 'SEDENTARIO')),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.condiciones).toEqual(['DIABETES']);
    expect(r.directo.actividad).toBe(Actividad.SEDENTARIO);
    expect(r.directo.antecedentes).toEqual([]);
    expect(r.observaciones).toEqual([]);
  });

  it('«Alérgico a la penicilina, toma enalapril»: coinciden y no quedan dudas', () => {
    const reglas = interpretarDictadoDeFicha('Alérgico a la penicilina, toma enalapril');
    const r = unirDictados(
      reglas,
      ia(
        item('ANTECEDENTE', 'Alérgico a la penicilina', { tipo: Tipo.ALERGIA }),
        item('ANTECEDENTE', 'Toma enalapril', { tipo: Tipo.MEDICACION }),
      ),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes.length).toBe(2);
  });

  it('«No, el peso son 82»: el modelo corrige y las reglas lo leen igual', () => {
    const reglas = interpretarDictadoDeFicha('Peso 82 kilos');
    const r = unirDictados(reglas, ia(item('PESO', '82')));

    expect(r.directo.pesoKg).toBe(82);
    expect(r.porConfirmar).toEqual([]);
  });
});

describe('mismoDato', () => {
  it('textos que se cubren son lo mismo', () => {
    expect(mismoDato('penicilina', 'Alérgico a la penicilina')).toBe(true);
    expect(mismoDato('programador', 'Programador de software')).toBe(true);
    expect(mismoDato('camina dos veces por semana', 'caminatas 2 o 3 veces por semana')).toBe(true);
    expect(mismoDato('Hernia de disco', 'hernia  de DISCO')).toBe(true);
  });

  it('textos con otra cosa no lo son', () => {
    expect(mismoDato('fractura de muñeca', 'fractura de tobillo')).toBe(false);
    expect(mismoDato('', 'penicilina')).toBe(false);
    expect(mismoDato('toma enalapril', 'toma losartán')).toBe(false);
  });
});

describe('unirDictados: equivalencia tolerante', () => {
  it('antecedente copiado distinto: uno solo, el del modelo, y ninguna duda', () => {
    const r = unirDictados(
      { ...VACIA, antecedentes: [{ tipo: Tipo.ALERGIA, descripcion: 'Alérgico a la penicilina' }] },
      ia(item('ANTECEDENTE', 'penicilina', { tipo: Tipo.ALERGIA })),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes).toEqual([{ tipo: Tipo.ALERGIA, descripcion: 'penicilina' }]);
  });

  it('conserva el año y la zona de las reglas si el modelo no los trae', () => {
    const r = unirDictados(
      {
        ...VACIA,
        antecedentes: [
          {
            tipo: Tipo.QUIRURGICO,
            descripcion: 'Se operó la rodilla',
            anio: 2020,
            zona: 'Rodilla',
          },
        ],
      },
      ia(item('ANTECEDENTE', 'rodilla', { tipo: Tipo.QUIRURGICO })),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes).toEqual([
      { tipo: Tipo.QUIRURGICO, descripcion: 'rodilla', anio: 2020, zona: 'Rodilla' },
    ]);
  });

  it('el detalle de actividad lo manda el modelo, parecido o no, sin dudas', () => {
    const parecido = unirDictados(
      { ...VACIA, detalle: 'Caminatas 2 o 3 veces por semana' },
      ia(item('DETALLE_ACTIVIDAD', 'camina dos veces por semana')),
    );
    const distinto = unirDictados(
      { ...VACIA, detalle: 'Juega al fútbol' },
      ia(item('DETALLE_ACTIVIDAD', 'camina dos veces por semana')),
    );

    expect(parecido.porConfirmar).toEqual([]);
    expect(parecido.directo.detalle).toBe('camina dos veces por semana');
    expect(distinto.porConfirmar).toEqual([]);
    expect(distinto.directo.detalle).toBe('camina dos veces por semana');
  });

  it('el detalle del modelo trae sus veces aparte y vale lo mismo que el de las reglas con la frecuencia adentro', () => {
    const r = unirDictados(
      { ...VACIA, detalle: 'Sale a caminar tres veces por semana' },
      ia(
        item('DETALLE_ACTIVIDAD', 'sale a caminar', {
          vecesPorSemana: 3,
          cita: 'sale a caminar tres veces por semana',
        }),
      ),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.detalle).toBe('sale a caminar');
    expect(r.directo.vecesPorSemana).toBe(3);
    expect(mismoDato('Sale a caminar', 'sale a caminar tres veces por semana')).toBe(true);
  });

  it('sin detalle del modelo, las veces no se cargan y el detalle de las reglas ya citado no se ofrece', () => {
    const r = unirDictados(
      { ...VACIA, detalle: 'Sale a caminar tres veces por semana' },
      ia(item('ACTIVIDAD', 'REGULAR', { cita: 'sale a caminar tres veces por semana' })),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.detalle).toBeUndefined();
    expect(r.directo.vecesPorSemana).toBeUndefined();
  });

  it('el detalle que solo vieron las reglas se sigue ofreciendo', () => {
    const r = unirDictados({ ...VACIA, detalle: 'Juega al fútbol' }, ia());

    expect(r.porConfirmar.map((d) => d.clave)).toEqual(['detalle']);
  });

  it('el detalle de las reglas ya dicho en una observación del modelo no se ofrece (n-largo-02)', () => {
    const detalle =
      'No hace, antes jugaba al fútbol los sábados pero lo dejó hace tiempo por la rodilla, le hicieron una artroscopía por el ';
    const r = unirDictados(
      { ...VACIA, detalle },
      ia(
        item('ACTIVIDAD', 'SEDENTARIO'),
        item(
          'OBSERVACION',
          'antes jugaba al fútbol los sábados pero lo dejó hace tiempo por la rodilla',
        ),
      ),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.detalle).toBeUndefined();
  });

  it('el texto de las reglas que está en la cita de un ítem del modelo tampoco se ofrece', () => {
    const r = unirDictados(
      { ...VACIA, ocupacion: 'Chofer de colectivo' },
      ia(item('OBSERVACION', 'maneja', { cita: 'La ocupación es chofer de colectivo' })),
    );

    expect(r.porConfirmar).toEqual([]);
  });

  it('un detalle que el modelo no dijo en ningún lado se sigue ofreciendo', () => {
    const r = unirDictados(
      { ...VACIA, detalle: 'Juega al fútbol' },
      ia(item('OBSERVACION', 'Trajo estudios de la columna')),
    );

    expect(r.porConfirmar.map((d) => d.clave)).toEqual(['detalle']);
  });

  it('ocupación: manda siempre la del modelo, sea equivalente o distinta', () => {
    const igual = unirDictados(
      { ...VACIA, ocupacion: 'Programador' },
      ia(item('OCUPACION', 'Programador de software')),
    );
    const otra = unirDictados({ ...VACIA, ocupacion: 'Chofer' }, ia(item('OCUPACION', 'Docente')));

    expect(igual.porConfirmar).toEqual([]);
    expect(igual.directo.ocupacion).toBe('Programador de software');
    expect(otra.porConfirmar).toEqual([]);
    expect(otra.directo.ocupacion).toBe('Docente');
  });

  it('fractura de muñeca y fractura de tobillo son dos datos, pero el de las reglas no se ofrece', () => {
    const r = unirDictados(
      { ...VACIA, antecedentes: [{ tipo: Tipo.MEDICO, descripcion: 'Fractura de tobillo' }] },
      ia(item('ANTECEDENTE', 'Fractura de muñeca', { tipo: Tipo.MEDICO })),
    );

    expect(r.directo.antecedentes).toEqual([
      { tipo: Tipo.MEDICO, descripcion: 'Fractura de muñeca' },
    ]);
    expect(r.porConfirmar).toEqual([]);
  });
});

describe('mismoAntecedente', () => {
  const operacion = { tipo: Tipo.QUIRURGICO, descripcion: 'operación de rodilla' };
  const opero = { tipo: Tipo.QUIRURGICO, descripcion: 'se operó la rodilla' };

  it('la misma zona, aunque el texto difiera', () => {
    expect(
      mismoAntecedente(
        { ...operacion, zona: 'Rodilla' },
        { ...opero, zona: 'rodilla', anio: 2019 },
      ),
    ).toBe(true);
  });

  it('el mismo año con una raíz en común', () => {
    expect(mismoAntecedente({ ...operacion, anio: 2019 }, { ...opero, anio: 2019 })).toBe(true);
    expect(
      mismoAntecedente(
        { tipo: Tipo.QUIRURGICO, descripcion: 'apendicitis', anio: 2019 },
        { ...opero, anio: 2019 },
      ),
    ).toBe(false);
  });

  it('el texto de uno nombra la zona del otro', () => {
    expect(mismoAntecedente({ ...operacion, zona: 'Rodilla' }, { ...opero })).toBe(true);
    expect(
      mismoAntecedente({ tipo: Tipo.QUIRURGICO, descripcion: 'cirugía', zona: 'Rodilla' }, opero),
    ).toBe(true);
  });

  it('zonas distintas nunca equivalen, ni con el mismo texto o año', () => {
    expect(
      mismoAntecedente(
        { tipo: Tipo.MEDICO, descripcion: 'Fractura', zona: 'Muñeca', anio: 2019 },
        { tipo: Tipo.MEDICO, descripcion: 'Fractura', zona: 'Tobillo', anio: 2019 },
      ),
    ).toBe(false);
  });

  it('otro tipo no equivale', () => {
    expect(mismoAntecedente(operacion, { ...opero, tipo: Tipo.MEDICO })).toBe(false);
  });
});

describe('unirDictados: la operación de rodilla', () => {
  const delModelo = (resto: Partial<ItemDeFichaIa>) =>
    ia(item('ANTECEDENTE', 'operación de rodilla', { tipo: Tipo.QUIRURGICO, ...resto }));
  const reglas = (a: object): FichaDictada => ({
    ...VACIA,
    antecedentes: [{ tipo: Tipo.QUIRURGICO, descripcion: 'Se operó la rodilla', ...a }],
  });

  it('con zona y año: uno solo y ninguna duda', () => {
    const r = unirDictados(
      reglas({ zona: 'Rodilla', anio: 2019 }),
      delModelo({ zona: 'Rodilla', anio: 2019 }),
    );

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes).toEqual([
      { tipo: Tipo.QUIRURGICO, descripcion: 'operación de rodilla', zona: 'Rodilla', anio: 2019 },
    ]);
  });

  it('sin año: igual', () => {
    const r = unirDictados(reglas({ zona: 'Rodilla' }), delModelo({ zona: 'Rodilla' }));

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes.length).toBe(1);
  });

  it('el modelo sin zona: el texto de las reglas la nombra y toma su año', () => {
    const r = unirDictados(reglas({ zona: 'Rodilla', anio: 2019 }), delModelo({}));

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes[0]).toEqual(
      expect.objectContaining({ anio: 2019, zona: 'Rodilla' }),
    );
  });

  it('con otra zona son dos datos, y el de las reglas no se ofrece ni se mezcla', () => {
    const r = unirDictados(reglas({ zona: 'Rodilla' }), delModelo({ zona: 'Cadera' }));

    expect(r.porConfirmar).toEqual([]);
    expect(r.directo.antecedentes).toEqual([
      { tipo: Tipo.QUIRURGICO, descripcion: 'operación de rodilla', zona: 'Cadera' },
    ]);
  });
});

describe('unirDictados: condiciones de las reglas que el modelo no tiene (casos reales)', () => {
  const claves = (dictado: string, ...items: ItemDeFichaIa[]) =>
    unirDictados(interpretarDictadoDeFicha(dictado), ia(...items), dictado).porConfirmar.map(
      (d) => d.clave,
    );

  it('familiar: no se ofrece (n-fam-01, n-fam-02, n-fam-04)', () => {
    expect(
      claves(
        'El padre es diabético.',
        item('ANTECEDENTE', 'padre diabético', { tipo: Tipo.FAMILIAR }),
      ),
    ).toEqual([]);
    expect(
      claves(
        'Su mamá tuvo cáncer de mama y su abuelo era hipertenso.',
        item('ANTECEDENTE', 'mamá con cáncer de mama', { tipo: Tipo.FAMILIAR }),
        item('ANTECEDENTE', 'abuelo hipertenso', { tipo: Tipo.FAMILIAR }),
      ),
    ).toEqual([]);
    expect(
      claves(
        'Un hermano con epilepsia. Ella tiene marcapasos.',
        item('ANTECEDENTE', 'hermano con epilepsia', { tipo: Tipo.FAMILIAR }),
        item('CONDICION', 'MARCAPASOS'),
      ),
    ).toEqual([]);
  });

  it('negada: no se ofrece (n-corr-04)', () => {
    expect(
      claves(
        'Tiene diabetes, no, en realidad no tiene diabetes, tiene hipertensión.',
        item('CONDICION', 'HIPERTENSION'),
      ),
    ).toEqual([]);
  });

  it('del paciente y que el modelo no vio: se ofrece', () => {
    expect(claves('Tiene presión alta y asma.', item('CONDICION', 'HIPERTENSION'))).toEqual([
      'condicion:RESPIRATORIA',
    ]);
  });

  it('sintrom no es «anticoagulado»: la duda queda (h1-025, n-med-03)', () => {
    expect(
      claves(
        'Toma sintrom, cuatro miligramos por día.',
        item('ANTECEDENTE', 'sintrom, cuatro miligramos por día', { tipo: Tipo.MEDICACION }),
      ),
    ).toEqual(['condicion:ANTICOAGULADO']);
  });

  it('ya nombrada por un antecedente propio del modelo: no se ofrece; si es familiar, no cuenta', () => {
    const dictado = 'Tiene hipertensión.';
    const reglas = interpretarDictadoDeFicha(dictado);
    const propio = unirDictados(
      reglas,
      ia(item('ANTECEDENTE', 'hipertensión arterial', { tipo: Tipo.MEDICO })),
      dictado,
    );
    const familiar = unirDictados(
      reglas,
      ia(item('ANTECEDENTE', 'padre hipertenso', { tipo: Tipo.FAMILIAR })),
      dictado,
    );

    expect(propio.porConfirmar).toEqual([]);
    expect(familiar.porConfirmar.map((d) => d.clave)).toEqual(['condicion:HIPERTENSION']);
  });

  it('sin el texto del dictado no se puede saber y se ofrece como antes', () => {
    const r = unirDictados({ ...VACIA, condiciones: ['DIABETES'] }, ia());

    expect(r.porConfirmar.map((d) => d.clave)).toEqual(['condicion:DIABETES']);
  });

  it('sin respuesta del modelo todo sigue igual: manda lo de las reglas, sin dudas', () => {
    const dictado = 'El padre es diabético. Se operó de la rodilla.';
    const reglas = interpretarDictadoDeFicha(dictado);
    const r = unirDictados(reglas, null, dictado);

    expect(r.via).toBe('reglas');
    expect(r.directo).toEqual(reglas);
    expect(r.porConfirmar).toEqual([]);
  });
});

describe('condiciones negadas: a quitar', () => {
  it('fichaDesdeIa: un CONDICION NEGADO no se carga ni va a Observaciones: es una condición a quitar', () => {
    const r = ia(
      item('CONDICION', 'HIPERTENSION', { origen: 'NEGADO', cita: 'no es hipertenso' }),
      item('CONDICION', 'DIABETES'),
    );

    expect(r.ficha.condiciones).toEqual(['DIABETES']);
    expect(r.ficha.quitar).toEqual(['HIPERTENSION']);
    expect(r.observaciones).toEqual([]);
    expect(r.ficha.antecedentes).toEqual([]);
  });

  it('fichaDesdeIa: un negado sin código del catálogo se ignora', () => {
    const r = ia(item('CONDICION', 'Artrosis', { origen: 'NEGADO', cita: 'no tiene artrosis' }));

    expect(r.ficha.quitar).toBeUndefined();
    expect(r.ficha.antecedentes).toEqual([]);
    expect(r.observaciones).toEqual([]);
  });

  it('unirDictados: lo negado por el modelo sale en quitar y no deja dudas, aunque las reglas lo nombren', () => {
    const dictado = 'Peso 70, no es hipertenso';
    const r = unirDictados(
      interpretarDictadoDeFicha(dictado),
      ia(
        item('PESO', '70', { cita: 'peso 70' }),
        item('CONDICION', 'HIPERTENSION', { origen: 'NEGADO', cita: 'no es hipertenso' }),
      ),
      dictado,
    );

    expect(r.quitar).toEqual(['HIPERTENSION']);
    expect(r.directo.condiciones).toEqual([]);
    expect(r.porConfirmar).toEqual([]);
    expect(r.observaciones).toEqual([]);
  });

  it('afirmada y después negada: gana la última mención (la negación)', () => {
    const dictado = 'Tiene diabetes. Perdón, no, no tiene diabetes';
    const r = unirDictados(
      VACIA,
      ia(
        item('CONDICION', 'DIABETES', { cita: 'tiene diabetes' }),
        item('CONDICION', 'DIABETES', { origen: 'NEGADO', cita: 'no tiene diabetes' }),
      ),
      dictado,
    );

    expect(r.quitar).toEqual(['DIABETES']);
    expect(r.directo.condiciones).toEqual([]);
    expect(r.porConfirmar).toEqual([]);
  });

  it('negada y después afirmada: gana la última mención (se carga)', () => {
    const dictado = 'No es diabético. Ah no, sí, es diabético tipo 2';
    const r = unirDictados(
      VACIA,
      ia(
        item('CONDICION', 'DIABETES', { origen: 'NEGADO', cita: 'no es diabético' }),
        item('CONDICION', 'DIABETES', { cita: 'es diabético tipo 2' }),
      ),
      dictado,
    );

    expect(r.quitar).toEqual([]);
    expect(r.directo.condiciones).toEqual(['DIABETES']);
    expect(r.porConfirmar).toEqual([]);
  });

  it('afirmada y negada sin poder saber el orden: no se toca y queda por confirmar', () => {
    const r = unirDictados(
      VACIA,
      ia(
        item('CONDICION', 'DIABETES', { cita: 'tiene diabetes' }),
        item('CONDICION', 'DIABETES', { origen: 'NEGADO', cita: 'no tiene diabetes' }),
      ),
    );

    expect(r.quitar).toEqual([]);
    expect(r.directo.condiciones).toEqual([]);
    expect(r.porConfirmar.map((d) => d.clave)).toEqual(['condicion:DIABETES']);
  });

  it('caída: la lista de quitar sale de las reglas y no queda dentro de lo directo', () => {
    const r = unirDictados(interpretarDictadoDeFicha('Peso 70, niega diabetes'), null);

    expect(r.via).toBe('reglas');
    expect(r.quitar).toEqual(['DIABETES']);
    expect(r.directo.condiciones).toEqual([]);
    expect('quitar' in r.directo).toBe(false);
  });

  it('con el modelo, lo que niegan solo las reglas no se ofrece ni se quita', () => {
    const dictado = 'Peso 70, no tiene asma';
    const r = unirDictados(
      interpretarDictadoDeFicha(dictado),
      ia(item('PESO', '70', { cita: 'peso 70' })),
      dictado,
    );

    expect(r.quitar).toEqual([]);
    expect(r.porConfirmar).toEqual([]);
  });
});
