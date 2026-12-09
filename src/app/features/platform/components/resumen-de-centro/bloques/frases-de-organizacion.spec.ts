import { describe, expect, it } from 'vitest';

import { ConfiguracionArca } from '../../../../../api/generated';
import {
  contenidoDeOrganizacion,
  cuitConGuiones,
  LecturaDeOrganizacion,
} from './frases-de-organizacion';

const arca = (extra: Record<string, unknown> = {}): ConfiguracionArca =>
  ({
    organizationId: 4,
    ambiente: 'SIMULADO',
    estado: 'LISTA',
    facturarCobrosAutomaticamente: false,
    pedidoPendiente: false,
    version: 1,
    puntoVenta: 4,
    ...extra,
  }) as ConfiguracionArca;

type Suelta = { [K in keyof LecturaDeOrganizacion]?: unknown };

const lectura = (extra: Suelta = {}): LecturaDeOrganizacion =>
  ({
    datos: { name: 'Kinesio Norte', legalName: 'Kinesio Norte SRL', taxId: '30712345678' },
    administradores: [{ estado: 'ACTIVA' }, { estado: 'ACTIVA' }, { estado: 'REVOCADA' }],
    invitaciones: [],
    sedes: [{ active: true }, { active: true }, { active: true }, { active: false }] as never,
    arca: arca(),
    ...extra,
  }) as LecturaDeOrganizacion;

describe('contenidoDeOrganizacion', () => {
  it('centro completo: tres datos (admins, sedes, ARCA), sin CUIT ni avisos', () => {
    const c = contenidoDeOrganizacion(lectura());
    expect(c.titular).toBe('Kinesio Norte SRL');
    expect(c.datos).toEqual(['2 admins', '3 sedes', 'ARCA punto 4']);
    expect(c.avisos).toEqual([]);
  });

  it('el CUIT va solo si sobra lugar', () => {
    const c = contenidoDeOrganizacion(lectura({ arca: null }));
    expect(c.datos).toEqual(['2 admins', '3 sedes', 'CUIT 30-71234567-8']);
    expect(contenidoDeOrganizacion(lectura({ arca: null, sedes: null })).datos).toEqual([
      '2 admins',
      'CUIT 30-71234567-8',
    ]);
  });

  it('singular: 1 admin y 1 sede', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: [{ estado: 'ACTIVA' }], sedes: [{ active: true }] as never }),
    );
    expect(c.datos.slice(0, 2)).toEqual(['1 admin', '1 sede']);
  });

  it('una invitación sin aceptar es aviso', () => {
    const c = contenidoDeOrganizacion(
      lectura({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'ACEPTADA' }] }),
    );
    expect(c.avisos).toEqual(['1 invitación sin aceptar']);
  });

  it('varias invitaciones en plural', () => {
    const c = contenidoDeOrganizacion(
      lectura({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'PENDIENTE', vencida: true }] }),
    );
    expect(c.avisos).toEqual(['2 invitaciones sin aceptar']);
  });

  it('sin razón social ni CUIT: titular con el nombre y aviso de lo que falta', () => {
    const c = contenidoDeOrganizacion(lectura({ datos: { name: 'Kinesio Norte' } }));
    expect(c.titular).toBe('Kinesio Norte');
    expect(c.datos.some((d) => d.startsWith('CUIT'))).toBe(false);
    expect(c.avisos).toEqual(['falta razón social y CUIT']);
  });

  it('falta solo el CUIT', () => {
    const c = contenidoDeOrganizacion(
      lectura({ datos: { name: 'K', legalName: 'K SRL', taxId: '  ' } }),
    );
    expect(c.avisos).toEqual(['falta CUIT']);
  });

  it('usa el nombre del listado si los datos no traen ninguno', () => {
    expect(
      contenidoDeOrganizacion(lectura({ datos: {}, nombreDelCentro: 'Del listado' })).titular,
    ).toBe('Del listado');
  });

  it('ARCA sin configurar: aviso solo si el centro factura solo', () => {
    const conAviso = contenidoDeOrganizacion(
      lectura({
        arca: arca({
          estado: 'SIN_CONFIGURAR',
          puntoVenta: null,
          facturarCobrosAutomaticamente: true,
        }),
      }),
    );
    expect(conAviso.avisos).toEqual(['sin ARCA']);
    expect(conAviso.datos).not.toContain('sin ARCA');
    const sinAviso = contenidoDeOrganizacion(
      lectura({ arca: arca({ estado: 'SIN_CONFIGURAR', puntoVenta: null }) }),
    );
    expect(sinAviso.datos).toContain('sin ARCA');
    expect(sinAviso.avisos).toEqual([]);
  });

  it('ARCA lista sin punto de venta no inventa el número', () => {
    const c = contenidoDeOrganizacion(lectura({ arca: arca({ puntoVenta: null }) }));
    expect(c.datos.at(-1)).toBe('ARCA lista');
  });

  it('certificado vencido es aviso; esperando certificado es dato', () => {
    expect(
      contenidoDeOrganizacion(lectura({ arca: arca({ estado: 'CERTIFICADO_VENCIDO' }) })).avisos,
    ).toEqual(['certificado de ARCA vencido']);
    expect(
      contenidoDeOrganizacion(lectura({ arca: arca({ estado: 'ESPERANDO_CERTIFICADO' }) })).datos,
    ).toContain('ARCA espera certificado');
  });

  it('lecturas secundarias caídas: sus datos no van', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: null, invitaciones: null, sedes: null, arca: null }),
    );
    expect(c.datos).toEqual(['CUIT 30-71234567-8']);
    expect(c.avisos).toEqual([]);
  });

  it('si falla solo una de admins/sedes, la otra queda sola', () => {
    expect(contenidoDeOrganizacion(lectura({ sedes: null })).datos[0]).toBe('2 admins');
  });

  it('cero se dice "sin"', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: [], sedes: [] }));
    expect(c.datos.slice(0, 2)).toEqual(['sin admins', 'sin sedes']);
  });

  it('con mucho que avisar, máximo dos avisos', () => {
    const c = contenidoDeOrganizacion(
      lectura({
        datos: { name: 'K' },
        invitaciones: [{ estado: 'PENDIENTE' }],
        arca: arca({ estado: 'CERTIFICADO_VENCIDO' }),
      }),
    );
    expect(c.avisos).toEqual(['1 invitación sin aceptar', 'falta razón social y CUIT']);
  });
});

describe('cuitConGuiones', () => {
  it('agrega guiones, respeta los que ya están y deja intacto lo que no es un CUIT', () => {
    expect(cuitConGuiones('30712345678')).toBe('30-71234567-8');
    expect(cuitConGuiones('30-71234567-8')).toBe('30-71234567-8');
    expect(cuitConGuiones('123')).toBe('123');
  });
});
