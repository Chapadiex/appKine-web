import { CatalogoConceptoResponse } from '../../../api/generated/model/catalogo-concepto-response';
import { Pestana } from '../../../shared/components/pestanas/pestanas';

/**
 * Los tres tipos del catalogo clinico, tal como viajan <b>en la ruta</b> (M06, AKINE-02.05).
 *
 * <p>El contrato usa dos vocabularios para lo mismo y no es un descuido: el <b>slug</b>
 * -`especialidades`- es el segmento de la URL, y el <b>tipo</b> -`ESPECIALIDAD`- es lo que
 * viaja en el cuerpo de la respuesta. Traducirlos en un solo lugar evita que cada pantalla
 * arme el suyo y que uno de los dos se escriba mal: un slug mal escrito no falla en el
 * cliente generado -es un string mas- y termina en un `404` del backend.
 */
export type TipoDeCatalogo = 'especialidades' | 'practicas' | 'nomencladores';

/**
 * Practica general o tecnica (contrato 0.222.0). Las dos viven en `/catalogos/practicas`: la
 * practica se reserva y se cobra; la tecnica solo se registra en la atencion.
 */
export type TipoDePractica = 'PRACTICA' | 'TECNICA';

/** Como se llama cada tipo cuando hay que nombrarlo en pantalla. */
export interface DatosDeTipo {
  /** Segmento de la URL (`/catalogo/:ruta`). Prácticas y Técnicas comparten el slug del contrato. */
  readonly ruta: string;
  /** Slug del contrato: `/api/v1/catalogos/{slug}`. */
  readonly slug: TipoDeCatalogo;
  /** Solo en prácticas y técnicas: filtra el listado y va en el alta. */
  readonly tipoPractica?: TipoDePractica;
  /** Nombre en singular, para botones y titulos de panel. */
  readonly singular: string;
  /** Nombre en plural, para titulos de listado y pestañas. */
  readonly plural: string;
  /** Que es, en una linea, para el usuario que nunca vio el modulo. */
  readonly descripcion: string;
  /** `true` cuando el alta exige elegir una especialidad. Hoy, solo las practicas. */
  readonly exigeEspecialidad: boolean;
}

export const TIPOS_DE_CATALOGO: readonly DatosDeTipo[] = [
  {
    ruta: 'especialidades',
    slug: 'especialidades',
    singular: 'especialidad',
    plural: 'Especialidades',
    descripcion:
      'La disciplina bajo la que se atiende: kinesiologia, fonoaudiologia, nutricion. Es de lo ' +
      'que cuelgan las prácticas.',
    exigeEspecialidad: false,
  },
  {
    ruta: 'practicas',
    slug: 'practicas',
    tipoPractica: 'PRACTICA',
    singular: 'práctica',
    plural: 'Prácticas',
    descripcion:
      'Lo que se reserva en un turno y lo que se cobra: tiene arancel y las obras sociales la ' +
      'reconocen. Cada práctica cuelga de una especialidad.',
    exigeEspecialidad: true,
  },
  {
    ruta: 'tecnicas',
    slug: 'practicas',
    tipoPractica: 'TECNICA',
    singular: 'técnica',
    plural: 'Técnicas',
    descripcion:
      'Lo que el profesional aplica dentro de una sesión, como masoterapia, TENS o ultrasonido. ' +
      'Se registra en la atención como tratamiento aplicado y no se cobra.',
    exigeEspecialidad: true,
  },
  {
    ruta: 'nomencladores',
    slug: 'nomencladores',
    singular: 'nomenclador',
    plural: 'Nomencladores',
    descripcion:
      'El listado de códigos con el que se le factura a un financiador. Sus códigos no viven en ' +
      'el nomenclador: viven en sus vigencias, que son las que cambian con el tiempo.',
    exigeEspecialidad: false,
  },
];

/** `true` si el valor es un slug del contrato. */
export function esTipoDeCatalogo(valor: string | null | undefined): valor is TipoDeCatalogo {
  return TIPOS_DE_CATALOGO.some((tipo) => tipo.slug === valor);
}

/** Datos del tipo, o `null` si el segmento de la URL no es ninguno. */
export function datosDeTipo(valor: string | null | undefined): DatosDeTipo | null {
  return TIPOS_DE_CATALOGO.find((tipo) => tipo.ruta === valor) ?? null;
}

/**
 * De quien es el concepto, ya redactado.
 *
 * <p>Es la distincion que esta feature no puede aplanar (ADR-0021): un concepto
 * <b>global</b> lo mantiene la plataforma y lo ven todos los centros; uno
 * <b>propio</b> es de este centro y no lo ve nadie mas. Sin decirlo en la fila, quien
 * intenta editar "Kinesiologia" recibe un `403` sin ninguna pista de por que, cuando el
 * motivo -no es tuyo- es perfectamente explicable de antemano.
 */
export function etiquetaDeAlcance(concepto: CatalogoConceptoResponse): string {
  return concepto.alcance === 'GLOBAL' ? 'De la plataforma' : 'De este centro';
}

/** `true` si el concepto lo mantiene la plataforma y este centro no puede tocarlo. */
export function esGlobal(concepto: CatalogoConceptoResponse): boolean {
  return concepto.alcance === 'GLOBAL';
}

/** `aria-label` de las pestanas del catalogo clinico. */
export const ETIQUETA_PESTANAS_DE_CATALOGO = 'Tipo de catálogo';

/**
 * Una pestana por tipo: cada una es una ruta propia (`/catalogo/:tipo`). Nomencladores y
 * Especialidades no van (02/12/2026, pedido del usuario): sus rutas redirigen a Practicas.
 * Prácticas y Técnicas son el mismo catálogo filtrado por `tipoPractica` (0.222.0).
 */
export const PESTANAS_DE_CATALOGO: readonly Pestana[] = [
  ...TIPOS_DE_CATALOGO.filter((tipo) => tipo.tipoPractica !== undefined).map((tipo) => ({
    etiqueta: tipo.plural,
    ruta: `/catalogo/${tipo.ruta}`,
    exacta: true,
  })),
  // Las medidas del examen fisico no son un tipo de concepto: tienen tipo de valor, unidad, rango y
  // sentido de mejora, y su propia pantalla (M31).
  { etiqueta: 'Mediciones', ruta: '/catalogo/mediciones', exacta: true },
];
