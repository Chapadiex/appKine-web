import { AntecedenteResponseTipoEnum as Tipo } from '../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum as Actividad } from '../../../api/generated/model/ficha-de-ingreso-request';
import {
  FichaDictada,
  conNumerosEnCifras,
  esDeActividad,
  interpretarDictadoDeFicha,
  nadaReconocido,
  resumirDictado,
} from './dictado-de-ficha';

describe('interpretarDictadoDeFicha', () => {
  it('reparte un dictado recorriendo la pantalla', () => {
    const ficha = interpretarDictadoDeFicha(
      'Ocupación, programador, peso 140 kilos, altura 1,84 m. Actividad física, generalmente ' +
        'sedentario, realiza caminatas 2 o 3 veces por semana. Tiene hipertensión y no aplica ' +
        'nada más. Antecedentes. Algo quirúrgico, se operó la rodilla en el 2020 y no trajo ' +
        'ningún estudio aparte.',
    );

    expect(ficha).toEqual({
      ocupacion: 'Programador',
      pesoKg: 140,
      alturaCm: 184,
      actividad: 'SEDENTARIO',
      detalle: 'Realiza caminatas 2 o 3 veces por semana',
      condiciones: ['HIPERTENSION'],
      antecedentes: [
        { tipo: 'QUIRURGICO', descripcion: 'Se operó la rodilla', anio: 2020, zona: 'Rodilla' },
      ],
    });
  });

  it('toma la actividad sin que se la nombre y no carga los rótulos como datos', () => {
    const ficha = interpretarDictadoDeFicha(
      'La persona es albañil, ocupación albañil, peso 120 kilos, altura 1 metro 90, deportista, ' +
        'realiza 3 veces por semana fútbol, tiene marcapasos y epilepsia. Antecedentes médicos, ' +
        'no tiene ninguno, quirúrgicos, pero la mano derecha en el 20-25.',
    );

    expect(ficha).toEqual({
      ocupacion: 'Albañil',
      pesoKg: 120,
      alturaCm: 190,
      actividad: 'DEPORTISTA',
      detalle: 'Realiza 3 veces por semana fútbol',
      condiciones: ['MARCAPASOS', 'EPILEPSIA'],
      antecedentes: [
        {
          tipo: 'QUIRURGICO',
          descripcion: 'Operación de la mano derecha',
          anio: 2025,
          zona: 'Mano',
        },
      ],
    });
  });

  it('carga las condiciones fuera de la lista y las observaciones', () => {
    const ficha = interpretarDictadoDeFicha(
      'Tiene marcapasos, TDAH y es celíaco. Observaciones: viene con su madre, no maneja.',
    );

    expect(ficha.condiciones).toEqual(['MARCAPASOS']);
    expect(ficha.antecedentes).toEqual([
      { tipo: 'MEDICO', descripcion: 'TDAH' },
      { tipo: 'MEDICO', descripcion: 'Celiaquía' },
      { tipo: 'OTRO', descripcion: 'Viene con su madre, no maneja' },
    ]);
  });

  it('no toma una condición negada ni inventa lo que no se dijo', () => {
    const ficha = interpretarDictadoDeFicha(
      'Peso 72,5. Tiene diabetes, no tiene asma. Antecedentes: alérgico a la penicilina.',
    );

    expect(ficha.pesoKg).toBe(72.5);
    expect(ficha.alturaCm).toBeUndefined();
    expect(ficha.ocupacion).toBeUndefined();
    expect(ficha.condiciones).toEqual(['DIABETES']);
    expect(ficha.antecedentes).toEqual([
      { tipo: 'ALERGIA', descripcion: 'Alérgico a la penicilina' },
    ]);
  });
});

