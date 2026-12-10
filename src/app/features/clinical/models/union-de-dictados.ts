import { AntecedenteResponseTipoEnum as Tipo } from '../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum as Actividad } from '../../../api/generated/model/ficha-de-ingreso-request';
import {
  ItemDeFichaDictada,
  ItemDeFichaDictadaCampoEnum,
  ItemDeFichaDictadaOrigenEnum,
  ItemDeFichaDictadaTipoEnum,
} from '../../../api/generated/model/item-de-ficha-dictada';
import {
  AntecedenteDictado,
  FichaDictada,
  SINONIMOS_DE_CONDICION,
  frasesDeCondicion,
  negadaOFamiliar,
} from './dictado-de-ficha';

/**
 * Un ítem de la respuesta de `POST .../dictado/fichas` (el del cliente generado). Los campos con
 * enumeración se aceptan también como texto literal, para que las pruebas escriban `'PESO'`.
 */
export type ItemDeFichaIa = Omit<ItemDeFichaDictada, 'campo' | 'origen' | 'tipo'> & {
  readonly campo: `${ItemDeFichaDictadaCampoEnum}`;
  readonly origen: `${ItemDeFichaDictadaOrigenEnum}`;
  /** Solo en `ANTECEDENTE`. */
  readonly tipo?: `${ItemDeFichaDictadaTipoEnum}`;
};

/** Lo que entendió el modelo, ya con la forma de lo que entienden las reglas. */
export interface FichaDeIa {
  readonly ficha: FichaDictada;
  /** Textos de Observaciones, tal cual los devolvió la API (incluye `SIN_UBICAR` y `NEGADO`). */
  readonly observaciones: readonly string[];
  /** Las citas textuales de los ítems del modelo: lo que tomó del dictado para cada dato. */
  readonly citas?: readonly string[];
  /**
   * Cada vez que el modelo nombró una condición con código, afirmada o negada, con su cita: si el mismo
   * dictado la afirma y la niega, decide cuál se dijo último.
   */
  readonly menciones?: readonly MencionDeCondicion[];
}

/** Una condición con código que nombró el modelo: la tiene o dijo no tenerla (`NEGADO`). */
export interface MencionDeCondicion {
  readonly codigo: string;
  readonly cita?: string;
  readonly niega: boolean;
}

export type CampoEnDuda =
  'ocupacion' | 'peso' | 'altura' | 'actividad' | 'detalle' | 'condicion' | 'antecedente';

export type ValorEnDuda = string | number | AntecedenteDictado;

/**
 * Algo que solo encontraron las reglas (`valor`) y que no se escribe en la ficha hasta que se acepta. Cuando
 * el modelo y las reglas dicen distinto en un campo, gana el modelo y no hay duda.
 */
export interface DudaDeDictado {
  /** Estable: la de los chips y resaltados (`ocupacion`, `peso`, `altura`, `actividad`, `detalle`) o un id derivado. */
  readonly clave: string;
  readonly campo: CampoEnDuda;
  /** Frase legible con mayúscula inicial: «Peso: 82 kg». */
  readonly texto: string;
  readonly valor?: ValorEnDuda;
  readonly origen?: 'reglas';
}

export interface ResultadoDeUnion {
  /** Lo que se carga ya, como un dictado de reglas. */
  readonly directo: FichaDictada;
  readonly porConfirmar: readonly DudaDeDictado[];
  /** Texto para Observaciones: solo de la IA cuando respondió, vacío en la caída. */
  readonly observaciones: readonly string[];
  /**
   * Códigos de condición que el paciente dijo NO tener: la pantalla desmarca los que estén marcados,
   * sin preguntar, y no hace nada con los demás. Con la IA salen solo del modelo; en la caída, de las reglas.
   */
  readonly quitar: readonly string[];
  readonly via: 'ia' | 'reglas';
}

