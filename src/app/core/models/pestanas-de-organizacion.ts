import { Signal, computed } from '@angular/core';

import { Pestana } from '../../shared/components/pestanas/pestanas';
import { PermissionsStore } from '../services/permissions.store';
import { PERMISO_CONSULTORIO_MANAGE, PERMISO_TENANT_UPDATE } from './permisos';

/** `aria-label` de las pestanas de la organizacion. */
export const ETIQUETA_PESTANAS_DE_ORGANIZACION = 'Secciones de la organización';

const DATOS: Pestana = { etiqueta: 'Datos del centro', ruta: '/organizacion', exacta: true };
/** Colores, logo y datos de contacto del centro: solo quien puede editar la organizacion. */
const MARCA: Pestana = { etiqueta: 'Marca', ruta: '/organizacion/marca' };
/** Si la recepcion cobra antes de atender: solo quien puede editar la organizacion. */
const RECEPCION: Pestana = { etiqueta: 'Recepción', ruta: '/organizacion/recepcion' };
/** Datos fiscales para facturar con ARCA: solo quien puede editar la organizacion. */
const ARCA: Pestana = { etiqueta: 'ARCA', ruta: '/organizacion/arca' };
/** Que puede hacer la secretaria y el profesional en el centro: solo quien edita la organizacion. */
const PERMISOS: Pestana = { etiqueta: 'Permisos por rol', ruta: '/organizacion/permisos' };
const ENMIENDA: Pestana = {
  etiqueta: 'Política de enmienda',
  ruta: '/atencion/politica-de-enmienda',
};

/**
 * Suscripcion, inteligencia artificial, portal del paciente y auditoria salieron de las pestañas y
 * son entradas propias de Configuración (04/12/2026, pedido del usuario).
 *
 * <p>Las pantallas de la organizacion como pestañas hermanas (08/11/2026): los datos del centro, la
 * suscripcion, la auditoria y la politica de enmienda dejan de ser entradas sueltas de la barra
 * lateral. Vive en `core/` porque la politica de enmienda es de `clinical` y las otras tres de
 * `organization`, y ADR-0004 no deja que una feature importe de otra.
 *
 * <p>Cada pestaña lleva el permiso que pedia su entrada en la barra. Ocultarla es UX: el backend
 * rechaza igual.
 */
export function pestanasDeOrganizacion(permisos: PermissionsStore): Signal<readonly Pestana[]> {
  return computed(() => [
    DATOS,
    ...(permisos.tiene(PERMISO_TENANT_UPDATE) ? [MARCA, RECEPCION, ARCA, PERMISOS] : []),
    // La politica de enmienda es del centro: la API exige `consultorio:manage` de la organizacion,
    // y el de una sede sola terminaba en 403.
    ...(permisos.tieneEnTodoElCentro(PERMISO_CONSULTORIO_MANAGE) ? [ENMIENDA] : []),
  ]);
}
