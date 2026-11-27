import {
  CerrarSesionProximaConductaEnum as Conducta,
  CerrarSesionToleranciaEnum as Tolerancia,
} from '../../../api/generated/model/cerrar-sesion';

/** Lo que se entendió de un dictado del cierre: sólo lo reconocido viaja. */
export interface CierreDictado {
  readonly tolerancia?: Tolerancia;
  readonly proximaConducta?: Conducta;
  readonly respuestaTratamiento?: string;
  readonly indicaciones?: string;
}

/** Minúsculas y sin tildes, letra por letra: los índices sirven para cortar el texto original. */
function plegar(texto: string): string {
  const sinTilde: Readonly<Record<string, string>> = {
    á: 'a',
    é: 'e',
    í: 'i',
    ó: 'o',
    ú: 'u',
    ü: 'u',
  };
  return Array.from(texto.toLowerCase(), (letra) => sinTilde[letra] ?? letra).join('');
}

/** Palabras que abren un campo de texto, y las que cortan el anterior. */
const CABECERAS =
  /\b(respuesta(?: al tratamiento)?|indicaciones?|tolerancia|tolero|proxima conducta|conducta)\b\s*:?\s*/g;

/** El texto que sigue a la cabecera `nombre` hasta la próxima cabecera, del texto original. */
function tramoDe(original: string, plegado: string, nombre: RegExp): string | undefined {
  const cabeceras = Array.from(plegado.matchAll(CABECERAS));
  const indice = cabeceras.findIndex((c) => nombre.test(c[1]));
  if (indice < 0) {
    return undefined;
  }
  const actual = cabeceras[indice];
  const desde = (actual.index ?? 0) + actual[0].length;
  const hasta = cabeceras[indice + 1]?.index ?? original.length;
  const tramo = original
    .slice(desde, hasta)
    .trim()
    .replace(/^[,.;:\s]+|[,.;:\s]+$/g, '');
  if (!tramo) {
    return undefined;
  }
  return tramo.charAt(0).toUpperCase() + tramo.slice(1);
}

function toleranciaDe(plegado: string): Tolerancia | undefined {
  if (
    /\b(tolerancia|tolero)\s+(buena|bien)\b|\bbuena tolerancia\b|\blo tolero bien\b/.test(plegado)
  ) {
    return Tolerancia.BUENA;
  }
  if (/\b(tolerancia|tolero)\s+(regular|mas o menos)\b|\btolerancia regular\b/.test(plegado)) {
    return Tolerancia.REGULAR;
  }
  if (/\b(tolerancia|tolero)\s+(mala|mal)\b|\bmala tolerancia\b|\blo tolero mal\b/.test(plegado)) {
    return Tolerancia.MALA;
  }
  return undefined;
}

function conductaDe(plegado: string): Conducta | undefined {
  if (/\b(alta|dar(?:le)? de alta|el alta)\b/.test(plegado)) {
    return Conducta.ALTA;
  }
  if (/\bderiv\w*/.test(plegado)) {
    return Conducta.DERIVA;
  }
  if (/\breevalu\w*/.test(plegado)) {
    return Conducta.REEVALUA;
  }
  if (/\bcontinu\w*|\bsigue (?:con )?el tratamiento\b|\bseguimos\b/.test(plegado)) {
    return Conducta.CONTINUA;
  }
  return undefined;
}

/**
 * Reparte un dictado del cierre en sus campos (27/11/2026). Se reconoce por palabras clave, sin
 * inventar: «tolerancia buena», «lo toleró mal», «le doy el alta», «se deriva», «reevaluar»,
 * «continúa»; y los textos que siguen a «respuesta al tratamiento…» y a «indicaciones…».
 */
export function interpretarDictadoDeCierre(texto: string): CierreDictado {
  const plegado = plegar(texto);
  const tolerancia = toleranciaDe(plegado);
  const proximaConducta = conductaDe(plegado);
  const respuestaTratamiento = tramoDe(texto, plegado, /^respuesta/);
  const indicaciones = tramoDe(texto, plegado, /^indicacion/);
  return {
    ...(tolerancia ? { tolerancia } : {}),
    ...(proximaConducta ? { proximaConducta } : {}),
    ...(respuestaTratamiento ? { respuestaTratamiento } : {}),
    ...(indicaciones ? { indicaciones } : {}),
  };
}

export function nadaReconocidoEnElCierre(cierre: CierreDictado): boolean {
  return Object.keys(cierre).length === 0;
}