describe('nadaReconocido y resumirDictado', () => {
  const vacia: FichaDictada = { condiciones: [], antecedentes: [] };

  it('una ficha vacía no reconoce nada y no tiene resumen', () => {
    expect(nadaReconocido(vacia)).toBe(true);
    expect(resumirDictado(vacia)).toBe('');
  });

  it('cualquier dato alcanza para que haya algo que cargar', () => {
    expect(nadaReconocido({ ...vacia, ocupacion: 'Docente' })).toBe(false);
    expect(nadaReconocido({ ...vacia, pesoKg: 70 })).toBe(false);
    expect(nadaReconocido({ ...vacia, alturaCm: 170 })).toBe(false);
    expect(nadaReconocido({ ...vacia, actividad: Actividad.SEDENTARIO })).toBe(false);
    expect(nadaReconocido({ ...vacia, detalle: 'Camina' })).toBe(false);
    expect(nadaReconocido({ ...vacia, condiciones: ['HIPERTENSION'] })).toBe(false);
    expect(
      nadaReconocido({ ...vacia, antecedentes: [{ tipo: Tipo.MEDICO, descripcion: 'Asma' }] }),
    ).toBe(false);
  });

  it('resume un solo dato sin conector', () => {
    expect(resumirDictado({ ...vacia, pesoKg: 70 })).toBe('Peso');
    expect(resumirDictado({ ...vacia, detalle: 'Camina' })).toBe('Actividad');
  });

  it('resume varios datos con comas, «y» y plurales', () => {
    expect(
      resumirDictado({
        ocupacion: 'Docente',
        pesoKg: 70,
        alturaCm: 170,
        actividad: Actividad.SEDENTARIO,
        condiciones: ['HIPERTENSION', 'DIABETES'],
        antecedentes: [{ tipo: Tipo.MEDICO, descripcion: 'Asma' }],
      }),
    ).toBe('Ocupación, peso, altura, actividad, 2 condiciones y 1 antecedente');
    expect(
      resumirDictado({
        ...vacia,
        condiciones: ['HIPERTENSION'],
        antecedentes: [
          { tipo: Tipo.MEDICO, descripcion: 'Asma' },
          { tipo: Tipo.ALERGIA, descripcion: 'Polen' },
        ],
      }),
    ).toBe('1 condición y 2 antecedentes');
  });
});

describe('dictados como los escribe Whisper', () => {
  it('completa todos los campos con los números en letras', () => {
    const ficha = interpretarDictadoDeFicha(
      'Ocupación docente. Peso setenta y dos kilos. Altura un metro setenta y cinco. Actividad ' +
        'física regular, juega al tenis dos veces por semana. Tiene diabetes, artrosis y TDAH. ' +
        'Antecedentes: alérgico a la penicilina, toma enalapril, se operó la rodilla en 2019. ' +
        'Observaciones: derivado por el traumatólogo.',
    );

    expect(ficha).toEqual({
      ocupacion: 'Docente',
      pesoKg: 72,
      alturaCm: 175,
      actividad: 'REGULAR',
      detalle: 'Juega al tenis 2 veces por semana',
      condiciones: ['DIABETES'],
      antecedentes: [
        { tipo: 'MEDICO', descripcion: 'Artrosis' },
        { tipo: 'MEDICO', descripcion: 'TDAH' },
        { tipo: 'ALERGIA', descripcion: 'Alérgico a la penicilina' },
        { tipo: 'MEDICACION', descripcion: 'Toma enalapril' },
        { tipo: 'QUIRURGICO', descripcion: 'Se operó la rodilla', anio: 2019, zona: 'Rodilla' },
        { tipo: 'OTRO', descripcion: 'Derivado por el traumatólogo' },
      ],
    });
  });

  it.each([
    ['Peso 70 kilos', 70],
    ['Pesa ciento veinte kilos', 120],
    ['Peso de sesenta y ocho', 68],
    ['Peso 82,5', 82.5],
    ['Peso noventa y uno', 91],
  ])('peso: «%s» → %s kg', (dictado, kg) => {
    expect(interpretarDictadoDeFicha(dictado).pesoKg).toBe(kg);
  });

  it.each([
    ['Altura 1,75', 175],
    ['Altura 1.68 metros', 168],
    ['Mide 1 metro 80', 180],
    ['Mide un metro sesenta', 160],
    ['Altura uno setenta y dos', 172],
    ['Estatura 182 centímetros', 182],
    ['Mide un metro con cincuenta', 150],
  ])('altura: «%s» → %s cm', (dictado, cm) => {
    expect(interpretarDictadoDeFicha(dictado).alturaCm).toBe(cm);
  });

  it.each([
    ['Actividad física ocasional, camina una vez por semana', 'Camina 1 vez por semana'],
    [
      'Actividad física deportista, hace crossfit cinco veces por semana',
      'Hace crossfit 5 veces por semana',
    ],
    ['Va al gimnasio tres veces a la semana', 'Va al gimnasio 3 veces a la semana'],
  ])('actividad: «%s» → detalle «%s»', (dictado, detalle) => {
    expect(interpretarDictadoDeFicha(dictado).detalle).toBe(detalle);
  });

  it('cada condición de la lista se reconoce por cómo se la dice', () => {
    const ficha = interpretarDictadoDeFicha(
      'Tiene presión alta, problemas del corazón, marcapasos, osteoporosis, toma sintrom, ' +
        'está embarazada, tuvo cáncer, epilepsia y asma.',
    );

    expect(ficha.condiciones).toEqual([
      'HIPERTENSION',
      'CARDIOPATIA',
      'MARCAPASOS',
      'OSTEOPOROSIS',
      'ANTICOAGULADO',
      'EMBARAZO',
      'CANCER',
      'EPILEPSIA',
      'RESPIRATORIA',
    ]);
  });

  it('las condiciones típicas se cargan con el nombre de la ficha', () => {
    const ficha = interpretarDictadoDeFicha(
      'Tiene artritis, hernia de disco, escoliosis, fibromialgia, prótesis de cadera, celiaquía y ansiedad.',
    );

    expect(ficha.antecedentes.map((a) => a.descripcion)).toEqual([
      'Artritis',
      'Hernia de disco',
      'Escoliosis',
      'Fibromialgia',
      'Prótesis / implante',
      'Celiaquía',
      'Depresión / ansiedad',
    ]);
  });

  it('lo negado no se carga', () => {
    const ficha = interpretarDictadoDeFicha(
      'Tiene hipertensión, no tiene diabetes. Antecedentes: no fuma, alergia al polen.',
    );

    expect(ficha.condiciones).toEqual(['HIPERTENSION']);
    expect(ficha.antecedentes).toEqual([{ tipo: 'ALERGIA', descripcion: 'Alergia al polen' }]);
  });
});

