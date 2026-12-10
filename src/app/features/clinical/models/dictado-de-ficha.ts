import { AntecedenteResponseTipoEnum } from '../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum } from '../../../api/generated/model/ficha-de-ingreso-request';
import { ZONAS_DEL_CUERPO } from './zonas-del-cuerpo';

/** Un antecedente reconocido en el dictado. */
export interface AntecedenteDictado {
  readonly tipo: AntecedenteResponseTipoEnum;
  readonly descripcion: string;
  readonly anio?: number;
  readonly zona?: string;
}

/** Lo que se entendió de un dictado de los datos declarados. Solo trae lo que se reconoció. */
export interface FichaDictada {
  readonly ocupacion?: string;
  readonly pesoKg?: number;
  readonly alturaCm?: number;
  readonly actividad?: FichaDeIngresoRequestActividadEnum;
  readonly detalle?: string;
  /**
   * Cuántas veces por semana hace la actividad (1 a 7). Solo lo trae la vía IA (`vecesPorSemana` del ítem
   * `DETALLE_ACTIVIDAD`, contrato 0.237.0), y entonces `detalle` es solo qué hace. Las reglas no lo usan:
   * dejan la frecuencia dentro de `detalle` y la separa `partirDetalle`.
   */
  readonly vecesPorSemana?: number;
  /** Códigos de `ENFERMEDADES_DE_INGRESO` que el paciente dijo tener. */
  readonly condiciones: readonly string[];
  /**
   * Códigos de `ENFERMEDADES_DE_INGRESO` que el paciente dijo NO tener («no es hipertenso»): si están
   * marcados en la ficha, se desmarcan (10/12/2026). Sin ninguno, puede faltar.
   */
  readonly quitar?: readonly string[];
  readonly antecedentes: readonly AntecedenteDictado[];
}

/**
 * Palabras con las que se nombra cada condición de la ficha, ya sin tildes y en minúscula. Son
 * raíces: "diabet" cubre diabetes y diabético.
 */
export const SINONIMOS_DE_CONDICION: Readonly<Record<string, readonly string[]>> = {
  DIABETES: ['diabet'],
  HIPERTENSION: ['hipertens', 'presion alta'],
  CARDIOPATIA: ['cardiopat', 'cardiac', 'problemas del corazon', 'problema del corazon'],
  MARCAPASOS: ['marcapaso'],
  OSTEOPOROSIS: ['osteoporo'],
  ANTICOAGULADO: ['anticoagul', 'sintrom'],
  EMBARAZO: ['embaraz'],
  CANCER: ['cancer', 'oncolog', 'tumor'],
  EPILEPSIA: ['epilep', 'convulsion'],
  RESPIRATORIA: ['asma', 'epoc', 'enfisema'],
};

/**
 * Las condiciones tipicas de la ficha (sin codigo en el backend): dichas con cualquiera de estas
 * raices, se cargan con el nombre exacto de la ficha para que aparezcan tildadas.
 */
export const TIPICAS_POR_PALABRA: readonly (readonly [string, readonly string[]])[] = [
  ['Artrosis', ['artrosis']],
  ['Artritis', ['artritis']],
  ['Hernia de disco', ['hernia']],
  ['Escoliosis', ['escoliosis']],
  ['Fibromialgia', ['fibromialgia']],
  ['Prótesis / implante', ['protesis', 'implante']],
  ['Celiaquía', ['celiac', 'celiaqu']],
  ['Depresión / ansiedad', ['depresi', 'ansiedad']],
];

/** Nivel de actividad por palabras; el primero que aparece manda. */
const NIVELES_DE_ACTIVIDAD: readonly (readonly [FichaDeIngresoRequestActividadEnum, RegExp])[] = [
  [
    FichaDeIngresoRequestActividadEnum.SEDENTARIO,
    /\bsedentari|\bnada de actividad|\bno hace actividad/,
  ],
  [FichaDeIngresoRequestActividadEnum.DEPORTISTA, /\bdeportista|\bentrena\b|\bcompite\b|\bcompeti/],
  [FichaDeIngresoRequestActividadEnum.OCASIONAL, /\bocasional|\besporadic|\bde vez en cuando/],
  [FichaDeIngresoRequestActividadEnum.REGULAR, /\bregular\b|\bregularmente|\bfrecuente/],
];

