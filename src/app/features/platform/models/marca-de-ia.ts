import { ClienteDeIaEstadoEnum } from '../../../api/generated/model/cliente-de-ia';

type EstadoDeIa = `${ClienteDeIaEstadoEnum}` | 'NO_FUNCIONA';

export interface MarcaDeIa {
  readonly texto: string;
  readonly clase: 'activa' | 'suspendida' | 'revocada';
}

const MARCAS: Readonly<Record<EstadoDeIa, MarcaDeIa>> = {
  [ClienteDeIaEstadoEnum.ACTIVO]: { texto: 'Funcionando', clase: 'activa' },
  [ClienteDeIaEstadoEnum.CERCA_DEL_CUPO]: { texto: 'Cerca del cupo', clase: 'suspendida' },
  [ClienteDeIaEstadoEnum.CUPO_AGOTADO]: { texto: 'Cupo agotado', clase: 'revocada' },
  [ClienteDeIaEstadoEnum.FALTA_LA_CLAVE]: { texto: 'Falta la clave', clase: 'suspendida' },
  NO_FUNCIONA: { texto: 'No funciona', clase: 'revocada' },
};

/** El chip de estado de la IA integrada de un centro. */
export function marcaDeIa(estado: EstadoDeIa): MarcaDeIa {
  return MARCAS[estado];
}
