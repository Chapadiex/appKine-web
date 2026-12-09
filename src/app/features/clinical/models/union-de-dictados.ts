import { AntecedenteResponseTipoEnum as Tipo } from '../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum as Actividad } from '../../../api/generated/model/ficha-de-ingreso-request';
import { AntecedenteDictado, FichaDictada } from './dictado-de-ficha';

/**
 * Un ítem de la respuesta de `POST .../dictado/fichas`, idéntico al contrato de la API.
 * TODO: reemplazar por el tipo del cliente generado cuando se regenere el contrato.
 */
export interface ItemDeFichaIa {
  readonly campo:
    | 'OCUPACION'
    | 'PESO'
    | 'ALTURA'
    | 'ACTIVIDAD'
    | 'DETALLE_ACTIVIDAD'
    | 'CONDICION'
    | 'OTRA_CONDICION'
    | 'ANTECEDENTE'
    | 'OBSERVACION';
  /** Solo en `ANTECEDENTE`. */
  readonly tipo?: Tipo;
  /** `CONDICION`: código de `ENFERMEDADES_DE_INGRESO` o nombre exacto de una típica. */
  readonly valor: string;
  readonly anio?: number;
  readonly zona?: string;
  readonly cita?: string;
  readonly origen: 'MODELO' | 'SIN_UBICAR' | 'NEGADO';
}

/** Lo que entendió el modelo, ya con la forma de lo que entienden las reglas. */
export interface FichaDeIa {
  readonly ficha: FichaDictada;
  /** Textos de Observaciones, tal cual los devolvió la API (incluye `SIN_UBICAR` y `NEGADO`). */
  readonly observaciones: readonly string[];
}

export type CampoEnDuda =
  'ocupacion' | 'peso' | 'altura' | 'actividad' | 'detalle' | 'condicion' | 'antecedente';

export type ValorEnDuda = string | number | AntecedenteDictado;

/** Una de las dos lecturas de un campo en conflicto. */
export interface OpcionDeDuda {
  readonly valor: string | number;
  readonly origen: 'ia' | 'reglas';
  /** El valor legible, para el botón: «82 kg». */
  readonly texto: string;
}

/**
 * Algo que el modelo y las reglas no dicen igual y que no se escribe en la ficha hasta que se resuelve.
 * `elegir`: los dos dijeron algo distinto en el mismo campo (`opciones`, la del modelo primero).
 * `aceptar`: solo lo encontraron las reglas (`valor`).
 */
export interface DudaDeDictado {
  /** Estable: la de los chips y resaltados (`ocupacion`, `peso`, `altura`, `actividad`, `detalle`) o un id derivado. */
  readonly clave: string;
  readonly campo: CampoEnDuda;
  readonly tipo: 'elegir' | 'aceptar';
  /** Frase legible con mayúscula inicial: «Peso: 82 kg». */
  readonly texto: string;
  /** Solo en `aceptar`. */
  readonly valor?: ValorEnDuda;
  readonly origen?: 'reglas';
  /** Solo en `elegir`. */
  readonly opciones?: readonly [OpcionDeDuda, OpcionDeDuda];
}

