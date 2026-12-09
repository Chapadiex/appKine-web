import {
  ConfiguracionArca,
  ConfiguracionArcaEstadoEnum,
  InvitacionResponse,
  MembershipResponse,
  MembershipResponseEstadoEnum,
  OrganizationResponse,
  ConsultorioResponse,
} from '../../../../../api/generated';
import { ContenidoDelBloque, RenglonDelBloque } from '../resumen-de-centro.model';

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

const MAXIMO_DE_AVISOS = 2;

/** "Admin: Laura Pérez" (el fundador, si está activo) y "y N más" si hay otros. */
function renglonDeAdmin(admins: readonly MembershipResponse[]): RenglonDelBloque {
  const principal = admins.find((a) => a.founder) ?? admins[0];
  const nombre = lleno(principal.accountName);
  if (!nombre) return { texto: cantidad(admins.length, 'admin', 'admins') };
  const otros = admins.length - 1;
  return { texto: otros > 0 ? `Admin: ${nombre} y ${otros} más` : `Admin: ${nombre}` };
}

/**
 * Arma el bloque Organización. Si falta algo que pide acción, titular en atención y los dos
 * primeros faltantes como avisos; si no, la razón social, el administrador y ARCA.
 */
export function contenidoDeOrganizacion(lectura: LecturaDeOrganizacion): ContenidoDelBloque {
  const { datos, administradores, invitaciones, sedes, arca } = lectura;
  const razonSocial = lleno(datos.legalName);
  const cuit = lleno(datos.taxId);

  const faltantes: string[] = [];
  const faltanDatos = [...(razonSocial ? [] : ['razón social']), ...(cuit ? [] : ['CUIT'])];
  if (faltanDatos.length > 0) faltantes.push(`Falta ${faltanDatos.join(' y ')}`);

  const pendientes = invitaciones?.filter((i) => i.estado === 'PENDIENTE').length ?? 0;
  if (pendientes > 0) {
    faltantes.push(
      pendientes === 1 ? '1 invitación sin aceptar' : `${pendientes} invitaciones sin aceptar`,
    );
  }

  const admins = administradores?.filter((a) => a.estado === MembershipResponseEstadoEnum.ACTIVA);
  const sinAdmins = admins?.length === 0;
  if (sinAdmins) faltantes.push('Sin admins activos');

  if (arca?.estado === ConfiguracionArcaEstadoEnum.CERTIFICADO_VENCIDO) {
    faltantes.push('Certificado de ARCA vencido');
  } else if (
    arca &&
    arca.estado === ConfiguracionArcaEstadoEnum.SIN_CONFIGURAR &&
    arca.facturarCobrosAutomaticamente
  ) {
    faltantes.push('ARCA sin configurar');
  }

  const sedesVigentes = sedes?.filter((s) => s.active !== false);

  if (faltantes.length > 0) {
    const renglones: RenglonDelBloque[] = faltantes
      .slice(0, MAXIMO_DE_AVISOS)
      .map((texto) => ({ texto, aviso: true }));
    if (faltantes.length < MAXIMO_DE_AVISOS) {
      const partes = [
        ...(admins && admins.length > 0 ? [cantidad(admins.length, 'admin', 'admins')] : []),
        ...(sedesVigentes && sedesVigentes.length > 0
          ? [cantidad(sedesVigentes.length, 'sede', 'sedes')]
          : []),
      ];
      if (partes.length > 0) renglones.push({ texto: partes.join(' · ') });
    }
    return {
      titular: faltanDatos.length > 0 || sinAdmins ? 'Faltan datos' : 'Revisar',
      atencion: true,
      renglones,
    };
  }

  const titular =
    razonSocial ?? lleno(datos.name) ?? lleno(lectura.nombreDelCentro) ?? 'Sin nombre';
  const renglones: RenglonDelBloque[] = [];
  if (admins && admins.length > 0) renglones.push(renglonDeAdmin(admins));
  if (arca?.estado === ConfiguracionArcaEstadoEnum.LISTA) {
    renglones.push({
      texto:
        arca.puntoVenta != null ? `ARCA punto de venta ${arca.puntoVenta}` : 'ARCA configurado',
    });
  } else if (sedesVigentes && sedesVigentes.length > 0) {
    renglones.push({ texto: cantidad(sedesVigentes.length, 'sede', 'sedes') });
  }
  return { titular, renglones };
}

/** Si hay invitaciones sin aceptar, el atajo lleva a la pestaña de administradores. */
export function hayInvitacionesPendientes(
  invitaciones: readonly InvitacionResponse[] | null,
): boolean {
  return invitaciones?.some((i) => i.estado === 'PENDIENTE') ?? false;
}
