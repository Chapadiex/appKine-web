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
  it('centro completo: razón social, CUIT, equipo y ARCA, sin marca ni avisos', () => {
    const c = contenidoDeOrganizacion(lectura());
    expect(c.titular).toBe('Kinesio Norte SRL');
    expect(c.bajada).toBe('CUIT 30-71234567-8');
    expect(c.estado).toBeNull();
    expect(c.frases).toEqual([
      { texto: '2 administradores y 3 sedes.' },
      { texto: 'ARCA configurado, punto de venta 4.' },
    ]);
  });

  it('singular: 1 administrador y 1 sede', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: [{ estado: 'ACTIVA' }], sedes: [{ active: true }] as never }),
    );
    expect(c.frases[0].texto).toBe('1 administrador y 1 sede.');
  });

  it('una invitación sin aceptar va primero como aviso y marca "1 pendiente"', () => {
    const c = contenidoDeOrganizacion(
      lectura({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'ACEPTADA' }] }),
    );
    expect(c.frases[0]).toEqual({
      texto: 'Una invitación de administrador sin aceptar.',
      aviso: true,
    });
    expect(c.estado).toEqual({ texto: '1 pendiente', tono: 'suspendida' });
  });

  it('varias invitaciones en plural', () => {
    const c = contenidoDeOrganizacion(
      lectura({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'PENDIENTE', vencida: true }] }),
    );
    expect(c.frases[0].texto).toBe('2 invitaciones de administrador sin aceptar.');
  });

  it('sin razón social ni CUIT: titular con el nombre y aviso de lo que falta', () => {
    const c = contenidoDeOrganizacion(lectura({ datos: { name: 'Kinesio Norte' } }));
    expect(c.titular).toBe('Kinesio Norte');
    expect(c.bajada).toBeNull();
    expect(c.frases[0]).toEqual({ texto: 'Falta completar razón social y CUIT.', aviso: true });
  });

  it('falta solo el CUIT', () => {
    const c = contenidoDeOrganizacion(
      lectura({ datos: { name: 'K', legalName: 'K SRL', taxId: '  ' } }),
    );
    expect(c.frases[0].texto).toBe('Falta completar CUIT.');
  });

  it('usa el nombre del listado si los datos no traen ninguno', () => {
    expect(
      contenidoDeOrganizacion(lectura({ datos: {}, nombreDelCentro: 'Del listado' })).titular,
    ).toBe('Del listado');
  });

  it('ARCA sin configurar: aviso solo si el centro factura solo', () => {
    const sin = arca({ estado: 'SIN_CONFIGURAR', puntoVenta: null });
    const conAviso = contenidoDeOrganizacion(
      lectura({
        arca: arca({
          estado: 'SIN_CONFIGURAR',
          puntoVenta: null,
          facturarCobrosAutomaticamente: true,
        }),
      }),
    );
    expect(conAviso.frases[0]).toEqual({ texto: 'ARCA sin configurar.', aviso: true });
    const sinAviso = contenidoDeOrganizacion(lectura({ arca: sin }));
    expect(sinAviso.frases.at(-1)).toEqual({ texto: 'ARCA sin configurar.' });
    expect(sinAviso.estado).toBeNull();
  });

  it('ARCA configurado sin punto de venta no inventa el número', () => {
    const c = contenidoDeOrganizacion(lectura({ arca: arca({ puntoVenta: null }) }));
    expect(c.frases.at(-1)?.texto).toBe('ARCA configurado.');
  });

  it('certificado vencido es aviso; esperando certificado no', () => {
    expect(
      contenidoDeOrganizacion(lectura({ arca: arca({ estado: 'CERTIFICADO_VENCIDO' }) })).frases[0],
    ).toEqual({ texto: 'El certificado de ARCA está vencido.', aviso: true });
    expect(
      contenidoDeOrganizacion(
        lectura({ arca: arca({ estado: 'ESPERANDO_CERTIFICADO' }) }),
      ).frases.at(-1)?.texto,
    ).toBe('ARCA espera el certificado.');
  });

  it('lecturas secundarias caídas: sus frases no van', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: null, invitaciones: null, sedes: null, arca: null }),
    );
    expect(c.frases).toEqual([]);
    expect(c.estado).toBeNull();
  });

  it('si falla solo una de administradores/sedes, la otra queda sola', () => {
    expect(contenidoDeOrganizacion(lectura({ sedes: null })).frases[0].texto).toBe(
      '2 administradores.',
    );
  });

  it('cero se dice en palabras', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: [], sedes: [] }));
    expect(c.frases[0].texto).toBe('Ningún administrador y ninguna sede.');
  });

  it('con mucho que avisar, máximo tres frases y los avisos primero; la marca cuenta todos', () => {
    const c = contenidoDeOrganizacion(
      lectura({
        datos: { name: 'K' },
        invitaciones: [{ estado: 'PENDIENTE' }],
        arca: arca({ estado: 'CERTIFICADO_VENCIDO' }),
      }),
    );
    expect(c.frases).toHaveLength(3);
    expect(c.frases.every((f) => f.aviso)).toBe(true);
    expect(c.estado?.texto).toBe('3 pendientes');
  });
});

describe('cuitConGuiones', () => {
  it('agrega guiones, respeta los que ya están y deja intacto lo que no es un CUIT', () => {
    expect(cuitConGuiones('30712345678')).toBe('30-71234567-8');
    expect(cuitConGuiones('30-71234567-8')).toBe('30-71234567-8');
    expect(cuitConGuiones('123')).toBe('123');
  });
});
