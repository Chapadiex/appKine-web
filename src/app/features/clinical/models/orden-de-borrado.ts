import { SINONIMOS_DE_CONDICION, TIPICAS_POR_PALABRA, TIPOS_POR_PALABRA } from './dictado-de-ficha';

/**
 * Borrar por voz en los datos declarados (09/12/2026). Un dictado que empieza con "borrá",
 * "sacá", "quitá" o "eliminá" no carga nada: se lee como una orden de quitar algo de lo que ya
 * esta en pantalla. Con reglas y sin modelo, igual que el dictado que agrega: solo se puede quitar
 * lo que existe, asi que alcanza con buscarlo por su nombre. **Nunca se quita solo**: la pantalla
 * muestra lo encontrado con una casilla y quita lo que la persona confirma.
 */

/** Un dato declarado que se podria quitar. Las observaciones van como campo, no como dato. */
export interface DatoBorrable {
  readonly id: number;
  readonly tipo: string;
  readonly descripcion: string;
  readonly codigo?: string;
  /** Revisado por un profesional: desde esta pantalla no se quita. */
  readonly revisado: boolean;
}

/** Campos que se pueden vaciar. Vaciar la actividad vacia tambien que hace y cuantas veces. */
export type CampoBorrable = 'ocupacion' | 'pesoKg' | 'alturaCm' | 'actividad' | 'observaciones';

export type FilaDeBorrado =
  | { readonly tipo: 'dato'; readonly dato: DatoBorrable; readonly marcado: boolean }
  | { readonly tipo: 'campo'; readonly campo: CampoBorrable; readonly marcado: boolean };

export interface OrdenDeBorrado {
  /** "Borrá lo último", "deshacé": es el boton "Deshacer dictado". */
  readonly deshacer: boolean;
  /** Lo encontrado. Marcado si se lo encontro sin dudas; si hubo varios candidatos, ninguno. */
  readonly filas: readonly FilaDeBorrado[];
  /** Lo nombrado que no se encontro en pantalla (o que ya estaba vacio). */
  readonly sinUbicar: readonly string[];
}

/** Verbo al principio del dictado ya sin tildes: "borrá" queda "borra". */
const VERBO_INICIAL =
  /^(?:(?:bueno|eh|che|por favor|ahora)[\s,]+)*(?:borr|sac|quit|elimin|deshac)[a-z]*\b/;

/** Palabras sueltas entre el verbo y lo que se nombra. */
const RELLENO =
  /^(?:(?:borr|sac|quit|elimin)[a-z]*|tambien|ademas|y|el|la|los|las|lo|le|de|del|al|que|tiene|dato|datos|campo|por favor|todo|toda)\s+/;

const ULTIMO = /^(?:ultimo(?: dictado)?|(?:lo que )?dicte|deshac[a-z]*)$/;

const TODOS = /\b(?:todos|todas)\b/;

/** Como se nombra cada campo. */
const CAMPOS: readonly (readonly [CampoBorrable, RegExp])[] = [
  ['ocupacion', /\b(?:ocupacion|trabajo|profesion)\b/],
  ['pesoKg', /\bpeso\b/],
  ['alturaCm', /\b(?:altura|estatura)\b/],
  ['actividad', /\b(?:actividad|que hace|deporte)\b/],
  ['observaciones', /\b(?:observacion|observaciones|indicacion|indicaciones)\b/],
];

/** Lo que se dice de un campo nombrado que ya estaba vacio. */
const CAMPO_VACIO: Readonly<Record<CampoBorrable, string>> = {
  ocupacion: 'la ocupación (ya está vacía)',
  pesoKg: 'el peso (ya está vacío)',
  alturaCm: 'la altura (ya está vacía)',
  actividad: 'la actividad (ya está vacía)',
  observaciones: 'las observaciones (ya están vacías)',
};

/** Si el dictado es una orden de quitar y no datos para cargar. */
export function esOrdenDeBorrado(dictado: string): boolean {
  return VERBO_INICIAL.test(plano(dictado).replace(/^[^a-z]+/, ''));
}

/**
 * Busca en lo que hay en pantalla lo que la orden nombra. `datos` son los antecedentes vigentes
 * (sin las observaciones) y `camposConValor`, los campos que hoy tienen algo.
 */