/** Tipo de antecedente por palabras de la frase; sin ninguna, el último que se nombró o Médico. */
export const TIPOS_POR_PALABRA: readonly (readonly [AntecedenteResponseTipoEnum, RegExp])[] = [
  [
    AntecedenteResponseTipoEnum.QUIRURGICO,
    /quirurgic|\bopero\b|\boperad|\boperaci|cirugi|\bintervenid/,
  ],
  [AntecedenteResponseTipoEnum.ALERGIA, /alergi|alergic/],
  [AntecedenteResponseTipoEnum.MEDICACION, /medicaci|medicament|\btoma\b|\btomando\b/],
  [
    AntecedenteResponseTipoEnum.FAMILIAR,
    /familiar|\bpadre\b|\bmadre\b|\bhermano|\bhermana|\babuel/,
  ],
  [AntecedenteResponseTipoEnum.HABITO, /\bfuma|tabaco|cigarr|alcohol|\bbebe\b/],
  [AntecedenteResponseTipoEnum.MEDICO, /\bmedic[oa]s?\b/],
];

/**
 * Lesiones y eventos que son un antecedente médico aunque no se diga "antecedentes": "tuvo una
 * fractura de muñeca", "se esguinzó el tobillo". Fuera de `TIPOS_POR_PALABRA` a propósito: ahí una
 * palabra sola es un rótulo, y "fractura" sola es un dato.
 */
const LESION =
  /\b(?:fractur|lesion|esguin|luxac|desgarr|tendin|rotura|se rompio|infarto|acv\b|bypass)/;

/** Palabras de relleno al principio de un rótulo: "algo quirúrgico", "los médicos". */
const RELLENO_DE_ROTULO = /^(?:(?:algo|los|las|de|en|antecedentes?)\s+)+/;

/**
 * Palabras que dicen qué actividad hace, para encontrarla aunque no se diga "actividad física".
 * Sin "hace" ni "realiza" sueltos: "se hace diálisis" no es una actividad.
 */
const HACE_ACTIVIDAD =
  /\b(practica|juega|camina|caminatas?|corre|entrena|gimnasio|gimnasia|futbol|natacion|nada en|bicicleta|yoga|pilates|tenis|padel|boxeo|crossfit|baila|danza|rugby|basquet|voley|hockey|running|trota|spinning|funcional|musculacion)\b/;

/** Conectores sueltos al principio de una frase dictada. */
const CONECTOR_INICIAL = /^(?:pero|y|que|tambien|ademas|entonces|bueno)\s+/i;

/** Dónde empieza cada parte del dictado. El texto de una parte llega hasta la siguiente. */
const MARCAS: readonly (readonly [Parte, RegExp])[] = [
  ['ocupacion', /\bocupacion\b|\btrabaja de\b|\btrabaja como\b/],
  ['peso', /\bpeso\b|\bpesa\b/],
  ['altura', /\baltura\b|\bestatura\b|\bmide\b/],
  // "No hace actividad física" dice el nivel (sedentario), no abre la parte de actividad.
  ['actividad', /(?<!\b(?:hace|de|realiza|ninguna)\s)\bactividad(?: fisica)?\b/],
  ['condiciones', /\btiene\b|\bcondiciones\b|\benfermedades\b|\bpatologias\b/],
  ['antecedentes', /\bantecedentes?\b/],
  ['observaciones', /\bobservaciones?\b|\bindicaciones?\b|\botras cosas\b/],
];

type Parte =
  'ocupacion' | 'peso' | 'altura' | 'actividad' | 'condiciones' | 'antecedentes' | 'observaciones';

const NEGACION = /\b(no|sin|niega|nunca|ningun|ninguna|nada|ni)\b/;

/**
 * Un contraste corta la negación: «no tiene asma pero sí diabetes» afirma la diabetes. Sin «si»
 * suelto: «no sé si tiene diabetes» no la afirma.
 */
const CONTRASTE = /\b(?:pero|sino|aunque)\b/g;