describe('conNumerosEnCifras', () => {
  it.each([
    ['setenta y dos kilos', '72 kilos'],
    ['dos veces por semana', '2 veces por semana'],
    ['una vez por semana', '1 vez por semana'],
    ['ciento quince', '115'],
    ['veintidós años', '22 años'],
    ['dieciséis', '16'],
    ['tiene una hernia y un hijo', 'tiene una hernia y un hijo'],
    ['todos los días', 'todos los días'],
    ['mide un metro sesenta', 'mide 1 metro 60'],
  ])('«%s» → «%s»', (texto, esperado) => {
    expect(conNumerosEnCifras(texto)).toBe(esperado);
  });
});

/**
 * Arnés de destinos (09/12/2026): cada palabra clave se dicta en todos los lugares donde alguien
 * podría decirla, y tiene que terminar en un solo campo. Lo de la actividad nunca puede aparecer
 * además como condición o antecedente; un hábito o una medicación nunca se pierde.
 */
describe('interpretarDictadoDeFicha · un solo destino por frase', () => {
  const sinTilde = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const contextos = (frase: string) => [
    frase,
    `Tiene diabetes, ${frase}`,
    `Tiene diabetes. ${frase}.`,
    `Condiciones: ${frase}`,
    `Peso 70 kilos, ${frase}, tiene asma`,
    `Ocupación docente. Tiene artrosis y ${frase}. Antecedentes: se operó la rodilla en 2019.`,
  ];

  /** Ningún antecedente repite lo que ya cargó la actividad. */
  function sinDuplicarActividad(ficha: FichaDictada): void {
    for (const a of ficha.antecedentes) {
      expect(esDeActividad(sinTilde(a.descripcion)), a.descripcion).toBe(false);
    }
  }

  const NIVELES: readonly (readonly [string, Actividad])[] = [
    ['sedentario', Actividad.SEDENTARIO],
    ['es sedentaria', Actividad.SEDENTARIO],
    ['sedentarismo', Actividad.SEDENTARIO],
    ['hace vida sedentaria', Actividad.SEDENTARIO],
    ['no hace actividad física', Actividad.SEDENTARIO],
    ['nada de actividad', Actividad.SEDENTARIO],
    ['deportista', Actividad.DEPORTISTA],
    ['es deportista', Actividad.DEPORTISTA],
    ['actividad ocasional', Actividad.OCASIONAL],
    ['de vez en cuando', Actividad.OCASIONAL],
  ];
  for (const [frase, nivel] of NIVELES) {
    it.each(contextos(frase))(`nivel «${frase}» en «%s» → sólo Actividad física`, (dictado) => {
      const ficha = interpretarDictadoDeFicha(dictado);
      expect(ficha.actividad).toBe(nivel);
      sinDuplicarActividad(ficha);
    });
  }

  it.each(
    contextos('sedentario')
      .slice(0, 1)
      .map((c) => `Antecedentes: ${c}`),
  )('nivel dicho en antecedentes «%s» → sólo Actividad física', (dictado) => {
    const ficha = interpretarDictadoDeFicha(dictado);
    expect(ficha.actividad).toBe(Actividad.SEDENTARIO);
    expect(ficha.antecedentes).toEqual([]);
  });

  const QUE_HACE = [
    'juega al fútbol',
    'camina',
    'va al gimnasio',
    'hace natación',
    'practica yoga',
  ];
  for (const frase of QUE_HACE) {
    it.each(contextos(frase))(`actividad «${frase}» en «%s» → sólo ¿Qué hace?`, (dictado) => {
      const ficha = interpretarDictadoDeFicha(dictado);
      expect(sinTilde(ficha.detalle ?? '')).toContain(sinTilde(frase));
      sinDuplicarActividad(ficha);
    });
  }

  it('lo negado no carga nivel: «no es sedentario»', () => {
    expect(interpretarDictadoDeFicha('Tiene diabetes, no es sedentario').actividad).toBeUndefined();
  });

  it.each([
    ['Tiene artrosis, fuma', Tipo.HABITO, 'Fuma'],
    ['Tiene diabetes y toma metformina', Tipo.MEDICACION, 'Toma metformina'],
    ['Tiene asma, alérgico a la penicilina', Tipo.ALERGIA, 'Alérgico a la penicilina'],
  ])('después de «tiene», «%s» va a su tipo y no se pierde', (dictado, tipo, descripcion) => {
    expect(interpretarDictadoDeFicha(dictado).antecedentes).toContainEqual({ tipo, descripcion });
  });

  it('una lesión jugando al fútbol en antecedentes sigue siendo un antecedente', () => {
    expect(
      interpretarDictadoDeFicha('Antecedentes: se esguinzó el tobillo jugando al fútbol')
        .antecedentes,
    ).toHaveLength(1);
  });

  it('«se hace diálisis» no se lee como actividad', () => {
    const ficha = interpretarDictadoDeFicha('Tiene diabetes, se hace diálisis');
    expect(ficha.detalle).toBeUndefined();
    expect(ficha.antecedentes).toContainEqual({
      tipo: Tipo.MEDICO,
      descripcion: 'Se hace diálisis',
    });
  });
});

