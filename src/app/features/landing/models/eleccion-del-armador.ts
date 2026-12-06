import { Injectable, signal } from '@angular/core';

import { SolicitudDePruebaRequestSedesEnum } from '../../../api/generated/model/solicitud-de-prueba-request';
import { CantidadDeSedes, ConIa, ServiciosElegidos } from './armador-de-plan';

/**
 * Lo que el visitante eligió en el armador de planes, compartido con el formulario del pedido
 * de prueba para precargarlo. Vive en la página de la landing (`providers`), no en `root`: se
 * olvida al salir de la landing.
 */
@Injectable()
export class EleccionDelArmador {
  readonly sedes = signal<CantidadDeSedes>('una');
  readonly servicios = signal<ServiciosElegidos>('kinesiologia');
  readonly ia = signal<ConIa>('no');
}

export const SEDES_DEL_PEDIDO: Record<CantidadDeSedes, SolicitudDePruebaRequestSedesEnum> = {
  una: SolicitudDePruebaRequestSedesEnum.UNA,
  'hasta-tres': SolicitudDePruebaRequestSedesEnum.HASTA_TRES,
  'mas-de-tres': SolicitudDePruebaRequestSedesEnum.MAS_DE_TRES,
};

/**
 * `nivelIa` del pedido de prueba (contrato 0.218.0). Todavía no está en el cliente generado: se
 * declara acá como texto hasta regenerarlo.
 */
export type NivelIaDelPedido = 'NINGUNA' | 'PROPIA' | 'INTEGRADA';

export const NIVEL_IA_DEL_PEDIDO: Record<ConIa, NivelIaDelPedido> = {
  no: 'NINGUNA',
  propia: 'PROPIA',
  integrada: 'INTEGRADA',
};