/** Una frase que habla de un familiar y no del paciente. */
const FAMILIAR =
  /\b(padre|madre|mama|papa|hermano|hermana|abuelo|abuela|hijo|hija|tio|tia|familiar|familiares)\b/;

/**
 * Una frase dudosa («no sé», «no se acuerda», «creo que…»): no alcanza para quitar una condición
 * marcada. Sin tildes, «no sé» y «no se» se escriben igual; ante la duda, no se quita nada.
 */
const DUDOSA =
  /\b(?:no se|no sabe|no recuerda|no esta segur[oa]|creo|cree|capaz|quizas?|tal vez|puede ser)\b/;

/**
 * Reparte un dictado entre los campos de los datos declarados, con reglas y sin modelo. Pensado
 * para dictar recorriendo la pantalla: "Ocupación programador. Peso 140 kilos. Altura 1,84.
 * Actividad física sedentario, camina dos veces por semana. Tiene hipertensión. Antecedentes:
 * se operó la rodilla en 2020". Lo que no reconoce, no lo inventa: la persona revisa antes de
 * cargar.
 */
export function interpretarDictadoDeFicha(dictado: string): FichaDictada {
  // "en el 20-25": el transcriptor parte los años; se juntan antes de leer.
  const original = conNumerosEnCifras(
    dictado.normalize('NFC').replace(/\b(19|20)-(\d{2})\b/g, '$1$2'),
  );
  // Mismo largo que el original (cada letra con tilde queda en una): los índices sirven para los dos.
  const plano = original.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC').toLowerCase();
  const partes = partir(original, plano);
  const actividad = partes.has('actividad')
    ? actividadDe(partes.get('actividad'), false)
    : actividadDe(antesDeAntecedentes(original, plano), true);
  // El nivel es de la actividad, se diga donde se diga ("tiene diabetes, es sedentario").
  const nivel = actividad.actividad ?? nivelEnTodo(original, plano, partes.get('observaciones'));

  const { condiciones, quitar } = condicionesDe(plano);
  return {
    ocupacion: ocupacionDe(partes.get('ocupacion')),
    pesoKg: pesoDe(plano),
    alturaCm: alturaDe(plano),
    ...actividad,
    ...(nivel ? { actividad: nivel } : {}),
    condiciones,
    ...(quitar.length > 0 ? { quitar } : {}),
    antecedentes: [
      ...antecedentesSueltosDe(fueraDeLugar(original, plano, partes)),
      ...condicionesSueltasDe(partes.get('condiciones')),
      ...antecedentesDe(partes.get('antecedentes')),
      ...observacionesDe(partes.get('observaciones')),
    ],
  };
}

/**
 * Una frase tiene un solo dueño (09/12/2026): lo que dice el nivel o la actividad ("sedentario",
 * "juega al fútbol") es de Actividad física y ningún otro campo lo toma, aunque se diga después
 * de "tiene". Antes "tiene diabetes, sedentario" cargaba además la condición "Sedentario".
 */
export function esDeActividad(plano: string): boolean {
  return nivelDe(plano) !== undefined || HACE_ACTIVIDAD.test(plano);
}

/** El nivel que dice una frase, salvo negado antes de la palabra ("no es sedentario"). */
function nivelDe(plano: string): FichaDeIngresoRequestActividadEnum | undefined {
  for (const [nivel, palabras] of NIVELES_DE_ACTIVIDAD) {
    const hallado = palabras.exec(plano);
    if (hallado && !NEGACION.test(plano.slice(0, hallado.index))) {
      return nivel;
    }
  }
  return undefined;
}

/** El primer nivel dicho en cualquier frase, sin contar las observaciones (texto libre). */
function nivelEnTodo(
  original: string,
  plano: string,
  observaciones: Tramo | undefined,
): FichaDeIngresoRequestActividadEnum | undefined {
  const hasta = observaciones ? plano.length - observaciones.plano.length : plano.length;
  const tramo = { original: original.slice(0, hasta), plano: plano.slice(0, hasta) };
  for (const frase of frases(tramo)) {
    const nivel = nivelDe(frase.plano);
    if (nivel) {
      return nivel;
    }
  }
  return undefined;
}