/** Antecedentes dichos sin decir "antecedentes" (09/12/2026): antes daban "no encontré datos". */
describe('interpretarDictadoDeFicha · antecedentes sin la palabra clave', () => {
  const CASOS: readonly (readonly [string, Tipo, string])[] = [
    ['Alérgico a la penicilina', Tipo.ALERGIA, 'Alérgico a la penicilina'],
    ['Es alérgica al ibuprofeno', Tipo.ALERGIA, 'Es alérgica al ibuprofeno'],
    ['Se operó de la rodilla en 2019', Tipo.QUIRURGICO, 'Se operó de la rodilla'],
    ['Toma enalapril', Tipo.MEDICACION, 'Toma enalapril'],
    ['Fuma', Tipo.HABITO, 'Fuma'],
    ['Su padre tuvo un infarto', Tipo.FAMILIAR, 'Su padre tuvo un infarto'],
    ['Tuvo una fractura de muñeca', Tipo.MEDICO, 'Tuvo una fractura de muñeca'],
    [
      'Se esguinzó el tobillo jugando al fútbol',
      Tipo.MEDICO,
      'Se esguinzó el tobillo jugando al fútbol',
    ],
  ];
  const contextos = (frase: string) => [
    frase,
    `${frase}.`,
    `Peso 70 kilos, ${frase}`,
    `Actividad física regular, ${frase}`,
    `Ocupación docente. ${frase}. Tiene asma.`,
    `Altura 1,70. ${frase}`,
  ];
  for (const [frase, tipo, descripcion] of CASOS) {
    it.each(contextos(frase))(`«${frase}» en «%s» → antecedente ${tipo}`, (dictado) => {
      const ficha = interpretarDictadoDeFicha(dictado);
      expect(nadaReconocido(ficha)).toBe(false);
      expect(ficha.antecedentes.filter((a) => a.tipo === tipo)).toEqual([
        expect.objectContaining({ descripcion }),
      ]);
      // Un antecedente (aunque sea una lesión haciendo deporte) no es lo que hace.
      expect(ficha.detalle).toBeUndefined();
    });
  }

  it('«tiene una lesión de ligamento cruzado» no se pierde por ser larga', () => {
    expect(interpretarDictadoDeFicha('Tiene una lesión de ligamento cruzado').antecedentes).toEqual(
      [{ tipo: Tipo.MEDICO, descripcion: 'Una lesión de ligamento cruzado' }],
    );
  });

  it('lo negado no se carga: «no es alérgico a nada»', () => {
    expect(interpretarDictadoDeFicha('No es alérgico a nada').antecedentes).toEqual([]);
  });

  it('una condición típica dicha suelta queda con su nombre: «hernia de disco»', () => {
    expect(interpretarDictadoDeFicha('Hernia de disco lumbar').antecedentes).toEqual([
      { tipo: Tipo.MEDICO, descripcion: 'Hernia de disco' },
    ]);
  });

  it('el dictado completo con antecedentes sueltos los carga todos', () => {
    const ficha = interpretarDictadoDeFicha(
      'Peso 70 kilos. Alérgico a la penicilina. Toma enalapril. Tiene diabetes.',
    );
    expect(ficha.pesoKg).toBe(70);
    expect(ficha.condiciones).toEqual(['DIABETES']);
    expect(ficha.antecedentes.map((a) => a.tipo)).toEqual([Tipo.ALERGIA, Tipo.MEDICACION]);
  });

  it('después de la actividad, el antecedente no se suma a «¿Qué hace?»', () => {
    const ficha = interpretarDictadoDeFicha(
      'Actividad física regular, juega al tenis dos veces por semana. Alérgico a la penicilina.',
    );
    expect(ficha.actividad).toBe(Actividad.REGULAR);
    expect(ficha.detalle).toBe('Juega al tenis 2 veces por semana');
    expect(ficha.antecedentes).toEqual([
      { tipo: Tipo.ALERGIA, descripcion: 'Alérgico a la penicilina' },
    ]);
  });
});