/** Nombres de las diez condiciones con código de la ficha (`ENFERMEDADES_DE_INGRESO`), para los textos. */
const NOMBRE_DE_CONDICION: Readonly<Record<string, string>> = {
  DIABETES: 'Diabetes',
  HIPERTENSION: 'Hipertensión',
  CARDIOPATIA: 'Cardiopatía',
  MARCAPASOS: 'Marcapasos',
  OSTEOPOROSIS: 'Osteoporosis',
  ANTICOAGULADO: 'Anticoagulado',
  EMBARAZO: 'Embarazo',
  CANCER: 'Cáncer',
  EPILEPSIA: 'Epilepsia',
  RESPIRATORIA: 'Asma / EPOC',
};

const NOMBRE_DE_ACTIVIDAD: Readonly<Record<Actividad, string>> = {
  [Actividad.SEDENTARIO]: 'Sedentario',
  [Actividad.OCASIONAL]: 'Ocasional',
  [Actividad.REGULAR]: 'Regular',
  [Actividad.DEPORTISTA]: 'Deportista',
};

/** Sin tildes, en minúscula y con espacios simples: la comparación de textos de todo el módulo. */
function normalizar(texto: string | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Palabras que no dicen nada del dato: se ignoran al comparar dos textos. */
const VACIAS = new Set([
  'para',
  'tiene',
  'toma',
  'alergico',
  'alergica',
  'operado',
  'operada',
  'antecedente',
  'antecedentes',
]);

const NUMEROS_EN_LETRAS: Readonly<Record<string, string>> = {
  un: '1',
  uno: '1',
  una: '1',
  dos: '2',
  tres: '3',
  cuatro: '4',
  cinco: '5',
  seis: '6',
  siete: '7',
  ocho: '8',
  nueve: '9',
  diez: '10',
};

/**
 * Las raíces de 5 letras de las palabras con contenido de un texto (como `ControlDelDictado` de la API):
 * las de 4 letras o más que no son vacías, más los números, que se llevan a cifras («dos» ↔ «2»).
 */
function raices(texto: string): Set<string> {
  const resultado = new Set<string>();
  for (const palabra of normalizar(texto).split(/[^a-z0-9]+/)) {
    const numero = NUMEROS_EN_LETRAS[palabra] ?? (/^\d+$/.test(palabra) ? palabra : undefined);
    if (numero) {
      resultado.add(numero);
    } else if (palabra.length >= 4 && !VACIAS.has(palabra)) {
      resultado.add(palabra.slice(0, 5));
    }
  }
  return resultado;
}

/**
 * Si dos textos dicen lo mismo aunque el modelo y las reglas los copien distinto («penicilina» y «alérgico a
 * la penicilina»): uno contiene al otro, o las raíces del más corto están cubiertas por el otro en más de la
 * mitad. «Más de» y no «al menos»: «fractura de muñeca» y «fractura de tobillo» comparten una de dos y no
 * son el mismo dato.
 */
export function mismoDato(a: string, b: string): boolean {
  const na = normalizar(a);
  const nb = normalizar(b);
  if (na === '' || nb === '') {
    return false;
  }
  if (na === nb || na.includes(nb) || nb.includes(na)) {
    return true;
  }
  const ra = raices(a);
  const rb = raices(b);
  const [corto, largo] = ra.size <= rb.size ? [ra, rb] : [rb, ra];
  if (corto.size === 0) {
    return false;
  }
  const cubiertas = [...corto].filter((r) => largo.has(r)).length;
  return cubiertas / corto.size > 0.5;
}

/**
 * Si dos antecedentes son el mismo dato. Tienen que ser del mismo tipo, y con zonas distintas (las dos presentes)
 * nunca lo son: «fractura de muñeca» y «fractura de tobillo». Después alcanza con cualquiera de: que los textos
 * se cubran (`mismoDato`), la misma zona, el mismo año con alguna raíz en común, o que el texto de uno nombre la
 * zona del otro («rodilla» en «se operó la rodilla»).
 */
export function mismoAntecedente(a: AntecedenteDictado, b: AntecedenteDictado): boolean {
  if (a.tipo !== b.tipo) {
    return false;
  }
  const zonaA = normalizar(a.zona);
  const zonaB = normalizar(b.zona);
  if (zonaA !== '' && zonaB !== '') {
    return zonaA === zonaB;
  }
  if (mismoDato(a.descripcion, b.descripcion)) {
    return true;
  }
  if (a.anio !== undefined && a.anio === b.anio) {
    const rb = raices(b.descripcion);
    if ([...raices(a.descripcion)].some((r) => rb.has(r))) {
      return true;
    }
  }
  const textoA = normalizar(a.descripcion);
  const textoB = normalizar(b.descripcion);
  return (zonaB !== '' && textoA.includes(zonaB)) || (zonaA !== '' && textoB.includes(zonaA));
}

function numero(texto: string): number | undefined {
  const n = Number(texto.trim().replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
}

/** Peso entre 1 y 400 kg; fuera de rango o ilegible, nada. */
function pesoDe(valor: string): number | undefined {
  const peso = numero(valor);
  return peso !== undefined && peso >= 1 && peso <= 400 ? peso : undefined;
}

/** Altura en cm entre 30 y 250; un valor menor a 3 se lee en metros («1,84»). */
function alturaDe(valor: string): number | undefined {
  let altura = numero(valor);
  if (altura !== undefined && altura < 3) {
    altura = Math.round(altura * 100);
  }
  return altura !== undefined && altura >= 30 && altura <= 250 ? altura : undefined;
}

function actividadDe(valor: string): Actividad | undefined {
  const buscada = valor.trim().toUpperCase();
  return Object.values(Actividad).find((a) => a === buscada);
}

/** Veces por semana entre 1 y 7, enteras; fuera de rango o sin dato, nada (la API ya las valida). */
function vecesDe(valor: number | undefined): number | undefined {
  return valor !== undefined && Number.isInteger(valor) && valor >= 1 && valor <= 7
    ? valor
    : undefined;
}

function texto(valor: string): string | undefined {
  const limpio = valor.trim();
  return limpio === '' ? undefined : limpio;
}

/**
 * Pasa los ítems de la API a la forma de lo que entienden las reglas. Una condición típica (por nombre,
 * sin código) y «otra condición» van como antecedente médico sin código, igual que las reglas; las
 * observaciones, de cualquier origen, quedan aparte y tal cual. Lo que no se puede leer se descarta.
 */
export function fichaDesdeIa(items: readonly ItemDeFichaIa[]): FichaDeIa {
  let ocupacion: string | undefined;
  let pesoKg: number | undefined;
  let alturaCm: number | undefined;
  let actividad: Actividad | undefined;
  let detalle: string | undefined;
  let vecesPorSemana: number | undefined;
  const condiciones: string[] = [];
  const quitar: string[] = [];
  const menciones: MencionDeCondicion[] = [];
  const antecedentes: AntecedenteDictado[] = [];
  const observaciones: string[] = [];
  const citas: string[] = [];

  for (const item of items) {
    if (item.cita && texto(item.cita)) {
      citas.push(item.cita);
    }
    switch (item.campo) {
      case 'OCUPACION':
        ocupacion ??= texto(item.valor);
        break;
      case 'PESO':
        pesoKg ??= pesoDe(item.valor);
        break;
      case 'ALTURA':
        alturaCm ??= alturaDe(item.valor);
        break;
      case 'ACTIVIDAD':
        actividad ??= actividadDe(item.valor);
        break;
      case 'DETALLE_ACTIVIDAD':
        // Las veces van aparte y van con el primer detalle: `valor` es solo qué hace («sale a caminar»).
        if (detalle === undefined) {
          detalle = texto(item.valor);
          vecesPorSemana = detalle !== undefined ? vecesDe(item.vecesPorSemana) : undefined;
        }
        break;
      case 'CONDICION': {
        const codigo = item.valor.trim();
        const conCodigo = codigo in NOMBRE_DE_CONDICION;
        // Negada («no es hipertenso»): no se carga ni va a Observaciones; es una condición a quitar.
        if (item.origen === 'NEGADO') {
          if (conCodigo) {
            quitar.push(codigo);
            menciones.push({ codigo, cita: item.cita, niega: true });
          }
          break;
        }
        if (conCodigo) {
          condiciones.push(codigo);
          menciones.push({ codigo, cita: item.cita, niega: false });
        } else if (texto(codigo)) {
          antecedentes.push({ tipo: Tipo.MEDICO, descripcion: codigo });
        }
        break;
      }
      case 'OTRA_CONDICION':
        if (texto(item.valor)) {
          antecedentes.push({ tipo: Tipo.MEDICO, descripcion: item.valor.trim() });
        }
        break;
      case 'ANTECEDENTE': {
        const descripcion = texto(item.valor);
        if (!descripcion) {
          break;
        }
        // Un antecedente «Otro» es lo que las reglas llaman observación: va con las observaciones.
        if (item.tipo === undefined || item.tipo === Tipo.OTRO) {
          observaciones.push(item.valor);
          break;
        }
        antecedentes.push({
          tipo: item.tipo as Tipo,
          descripcion,
          ...(item.anio !== undefined ? { anio: item.anio } : {}),
          ...(item.zona ? { zona: item.zona } : {}),
        });
        break;
      }
      case 'OBSERVACION':
        if (texto(item.valor)) {
          observaciones.push(item.valor);
        }
        break;
    }
  }

  return {
    ficha: {
      ...(ocupacion ? { ocupacion } : {}),
      ...(pesoKg !== undefined ? { pesoKg } : {}),
      ...(alturaCm !== undefined ? { alturaCm } : {}),
      ...(actividad ? { actividad } : {}),
      ...(detalle ? { detalle } : {}),
      ...(vecesPorSemana !== undefined ? { vecesPorSemana } : {}),
      condiciones: [...new Set(condiciones)],
      ...(quitar.length > 0 ? { quitar: [...new Set(quitar)] } : {}),
      antecedentes,
    },
    observaciones,
    citas,
    menciones,
  };
}

/** Dónde aparece un texto (ya normalizado) dentro de otro: cada aparición como `[desde, hasta)`. */
function apariciones(texto: string, buscado: string): [number, number][] {
  const resultado: [number, number][] = [];
  if (buscado === '') {
    return resultado;
  }
  for (let i = texto.indexOf(buscado); i >= 0; i = texto.indexOf(buscado, i + 1)) {
    resultado.push([i, i + buscado.length]);
  }
  return resultado;
}

/**
 * Si una condición que el modelo afirmó y negó en el mismo dictado se dijo último afirmada o negada: por
 * la posición de sus citas en el dictado. Una aparición dentro de la cita más larga de otra mención no
 * cuenta («tiene diabetes» dentro de «no tiene diabetes»). Sin el dictado, sin cita o con una cita que no
 * se encuentra, no se puede saber.
 */
function ultimaMencion(
  codigo: string,
  menciones: readonly MencionDeCondicion[],
  dictado: string | undefined,
): 'tiene' | 'no-tiene' | undefined {
  if (dictado === undefined) {
    return undefined;
  }
  const texto = normalizar(dictado);
  const propias = menciones
    .filter((m) => m.codigo === codigo)
    .map((m) => ({ niega: m.niega, donde: apariciones(texto, normalizar(m.cita)) }));
  let ultima: { desde: number; niega: boolean } | undefined;
  let empate = false;
  for (const [i, m] of propias.entries()) {
    const sueltas = m.donde.filter(
      ([desde, hasta]) =>
        !propias.some(
          (otra, j) =>
            j !== i &&
            otra.donde.some(([d, h]) => d <= desde && hasta <= h && h - d > hasta - desde),
        ),
    );
    const desde = sueltas.at(-1)?.[0];
    if (desde === undefined) {
      return undefined;
    }
    if (ultima === undefined || desde > ultima.desde) {
      ultima = { desde, niega: m.niega };
      empate = false;
    } else if (desde === ultima.desde && m.niega !== ultima.niega) {
      empate = true;
    }
  }
  if (ultima === undefined || empate) {
    return undefined;
  }
  return ultima.niega ? 'no-tiene' : 'tiene';
}

/**
 * Si la condición que leyeron las reglas es del paciente: ninguna de las frases del dictado donde se la nombra
 * niega o habla de un familiar. Sin el texto del dictado no se puede saber y se da por buena.
 */
function esDelPaciente(codigo: string, dictado: string | undefined): boolean {
  if (dictado === undefined) {
    return true;
  }
  return !frasesDeCondicion(dictado, codigo).some(negadaOFamiliar);
}

/**
 * Si algún antecedente del modelo (que no sea familiar) ya nombra la condición con sus palabras. «Anticoagulado»
 * solo cuenta si el modelo dice «anticoagulado»: tomar sintrom lo sugiere y es una duda que vale.
 */
function yaNombrada(codigo: string, antecedentes: readonly string[]): boolean {
  const raices =
    codigo === 'ANTICOAGULADO' ? ['anticoagul'] : (SINONIMOS_DE_CONDICION[codigo] ?? []);
  return antecedentes.some((texto) => raices.some((raiz) => texto.includes(raiz)));
}

/**
 * Une lo que entendieron las reglas con lo que devolvió el modelo (plan, «Doble vía en el front»). Cuando el
 * modelo respondió, lo suyo ya pasó el control de citas del backend y lo que no pudo ubicar llega como
 * observación, así que las reglas solo sirven para señalar lo que el modelo NO dijo y es plausible:
 * - Campos únicos (ocupación, peso, altura, actividad, detalle): si el modelo dio valor, gana, aunque las
 *   reglas digan otro. Si solo lo dieron las reglas, se ofrece para aceptar.
 * - Antecedentes: lo del modelo va directo; los de las reglas que el modelo no tiene no se ofrecen (el texto ya
 *   está en un ítem del modelo o en una observación), salvo que completan el año o la zona de uno del modelo.
 * - Condiciones con código: lo del modelo va directo; las que solo vieron las reglas se ofrecen si la frase
 *   de la que salieron no niega ni habla de un familiar (hace falta el `dictado`; sin él se ofrecen todas) y
 *   ningún antecedente del modelo ya las nombra.
 * Con `ia` nulo (caída, sin IA o sin consentimiento) manda lo de las reglas, con sus «Otro» dentro de los
 * antecedentes como hoy. Con `ia`, las observaciones salen solo del modelo.
 */
export function unirDictados(
  reglas: FichaDictada,
  ia: FichaDeIa | null,
  dictado?: string,
): ResultadoDeUnion {
  if (!ia) {
    const { quitar, ...directo } = reglas;
    return {
      directo,
      porConfirmar: [],
      observaciones: [],
      quitar: [...(quitar ?? [])],
      via: 'reglas',
    };
  }
  const dudas: DudaDeDictado[] = [];
  const directo: {
    -readonly [K in keyof FichaDictada]: FichaDictada[K];
  } = { condiciones: [], antecedentes: [] };

  // Un texto de las reglas que el modelo ya dejó en una observación o en la cita de un ítem no es algo que
  // el modelo no dijo: es lo mismo en otro lugar, y ofrecerlo sería repetirlo. Solo para textos (los números
  // se comparan mal: «2» está en cualquier frase).
  const dichosPorElModelo = [...ia.observaciones, ...(ia.citas ?? [])];
  const yaDicho = (valor: string | number): boolean =>
    typeof valor === 'string' &&
    (dichosPorElModelo.some((d) => mismoDato(valor, d)) ||
      mismoDato(valor, dichosPorElModelo.join(' ')));

  const unico = <T extends string | number>(
    clave: Exclude<CampoEnDuda, 'condicion' | 'antecedente'>,
    rotulo: string,
    delModelo: T | undefined,
    deLasReglas: T | undefined,
    mostrar: (valor: T) => string,
    asignar: (valor: T) => void,
  ): void => {
    // Si el modelo dio valor, gana: ya pasó el control de citas del backend. Las reglas solo cuentan si él no lo dio.
    if (delModelo !== undefined) {
      asignar(delModelo);
    } else if (deLasReglas !== undefined && !yaDicho(deLasReglas)) {
      dudas.push({
        clave,
        campo: clave,
        texto: `${rotulo}: ${mostrar(deLasReglas)}`,
        valor: deLasReglas,
        origen: 'reglas',
      });
    }
  };

  const crudo = (v: string | number): string => String(v);
  unico('ocupacion', 'Ocupación', ia.ficha.ocupacion, reglas.ocupacion, crudo, (v) => {
    directo.ocupacion = v;
  });
  unico(
    'peso',
    'Peso',
    ia.ficha.pesoKg,
    reglas.pesoKg,
    (v) => `${v} kg`,
    (v) => {
      directo.pesoKg = v;
    },
  );
  unico(
    'altura',
    'Altura',
    ia.ficha.alturaCm,
    reglas.alturaCm,
    (v) => `${v} cm`,
    (v) => {
      directo.alturaCm = v;
    },
  );
  unico(
    'actividad',
    'Actividad física',
    ia.ficha.actividad,
    reglas.actividad,
    (v) => NOMBRE_DE_ACTIVIDAD[v],
    (v) => {
      directo.actividad = v;
    },
  );
  // Si gana el detalle del modelo, sus veces van con él; las de las reglas, si las hay, siguen dentro de su texto.
  unico('detalle', 'Qué actividad hace', ia.ficha.detalle, reglas.detalle, crudo, (v) => {
    directo.detalle = v;
    if (ia.ficha.vecesPorSemana !== undefined) {
      directo.vecesPorSemana = ia.ficha.vecesPorSemana;
    }
  });

  // Condiciones con código: por código.
  const delModelo = new Set(ia.ficha.condiciones);
  const deLasReglas = new Set(reglas.condiciones);
  // Lo negado sale solo del modelo. Afirmada y negada en el mismo dictado: gana la última mención; si no
  // se sabe cuál fue, ni se carga ni se quita, y queda por confirmar.
  const aQuitar = new Set(ia.ficha.quitar ?? []);
  for (const codigo of [...aQuitar].filter((c) => delModelo.has(c))) {
    const ultima = ultimaMencion(codigo, ia.menciones ?? [], dictado);
    if (ultima !== 'tiene') {
      delModelo.delete(codigo);
    }
    if (ultima !== 'no-tiene') {
      aQuitar.delete(codigo);
    }
    if (ultima === undefined) {
      dudas.push({
        clave: `condicion:${codigo}`,
        campo: 'condicion',
        texto: `Condición: ${NOMBRE_DE_CONDICION[codigo] ?? codigo}`,
        valor: codigo,
      });
    }
  }
  directo.condiciones = [...delModelo];
  const delModeloAntecedentesPropios = ia.ficha.antecedentes
    .filter((a) => a.tipo !== Tipo.FAMILIAR)
    .map((a) => normalizar(a.descripcion));
  for (const codigo of deLasReglas) {
    if (
      !delModelo.has(codigo) &&
      !ia.ficha.quitar?.includes(codigo) &&
      esDelPaciente(codigo, dictado) &&
      !yaNombrada(codigo, delModeloAntecedentesPropios)
    ) {
      dudas.push({
        clave: `condicion:${codigo}`,
        campo: 'condicion',
        texto: `Condición: ${NOMBRE_DE_CONDICION[codigo] ?? codigo}`,
        valor: codigo,
        origen: 'reglas',
      });
    }
  }

  // Antecedentes: del mismo tipo y que dicen lo mismo (`mismoAntecedente`) son uno solo, el del modelo, con el año y
  // la zona de cualquiera de los dos. Lo que solo vieron las reglas no se ofrece (ver arriba). Dentro del
  // modelo se repite solo lo idéntico.
  const claveDe = (a: AntecedenteDictado) => `antecedente:${a.tipo}:${normalizar(a.descripcion)}`;
  const delModeloAntecedentes: AntecedenteDictado[] = [];
  for (const a of ia.ficha.antecedentes) {
    if (!delModeloAntecedentes.some((v) => claveDe(v) === claveDe(a))) {
      delModeloAntecedentes.push(a);
    }
  }
  for (const a of reglas.antecedentes) {
    const i = delModeloAntecedentes.findIndex((v) => mismoAntecedente(v, a));
    if (i >= 0) {
      const m = delModeloAntecedentes[i];
      delModeloAntecedentes[i] = {
        ...m,
        ...(m.anio === undefined && a.anio !== undefined ? { anio: a.anio } : {}),
        ...(m.zona === undefined && a.zona !== undefined ? { zona: a.zona } : {}),
      };
    }
  }
  directo.antecedentes = delModeloAntecedentes;

  return {
    directo,
    porConfirmar: dudas,
    observaciones: [...ia.observaciones],
    quitar: [...aQuitar],
    via: 'ia',
  };
}