/** El tipo de antecedente que una frase dice por sí sola, o nada si no lo dice. */
function tipoPropio(plano: string): AntecedenteResponseTipoEnum | undefined {
  return (
    TIPOS_POR_PALABRA.find(([, palabras]) => palabras.test(plano))?.[0] ??
    (LESION.test(plano) ? AntecedenteResponseTipoEnum.MEDICO : undefined)
  );
}

/**
 * Las frases dichas fuera de una parte que las reciba: antes de la primera marca ("alérgico a la
 * penicilina" a secas) o después del dato de ocupación, peso o altura ("peso 70 kilos, toma
 * enalapril"). Ahí sólo se busca lo que es un antecedente por sí mismo.
 */
function fueraDeLugar(original: string, plano: string, partes: Map<Parte, Tramo>): Tramo[] {
  const primera = Math.min(...MARCAS.map(([, marca]) => marca.exec(plano)?.index ?? plano.length));
  const sueltas = frases({ original: original.slice(0, primera), plano: plano.slice(0, primera) });
  for (const parte of ['ocupacion', 'peso', 'altura'] as const) {
    const tramo = partes.get(parte);
    if (tramo) {
      sueltas.push(...frases(tramo).slice(1));
    }
  }
  // En la actividad cualquier frase puede ser un antecedente: la actividad no se queda con ella.
  const actividad = partes.get('actividad');
  if (actividad) {
    sueltas.push(...frases(actividad));
  }
  return sueltas;
}

/**
 * Antecedentes dichos sin decir "antecedentes" (09/12/2026): antes "alérgico a la penicilina" solo
 * daba "no encontré datos". Sólo cuenta la frase que dice su tipo; lo negado, lo de la actividad y
 * las condiciones de la lista quedan para sus campos.
 */
function antecedentesSueltosDe(sueltas: readonly Tramo[]): AntecedenteDictado[] {
  const conocidas = Object.values(SINONIMOS_DE_CONDICION).flat();
  const resultado: AntecedenteDictado[] = [];
  for (const f of sueltas) {
    // Una condición típica de la ficha ("hernia de disco") va con su nombre, para que quede tildada.
    const tipica = TIPICAS_POR_PALABRA.find(([, raices]) =>
      raices.some((r) => f.plano.includes(r)),
    );
    if (tipica && !NEGACION.test(f.plano)) {
      resultado.push({ tipo: AntecedenteResponseTipoEnum.MEDICO, descripcion: tipica[0] });
      continue;
    }
    const tipo = tipoPropio(f.plano);
    if (
      !tipo ||
      NEGACION.test(f.plano) ||
      nivelDe(f.plano) ||
      conocidas.some((raiz) => f.plano.includes(raiz))
    ) {
      continue;
    }
    resultado.push(armarAntecedente(f, tipo));
  }
  return resultado;
}

/**
 * Lo nombrado después de "tiene" que no está en la lista de la ficha ("TDAH", "celiaquía"): va
 * como antecedente médico. Un hábito o una medicación ("fuma", "toma enalapril") va con su tipo.
 * Se saltean lo negado, lo de la actividad, lo ya conocido y, sin tipo, lo que trae números
 * ("40 años") o es una frase larga.
 */
function condicionesSueltasDe(tramo: Tramo | undefined): AntecedenteDictado[] {
  if (!tramo) {
    return [];
  }
  const conocidas = Object.values(SINONIMOS_DE_CONDICION).flat();
  const resultado: AntecedenteDictado[] = [];
  for (const f of frases(tramo)) {
    const tipo = tipoPropio(f.plano);
    if (
      NEGACION.test(f.plano) ||
      nivelDe(f.plano) ||
      (!tipo && esDeActividad(f.plano)) ||
      conocidas.some((raiz) => f.plano.includes(raiz))
    ) {
      continue;
    }
    if (tipo) {
      resultado.push(armarAntecedente(f, tipo));
      continue;
    }
    if (/\d/.test(f.plano) || f.plano.split(/\s+/).length > 4) {
      continue;
    }
    resultado.push({
      tipo: AntecedenteResponseTipoEnum.MEDICO,
      descripcion:
        TIPICAS_POR_PALABRA.find(([, raices]) => raices.some((r) => f.plano.includes(r)))?.[0] ??
        capitalizar(f.original.replace(CONECTOR_INICIAL, '')),
    });
  }
  return resultado;
}