export interface ResultadoDeUnion {
  /** Lo que se carga ya, como un dictado de reglas. */
  readonly directo: FichaDictada;
  readonly porConfirmar: readonly DudaDeDictado[];
  /** Texto para Observaciones: solo de la IA cuando respondió, vacío en la caída. */
  readonly observaciones: readonly string[];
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

const NOMBRE_DE_TIPO: Readonly<Record<Tipo, string>> = {
  [Tipo.MEDICO]: 'Antecedente médico',
  [Tipo.QUIRURGICO]: 'Antecedente quirúrgico',
  [Tipo.ALERGIA]: 'Alergia',
  [Tipo.MEDICACION]: 'Medicación',
  [Tipo.FAMILIAR]: 'Antecedente familiar',
  [Tipo.HABITO]: 'Hábito',
  [Tipo.OTRO]: 'Otro',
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
  const condiciones: string[] = [];
  const antecedentes: AntecedenteDictado[] = [];
  const observaciones: string[] = [];

  for (const item of items) {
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
        detalle ??= texto(item.valor);
        break;
      case 'CONDICION': {
        const codigo = item.valor.trim();
        if (codigo in NOMBRE_DE_CONDICION) {
          condiciones.push(codigo);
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
          tipo: item.tipo,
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
      condiciones: [...new Set(condiciones)],
      antecedentes,
    },
    observaciones,
  };
}

/**
 * Une lo que entendieron las reglas con lo que devolvió el modelo (plan, «Doble vía en el front»):
 * lo que coincide, o solo vio el modelo, se carga directo; lo que solo vieron las reglas se ofrece
 * para aceptar; lo que dicen distinto en un mismo campo se ofrece para elegir. Con `ia` nulo (caída,
 * sin IA o sin consentimiento) manda lo de las reglas, con sus «Otro» dentro de los antecedentes
 * como hoy. Con `ia`, las observaciones salen solo del modelo.
 */
export function unirDictados(reglas: FichaDictada, ia: FichaDeIa | null): ResultadoDeUnion {
  if (!ia) {
    return { directo: reglas, porConfirmar: [], observaciones: [], via: 'reglas' };
  }
  const dudas: DudaDeDictado[] = [];
  const directo: {
    -readonly [K in keyof FichaDictada]: FichaDictada[K];
  } = { condiciones: [], antecedentes: [] };

  const unico = <T extends string | number>(
    clave: Exclude<CampoEnDuda, 'condicion' | 'antecedente'>,
    rotulo: string,
    delModelo: T | undefined,
    deLasReglas: T | undefined,
    mostrar: (valor: T) => string,
    asignar: (valor: T) => void,
  ): void => {
    if (delModelo !== undefined && deLasReglas !== undefined) {
      if (normalizar(String(delModelo)) === normalizar(String(deLasReglas))) {
        asignar(delModelo);
      } else {
        dudas.push({
          clave,
          campo: clave,
          tipo: 'elegir',
          texto: `${rotulo}: ${mostrar(delModelo)} o ${mostrar(deLasReglas)}`,
          opciones: [
            { valor: delModelo, origen: 'ia', texto: mostrar(delModelo) },
            { valor: deLasReglas, origen: 'reglas', texto: mostrar(deLasReglas) },
          ],
        });
      }
    } else if (delModelo !== undefined) {
      asignar(delModelo);
    } else if (deLasReglas !== undefined) {
      dudas.push({
        clave,
        campo: clave,
        tipo: 'aceptar',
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
  unico('detalle', 'Qué actividad hace', ia.ficha.detalle, reglas.detalle, crudo, (v) => {
    directo.detalle = v;
  });

  // Condiciones con código: por código.
  const delModelo = new Set(ia.ficha.condiciones);
  const deLasReglas = new Set(reglas.condiciones);
  directo.condiciones = [...delModelo];
  for (const codigo of deLasReglas) {
    if (!delModelo.has(codigo)) {
      dudas.push({
        clave: `condicion:${codigo}`,
        campo: 'condicion',
        tipo: 'aceptar',
        texto: `Condición: ${NOMBRE_DE_CONDICION[codigo] ?? codigo}`,
        valor: codigo,
        origen: 'reglas',
      });
    }
  }

  // Antecedentes: por tipo + texto normalizado, sin repetir dentro de cada lado.
  const claveDe = (a: AntecedenteDictado) => `antecedente:${a.tipo}:${normalizar(a.descripcion)}`;
  const vistos = new Set<string>();
  for (const a of ia.ficha.antecedentes) {
    if (!vistos.has(claveDe(a))) {
      vistos.add(claveDe(a));
      directo.antecedentes = [...directo.antecedentes, a];
    }
  }
  const ofrecidos = new Set<string>();
  for (const a of reglas.antecedentes) {
    // Las observaciones de las reglas («Otro») no cuentan cuando respondió el modelo.
    if (a.tipo === Tipo.OTRO) {
      continue;
    }
    const clave = claveDe(a);
    if (!vistos.has(clave) && !ofrecidos.has(clave)) {
      ofrecidos.add(clave);
      dudas.push({
        clave,
        campo: 'antecedente',
        tipo: 'aceptar',
        texto: `${NOMBRE_DE_TIPO[a.tipo]}: ${a.descripcion}`,
        valor: a,
        origen: 'reglas',
      });
    }
  }

  return { directo, porConfirmar: dudas, observaciones: [...ia.observaciones], via: 'ia' };
}