describe('interpretarDictadoDeFicha · condiciones negadas', () => {
  const quitar = (dictado: string) => interpretarDictadoDeFicha(dictado).quitar ?? [];
  const condiciones = (dictado: string) => interpretarDictadoDeFicha(dictado).condiciones;

  it('detecta las formas de negar una condición del catálogo', () => {
    expect(quitar('No tiene diabetes')).toEqual(['DIABETES']);
    expect(quitar('No es hipertenso')).toEqual(['HIPERTENSION']);
    expect(quitar('Niega epilepsia')).toEqual(['EPILEPSIA']);
    expect(quitar('Sin osteoporosis')).toEqual(['OSTEOPOROSIS']);
    expect(quitar('Nunca tuvo cáncer')).toEqual(['CANCER']);
    expect(quitar('No es diabético ni hipertenso')).toEqual(['DIABETES', 'HIPERTENSION']);
    expect(quitar('No tiene asma, ni marcapasos')).toEqual(['MARCAPASOS', 'RESPIRATORIA']);
  });

  it('lo negado no se carga como condición (antes «ni X» suelto se cargaba)', () => {
    expect(condiciones('No tiene asma, ni marcapasos')).toEqual([]);
    expect(condiciones('Niega epilepsia')).toEqual([]);
    expect(interpretarDictadoDeFicha('Peso 70, ni diabetes').antecedentes).toEqual([]);
  });

  it('con un familiar o con dudas no se quita nada', () => {
    expect(quitar('Su madre no tiene diabetes')).toEqual([]);
    expect(quitar('No sé si tiene diabetes')).toEqual([]);
    expect(condiciones('No sé si tiene diabetes')).toEqual([]);
    expect(quitar('No se acuerda si es hipertenso')).toEqual([]);
    expect(quitar('Creo que no tiene asma')).toEqual([]);
  });

  it('un contraste corta la negación: afirma una y niega la otra', () => {
    const ficha = interpretarDictadoDeFicha('No tiene asma pero sí diabetes');
    expect(ficha.condiciones).toEqual(['DIABETES']);
    expect(ficha.quitar).toEqual(['RESPIRATORIA']);
  });

  it('afirmada y negada en el mismo dictado: gana la última mención', () => {
    expect(condiciones('Tiene diabetes. No, perdón, no tiene diabetes')).toEqual([]);
    expect(quitar('Tiene diabetes. No, perdón, no tiene diabetes')).toEqual(['DIABETES']);
    expect(condiciones('No tiene diabetes. Sí, tiene diabetes')).toEqual(['DIABETES']);
    expect(quitar('No tiene diabetes. Sí, tiene diabetes')).toEqual([]);
  });

  it('sin negaciones no hay lista de quitar', () => {
    expect(interpretarDictadoDeFicha('Tiene hipertensión').quitar).toBeUndefined();
  });
});