/** Lo dicho después de "observaciones" o "indicaciones", entero, como un antecedente "Otro". */
function observacionesDe(tramo: Tramo | undefined): AntecedenteDictado[] {
  if (!tramo) {
    return [];
  }
  const texto = tramo.original.replace(/^[\s.,;:]+|[\s.,;:]+$/g, '');
  const plano = tramo.plano.replace(/^[\s.,;:]+/, '');
  if (!texto || /^(no|ninguna|nada)\b/.test(plano)) {
    return [];
  }
  return [
    { tipo: AntecedenteResponseTipoEnum.OTRO, descripcion: capitalizar(texto).slice(0, 1000) },
  ];
}

interface Tramo {
  readonly original: string;
  readonly plano: string;
}

/** Corta el dictado en partes desde cada marca hasta la siguiente, sin la palabra de la marca. */
function partir(original: string, plano: string): Map<Parte, Tramo> {
  const inicios: { parte: Parte; desde: number; cuerpo: number }[] = [];
  for (const [parte, marca] of MARCAS) {
    const hallada = marca.exec(plano);
    if (hallada) {
      inicios.push({ parte, desde: hallada.index, cuerpo: hallada.index + hallada[0].length });
    }
  }
  inicios.sort((a, b) => a.desde - b.desde);
  const partes = new Map<Parte, Tramo>();
  inicios.forEach((inicio, i) => {
    const hasta = i + 1 < inicios.length ? inicios[i + 1].desde : plano.length;
    partes.set(inicio.parte, {
      original: original.slice(inicio.cuerpo, hasta),
      plano: plano.slice(inicio.cuerpo, hasta),
    });
  });
  return partes;
}

/** Frases de un tramo: corta en puntos, comas, punto y coma e "y". */
function frases(tramo: Tramo): Tramo[] {
  const cortes = /[.,;:]|\s+y\s+/g;
  const resultado: Tramo[] = [];
  let desde = 0;
  for (const corte of tramo.plano.matchAll(cortes)) {
    resultado.push(recortar(tramo, desde, corte.index));
    desde = corte.index + corte[0].length;
  }
  resultado.push(recortar(tramo, desde, tramo.plano.length));
  return resultado.filter((f) => f.plano !== '');
}

function recortar(tramo: Tramo, desde: number, hasta: number): Tramo {
  const original = tramo.original.slice(desde, hasta);
  const plano = tramo.plano.slice(desde, hasta);
  const izquierda = plano.length - plano.trimStart().length;
  const derecha = plano.trimEnd().length;
  return { original: original.slice(izquierda, derecha), plano: plano.slice(izquierda, derecha) };
}

function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function numero(texto: string): number {
  return Number(texto.replace(',', '.'));
}

function ocupacionDe(tramo: Tramo | undefined): string | undefined {
  const primera = tramo ? frases(tramo)[0] : undefined;
  if (!primera) {
    return undefined;
  }
  const limpia = primera.original.replace(/^(es|de|como)\s+/i, '').trim();
  return limpia ? capitalizar(limpia).slice(0, 80) : undefined;
}

function pesoDe(plano: string): number | undefined {
  const hallado = /\b(?:peso|pesa)\b[^\d]{0,12}(\d{1,3}(?:[.,]\d)?)/.exec(plano);
  if (!hallado) {
    return undefined;
  }
  const peso = numero(hallado[1]);
  return peso >= 1 && peso <= 400 ? peso : undefined;
}

function alturaDe(plano: string): number | undefined {
  const hallado =
    /\b(?:altura|estatura|mide)\b[^\d]{0,12}(\d{1,3}(?:[.,]\d{1,2})?)(?:\s*(?:m|metros?)?\s*(?:con\s*)?(\d{1,2})\b)?/.exec(
      plano,
    );
  if (!hallado) {
    return undefined;
  }
  let valor = numero(hallado[1]);
  // "1,84" o "1 metro 84" en metros; "184" ya viene en centímetros.
  if (valor < 3) {
    valor =
      hallado[2] && Number.isInteger(valor)
        ? valor * 100 + Number(hallado[2])
        : Math.round(valor * 100);
  }
  return valor >= 30 && valor <= 250 ? valor : undefined;
}