export function interpretarOrdenDeBorrado(
  dictado: string,
  datos: readonly DatoBorrable[],
  camposConValor: ReadonlySet<CampoBorrable>,
): OrdenDeBorrado {
  const texto = plano(dictado)
    .replace(/^[^a-z]+/, '')
    .replace(VERBO_INICIAL, '')
    .trim();
  const partes = frases(texto);
  if (partes.length === 0 || partes.every((frase) => ULTIMO.test(frase))) {
    return { deshacer: true, filas: [], sinUbicar: [] };
  }

  const filas: FilaDeBorrado[] = [];
  const sinUbicar: string[] = [];
  const agregar = (fila: FilaDeBorrado) => {
    const repetida = filas.find((f) => claveDeFila(f) === claveDeFila(fila));
    if (!repetida) {
      filas.push(fila);
    }
  };

  for (const frase of partes) {
    const campo = CAMPOS.find(([, palabras]) => palabras.test(frase))?.[0];
    if (campo) {
      if (camposConValor.has(campo)) {
        agregar({ tipo: 'campo', campo, marcado: true });
      } else {
        sinUbicar.push(CAMPO_VACIO[campo]);
      }
      continue;
    }
    const candidatos = buscar(frase, datos);
    if (candidatos.length === 0) {
      sinUbicar.push(frase);
      continue;
    }
    // Entre los parecidos, lo revisado no cuenta: no se puede quitar desde aca.
    const sinDudas = candidatos.filter((d) => !d.revisado).length === 1 || TODOS.test(frase);
    for (const dato of candidatos) {
      agregar({ tipo: 'dato', dato, marcado: sinDudas && !dato.revisado });
    }
  }
  return { deshacer: false, filas, sinUbicar };
}

/** "dato:12" o "campo:pesoKg": la clave de una fila, para las casillas. */
export function claveDeFila(fila: FilaDeBorrado): string {
  return fila.tipo === 'dato' ? `dato:${fila.dato.id}` : `campo:${fila.campo}`;
}

/** Los datos que nombra una frase: por condicion, por tipo o por palabras de la descripcion. */
function buscar(frase: string, datos: readonly DatoBorrable[]): DatoBorrable[] {
  // Una condicion de la ficha, por cualquiera de sus nombres.
  const codigos = Object.entries(SINONIMOS_DE_CONDICION)
    .filter(([, raices]) => raices.some((raiz) => frase.includes(raiz)))
    .map(([codigo]) => codigo);
  const tipicas = TIPICAS_POR_PALABRA.filter(([, raices]) =>
    raices.some((raiz) => frase.includes(raiz)),
  ).map(([nombre]) => plano(nombre));
  const porCondicion = datos.filter(
    (d) =>
      (d.codigo !== undefined && codigos.includes(d.codigo)) ||
      tipicas.includes(plano(d.descripcion)),
  );
  if (porCondicion.length > 0) {
    return porCondicion;
  }

  const significativas = palabras(frase);
  const coincide = (dato: DatoBorrable, lista: readonly string[]) =>
    lista.some((palabra) => plano(dato.descripcion).includes(palabra));

  // "La alergia a la penicilina", "la cirugía": por tipo y, si alcanza, por lo que dice.
  const tipo = TIPOS_POR_PALABRA.find(([, regla]) => regla.test(frase));
  if (tipo) {
    const delTipo = datos.filter((d) => d.tipo === tipo[0]);
    const resto = significativas.filter((palabra) => !tipo[1].test(palabra));
    const precisos = delTipo.filter((d) => coincide(d, resto));
    if (precisos.length > 0) {
      return precisos;
    }
    if (delTipo.length > 0) {
      return delTipo;
    }
  }

  // "Lo de la penicilina": por palabras de la descripcion.
  return significativas.length === 0 ? [] : datos.filter((d) => coincide(d, significativas));
}

/** Palabras de cuatro letras o mas, sin relleno: las que sirven para buscar. */
function palabras(frase: string): string[] {
  return frase
    .split(/\s+/)
    .filter(
      (palabra) =>
        palabra.length >= 4 && !/^(?:tambien|ademas|todos|todas|esta|este)$/.test(palabra),
    );
}

/** Frases de la orden: corta en puntos, comas, punto y coma e "y"; saca el relleno inicial. */
function frases(texto: string): string[] {
  return texto
    .split(/[.,;:]|\s+y\s+/)
    .map((frase) => {
      let limpia = frase.trim();
      let antes = '';
      while (limpia !== antes) {
        antes = limpia;
        limpia = limpia.replace(RELLENO, '').trim();
      }
      return limpia;
    })
    .filter((frase) => frase !== '' && !/^(?:el|la|los|las|lo|eso|esto)$/.test(frase));
}

function plano(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
