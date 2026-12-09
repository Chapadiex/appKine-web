import {
  ConfiguracionArca,
  ConfiguracionArcaEstadoEnum,
  InvitacionResponse,
  MembershipResponse,
  MembershipResponseEstadoEnum,
  OrganizationResponse,
  ConsultorioResponse,
} from '../../../../../api/generated';
import { ContenidoDelBloque } from '../resumen-de-centro.model';

/**
 * Lo que se pudo leer del centro. Los datos son la lectura principal; lo demás es `null` cuando
 * esa lectura falló, y entonces su frase no va.
 */
export interface LecturaDeOrganizacion {
  readonly datos: OrganizationResponse;
  /** Nombre del centro en el listado, para el titular cuando no hay razón social. */
  readonly nombreDelCentro?: string | null;
  readonly administradores: readonly MembershipResponse[] | null;
  readonly invitaciones: readonly InvitacionResponse[] | null;
  readonly sedes: readonly ConsultorioResponse[] | null;
  readonly arca: ConfiguracionArca | null;
}

function lleno(texto: string | null | undefined): string | null {
  const limpio = texto?.trim();
  return limpio ? limpio : null;
}

/** "30-71234567-8" a partir de once dígitos con o sin guiones; si no encaja, el texto tal cual. */
export function cuitConGuiones(cuit: string): string {
  const digitos = cuit.replace(/\D/g, '');
  return digitos.length === 11 && /^[\d-]+$/.test(cuit.trim())
    ? `${digitos.slice(0, 2)}-${digitos.slice(2, 10)}-${digitos.slice(10)}`
    : cuit.trim();
}

function cantidad(n: number, singular: string, plural: string, ninguno: string): string {
  if (n === 0) return ninguno;
  return n === 1 ? `1 ${singular}` : `${n} ${plural}`;
}

/** Máximo de datos y largo total (con el CUIT) que entran en una línea del bloque. */
const MAXIMO_DE_DATOS = 3;
const LARGO_MAXIMO_CON_CUIT = 40;
const MAXIMO_DE_AVISOS = 2;

/** Arma el bloque Organización: razón social, equipo, ARCA y, si sobra lugar, el CUIT. */
export function contenidoDeOrganizacion(lectura: LecturaDeOrganizacion): ContenidoDelBloque {
  const { datos, administradores, invitaciones, sedes, arca } = lectura;
  const razonSocial = lleno(datos.legalName);
  const cuit = lleno(datos.taxId);
  const titular =
    razonSocial ?? lleno(datos.name) ?? lleno(lectura.nombreDelCentro) ?? 'Sin nombre';

  const avisos: string[] = [];
  const datosDelBloque: string[] = [];

  const pendientes = invitaciones?.filter((i) => i.estado === 'PENDIENTE').length ?? 0;
  if (pendientes > 0) {
    avisos.push(
      pendientes === 1 ? '1 invitación sin aceptar' : `${pendientes} invitaciones sin aceptar`,
    );
  }

  const faltan = [...(razonSocial ? [] : ['razón social']), ...(cuit ? [] : ['CUIT'])];
  if (faltan.length > 0) avisos.push(`falta ${faltan.join(' y ')}`);

  const admins = administradores?.filter((a) => a.estado === MembershipResponseEstadoEnum.ACTIVA);
  if (admins) datosDelBloque.push(cantidad(admins.length, 'admin', 'admins', 'sin admins'));
  const sedesVigentes = sedes?.filter((s) => s.active !== false);
  if (sedesVigentes) {
    datosDelBloque.push(cantidad(sedesVigentes.length, 'sede', 'sedes', 'sin sedes'));
  }

  // ARCA sin configurar es aviso sólo si el centro factura solo: el back lo marca en
  // `facturarCobrosAutomaticamente`.
  if (arca) {
    switch (arca.estado) {
      case ConfiguracionArcaEstadoEnum.LISTA:
        datosDelBloque.push(
          arca.puntoVenta != null ? `ARCA punto ${arca.puntoVenta}` : 'ARCA lista',
        );
        break;
      case ConfiguracionArcaEstadoEnum.ESPERANDO_CERTIFICADO:
        datosDelBloque.push('ARCA espera certificado');
        break;
      case ConfiguracionArcaEstadoEnum.CERTIFICADO_VENCIDO:
        avisos.push('certificado de ARCA vencido');
        break;
      default:
        if (arca.facturarCobrosAutomaticamente) avisos.push('sin ARCA');
        else datosDelBloque.push('sin ARCA');
    }
  }

  if (razonSocial && cuit && datosDelBloque.length < MAXIMO_DE_DATOS) {
    const conCuit = [...datosDelBloque, `CUIT ${cuitConGuiones(cuit)}`];
    if (conCuit.join(' · ').length <= LARGO_MAXIMO_CON_CUIT)
      return {
        titular,
        datos: conCuit,
        avisos: avisos.slice(0, MAXIMO_DE_AVISOS),
      };
  }

  return {
    titular,
    datos: datosDelBloque.slice(0, MAXIMO_DE_DATOS),
    avisos: avisos.slice(0, MAXIMO_DE_AVISOS),
  };
}

/** Si hay invitaciones sin aceptar, el atajo lleva a la pestaña de administradores. */
export function hayInvitacionesPendientes(
  invitaciones: readonly InvitacionResponse[] | null,
): boolean {
  return invitaciones?.some((i) => i.estado === 'PENDIENTE') ?? false;
}