/** Todo lo dicho antes de "antecedentes": ahí se busca la actividad cuando no se la nombró. */
function antesDeAntecedentes(original: string, plano: string): Tramo {
  const hasta = /\bantecedentes?\b/.exec(plano)?.index ?? plano.length;
  return { original: original.slice(0, hasta), plano: plano.slice(0, hasta) };
}

/**
 * Nivel y detalle de la actividad. Con `suelta` el tramo es todo el dictado sin la parte de
 * antecedentes: solo cuentan las frases que dicen qué hace ("juega al fútbol dos veces por semana").
 */
function actividadDe(
  tramo: Tramo | undefined,
  suelta: boolean,
): Pick<FichaDictada, 'actividad' | 'detalle'> {
  if (!tramo) {
    return {};
  }
  let actividad: FichaDeIngresoRequestActividadEnum | undefined;
  const resto: string[] = [];
  for (const frase of frases(tramo)) {
    const nivel = nivelDe(frase.plano);
    if (nivel || NIVELES_DE_ACTIVIDAD.some(([, palabras]) => palabras.test(frase.plano))) {
      actividad ??= nivel;
      continue;
    }
    // Un antecedente dicho después de la actividad ("…, alérgico a la penicilina") es de antecedentes.
    if (
      /^fisica$/.test(frase.plano) ||
      tipoPropio(frase.plano) ||
      (suelta && !HACE_ACTIVIDAD.test(frase.plano))
    ) {
      continue;
    }
    resto.push(frase.original.replace(CONECTOR_INICIAL, ''));
  }
  const detalle = resto.join(', ').trim();
  return {
    ...(actividad ? { actividad } : {}),
    ...(detalle ? { detalle: capitalizar(detalle).slice(0, 120) } : {}),
  };
}

/**
 * Qué dice una frase de una condición: que la tiene, que no la tiene, o nada que sirva (habla de un
 * familiar, o duda). Negada es con el negador antes de la palabra y sin un contraste en el medio
 * («no tiene asma pero sí diabetes»), o con un «no» suelto después («hipertensión no»).
 */
function menciones(frase: string, raices: readonly string[]): ('tiene' | 'no-tiene' | 'duda')[] {
  const resultado: ('tiene' | 'no-tiene' | 'duda')[] = [];
  for (const raiz of raices) {
    const donde = frase.indexOf(raiz);
    if (donde < 0) {
      continue;
    }
    const antes = frase.slice(0, donde);
    const cortes = [...antes.matchAll(CONTRASTE)];
    const desde = cortes.length > 0 ? cortes[cortes.length - 1].index : 0;
    const despues = frase.slice(donde);
    const negada =
      NEGACION.test(antes.slice(desde)) ||
      /^\S*\s+(?:no|tampoco)(?:\s+(?:tiene|es|tuvo))?$/.test(despues);
    if (!negada) {
      resultado.push('tiene');
    } else if (FAMILIAR.test(frase) || DUDOSA.test(frase)) {
      resultado.push('duda');
    } else {
      resultado.push('no-tiene');
    }
  }
  return resultado;
}

/**
 * Las condiciones nombradas en cualquier parte del dictado: las que tiene y las que dijo no tener
 * («no es hipertenso», «niega diabetes», «ni asma»), para desmarcarlas. Si se la nombra más de una
 * vez, gana la última mención; lo negado con un familiar o con dudas («no sé si tiene…») no cuenta.
 */
function condicionesDe(plano: string): { condiciones: string[]; quitar: string[] } {
  const frasesPlanas = frases({ original: plano, plano }).map((f) => f.plano);
  const condiciones: string[] = [];
  const quitar: string[] = [];
  for (const [codigo, raices] of Object.entries(SINONIMOS_DE_CONDICION)) {
    let ultima: 'tiene' | 'no-tiene' | undefined;
    for (const frase of frasesPlanas) {
      for (const mencion of menciones(frase, raices)) {
        if (mencion !== 'duda') {
          ultima = mencion;
        }
      }
    }
    if (ultima === 'tiene') {
      condiciones.push(codigo);
    } else if (ultima === 'no-tiene') {
      quitar.push(codigo);
    }
  }
  return { condiciones, quitar };
}

