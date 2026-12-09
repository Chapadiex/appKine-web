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

function cantidad(n: number, singular: string, plural: string): string {
  return n === 1 ? `1 ${singular}` : `${n} ${plural}`;
}

const MAXIMO_DE_RENGLONES = 2;

/** "admin Laura Pérez" (el fundador, si está activo) y "y N más" si hay otros. */
function renglonDeAdmin(admins: readonly MembershipResponse[]): string {
  const principal = admins.find((a) => a.founder) ?? admins[0];
  const nombre = lleno(principal.accountName);
  if (!nombre) return cantidad(admins.length, 'admin', 'admins');
  const otros = admins.length - 1;
  return otros > 0 ? `admin ${nombre} y ${otros} más` : `admin ${nombre}`;
}

/**
 * Arma el bloque Organización. Si falta algo que pide acción, franja ámbar y los dos primeros
 * faltantes; si no, franja verde con la razón social y el administrador.
 */
export function contenidoDeOrganizacion(lectura: LecturaDeOrganizacion): ContenidoDelBloque {
  const { datos, administradores, invitaciones, sedes, arca } = lectura;
  const razonSocial = lleno(datos.legalName);
  const cuit = lleno(datos.taxId);

  const faltantes: string[] = [];
  const faltanDatos = [...(razonSocial ? [] : ['razón social']), ...(cuit ? [] : ['CUIT'])];
  if (faltanDatos.length > 0) faltantes.push(`falta ${faltanDatos.join(' y ')}`);

  const pendientes = invitaciones?.filter((i) => i.estado === 'PENDIENTE').length ?? 0;
  if (pendientes > 0) {
    faltantes.push(
      pendientes === 1 ? '1 invitación sin aceptar' : `${pendientes} invitaciones sin aceptar`,
    );
  }

  const admins = administradores?.filter((a) => a.estado === MembershipResponseEstadoEnum.ACTIVA);
  if (admins?.length === 0) faltantes.push('sin admins activos');

  if (arca?.estado === ConfiguracionArcaEstadoEnum.CERTIFICADO_VENCIDO) {
    faltantes.push('certificado de ARCA vencido');
  } else if (
    arca &&
    arca.estado === ConfiguracionArcaEstadoEnum.SIN_CONFIGURAR &&
    arca.facturarCobrosAutomaticamente
  ) {
    faltantes.push('ARCA sin configurar');
  }

  if (faltantes.length > 0) {
    return {
      estado: { tono: 'alerta', texto: faltanDatos.length > 0 ? 'Faltan datos' : 'Revisar' },
      renglones: faltantes.slice(0, MAXIMO_DE_RENGLONES),
    };
  }

  const titular =
    razonSocial ?? lleno(datos.name) ?? lleno(lectura.nombreDelCentro) ?? 'Sin nombre';
  let segundo: string | null = null;
  if (admins && admins.length > 0) {
    segundo = renglonDeAdmin(admins);
  } else {
    const sedesVigentes = sedes?.filter((s) => s.active !== false);
    const partes: string[] = [];
    if (sedesVigentes && sedesVigentes.length > 0) {
      partes.push(cantidad(sedesVigentes.length, 'sede', 'sedes'));
    }
    if (arca?.estado === ConfiguracionArcaEstadoEnum.LISTA && arca.puntoVenta != null) {
      partes.push(`ARCA punto ${arca.puntoVenta}`);
    }
    if (partes.length > 0) segundo = partes.join(' · ');
  }
  return {
    estado: { tono: 'ok', texto: 'Completa' },
    renglones: segundo ? [titular, segundo] : [titular],
  };
}

/** Si hay invitaciones sin aceptar, el atajo lleva a la pestaña de administradores. */
export function hayInvitacionesPendientes(
  invitaciones: readonly InvitacionResponse[] | null,
): boolean {
  return invitaciones?.some((i) => i.estado === 'PENDIENTE') ?? false;
}