/**
 * Las frases del dictado (sin tildes, en minúscula) donde aparece alguna de las palabras de una condición,
 * con la negación o el familiar que haya dentro de cada una: para decidir si lo que leyeron las reglas
 * es del paciente.
 */
export function frasesDeCondicion(dictado: string, codigo: string): string[] {
  const plano = dictado
    .normalize('NFC')
    .replace(/\b(19|20)-(\d{2})\b/g, '$1$2')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
  const raices = SINONIMOS_DE_CONDICION[codigo] ?? [];
  return frases({ original: plano, plano })
    .map((f) => f.plano)
    .filter((frase) => raices.some((raiz) => frase.includes(raiz)));
}

/** Si una frase (ya sin tildes) niega algo o habla de un familiar y no del paciente. */
export function negadaOFamiliar(frase: string): boolean {
  return /\b(no|nunca|niega|sin|ni|ningun|ninguna|nada)\b/.test(frase) || FAMILIAR.test(frase);
}

function antecedentesDe(tramo: Tramo | undefined): AntecedenteDictado[] {
  if (!tramo) {
    return [];
  }
  const antecedentes: AntecedenteDictado[] = [];
  let tipoNombrado: AntecedenteResponseTipoEnum | undefined;
  for (const frase of frases(tramo)) {
    // Lo negado no es un dato; el nivel de actividad ("antecedentes: sedentario") es de su campo.
    if (NEGACION.test(frase.plano) || nivelDe(frase.plano)) {
      continue;
    }
    const tipo = TIPOS_POR_PALABRA.find(([, palabras]) => palabras.test(frase.plano))?.[0];
    // "Médicos", "algo quirúrgico": un rótulo que dice de qué tipo es lo que sigue, no un dato.
    // Es rótulo sólo si todas sus palabras dicen el tipo: "toma enalapril" ya es un dato.
    const palabras = frase.plano.replace(RELLENO_DE_ROTULO, '').split(/\s+/);
    if (
      tipo &&
      palabras.length <= 2 &&
      palabras.every(
        (p) =>
          /^(habitual|actual|cronica)$/.test(p) || TIPOS_POR_PALABRA.some(([, r]) => r.test(p)),
      )
    ) {
      tipoNombrado = tipo;
      continue;
    }
    // Una condición de la ficha ya se carga con su tilde.
    if (
      Object.values(SINONIMOS_DE_CONDICION).some((r) =>
        r.some((raiz) => frase.plano.includes(raiz)),
      )
    ) {
      continue;
    }
    const tipoFinal = tipo ?? tipoNombrado ?? AntecedenteResponseTipoEnum.MEDICO;
    antecedentes.push(armarAntecedente(frase, tipoFinal));
  }
  return antecedentes;
}

function armarAntecedente(frase: Tramo, tipo: AntecedenteResponseTipoEnum): AntecedenteDictado {
  const texto = frase.original.replace(CONECTOR_INICIAL, '');
  if (tipo !== AntecedenteResponseTipoEnum.QUIRURGICO) {
    return { tipo, descripcion: capitalizar(texto).slice(0, 1000) };
  }
  const anioHallado = /\b(19\d{2}|20\d{2})\b/.exec(frase.plano);
  const anio = anioHallado ? Number(anioHallado[1]) : undefined;
  const zona = ZONAS_DEL_CUERPO.find((z) =>
    frase.plano.includes(z.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()),
  );
  let descripcion = texto.replace(/\s*(en\s+(el\s+)?(año\s+)?)?\b(19|20)\d{2}\b/i, '').trim();
  // "La mano derecha" a secas, dicho después de "quirúrgicos": se lee como la operación.
  if (descripcion && !TIPOS_POR_PALABRA[0][1].test(sinTildes(descripcion))) {
    descripcion = `Operación de ${descripcion.charAt(0).toLowerCase()}${descripcion.slice(1)}`;
  }
  return {
    tipo,
    descripcion: capitalizar(descripcion || texto).slice(0, 1000),
    ...(anio && anio <= new Date().getFullYear() ? { anio } : {}),
    ...(zona ? { zona } : {}),
  };
}

const UNIDAD = 'uno|una|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve';
const ESPECIAL =
  'diez|once|doce|trece|catorce|quince|dieci(?:s[eé]is|siete|ocho|nueve)|veinte|' +
  'veinti(?:uno|una|ún|un|d[oó]s|tr[eé]s|cuatro|cinco|s[eé]is|siete|ocho|nueve)';
const DECENA = 'treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa';
const CENTENA = 'cien|ciento|doscientos|trescientos|cuatrocientos';
const MENOR_QUE_CIEN = `(?:${ESPECIAL}|(?:${DECENA})(?:\\s+y\\s+(?:${UNIDAD}))?|${UNIDAD})`;
const NUMERO_EN_LETRAS = new RegExp(
  `(?<!\\p{L})(?:(?:${CENTENA})(?:\\s+${MENOR_QUE_CIEN})?|${MENOR_QUE_CIEN})(?!\\p{L})`,
  'giu',
);
const VALOR_DE_PALABRA: Readonly<Record<string, number>> = {
  uno: 1,
  una: 1,
  un: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  dieciseis: 16,
  diecisiete: 17,
  dieciocho: 18,
  diecinueve: 19,
  veinte: 20,
  veintiuno: 21,
  veintiuna: 21,
  veintiun: 21,
  veintidos: 22,
  veintitres: 23,
  veinticuatro: 24,
  veinticinco: 25,
  veintiseis: 26,
  veintisiete: 27,
  veintiocho: 28,
  veintinueve: 29,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
  cien: 100,
  ciento: 100,
  doscientos: 200,
  trescientos: 300,
  cuatrocientos: 400,
};

/**
 * Whisper escribe en letras los números chicos y a veces también los grandes ("pesa setenta y
 * dos kilos", "dos veces por semana", "un metro setenta"): se pasan a cifras antes de leer. Un
 * "un" o "una" suelto queda como está ("tiene una hernia"), salvo en "una vez" y en la altura.
 */
export function conNumerosEnCifras(texto: string): string {
  const convertido = texto.replace(NUMERO_EN_LETRAS, (hallado) => {
    const palabras = sinTildes(hallado)
      .split(/\s+/)
      .filter((p) => p !== 'y');
    if (palabras.length === 1 && /^(un|una|uno)$/.test(palabras[0])) {
      return hallado;
    }
    return String(palabras.reduce((suma, p) => suma + (VALOR_DE_PALABRA[p] ?? 0), 0));
  });
  return convertido
    .replace(/(?<!\p{L})una\s+vez(?!\p{L})/giu, '1 vez')
    .replace(
      /(?<=(?:altura|estatura|mide)(?!\p{L})[^\d]{0,12})(?<!\p{L})(?:un|uno)(?=(?:\s+metros?)?\s+(?:con\s+)?\d)/giu,
      '1',
    );
}

function sinTildes(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Si el dictado no dejó ningún dato que cargar. */
export function nadaReconocido(ficha: FichaDictada): boolean {
  return (
    !ficha.ocupacion &&
    ficha.pesoKg === undefined &&
    ficha.alturaCm === undefined &&
    !ficha.actividad &&
    !ficha.detalle &&
    ficha.condiciones.length === 0 &&
    ficha.antecedentes.length === 0
  );
}

/** "Ocupación, peso, altura, actividad, 2 condiciones y 1 antecedente": para el aviso. */
export function resumirDictado(ficha: FichaDictada): string {
  const partes = [
    ficha.ocupacion ? 'ocupación' : null,
    ficha.pesoKg !== undefined ? 'peso' : null,
    ficha.alturaCm !== undefined ? 'altura' : null,
    ficha.actividad || ficha.detalle ? 'actividad' : null,
    contar(ficha.condiciones.length, 'condición', 'condiciones'),
    contar(ficha.antecedentes.length, 'antecedente', 'antecedentes'),
  ].filter((parte): parte is string => parte !== null);
  const texto =
    partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}` : (partes[0] ?? '');
  return capitalizar(texto);
}

function contar(cantidad: number, singular: string, plural: string): string | null {
  return cantidad === 0 ? null : `${cantidad} ${cantidad === 1 ? singular : plural}`;
}
