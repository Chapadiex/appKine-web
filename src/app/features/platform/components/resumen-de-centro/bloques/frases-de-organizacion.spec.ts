import { describe, expect, it } from 'vitest';

import { ConfiguracionArca } from '../../../../../api/generated';
import { contenidoDeOrganizacion, LecturaDeOrganizacion } from './frases-de-organizacion';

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
    administradores: [
      { estado: 'ACTIVA', accountName: 'Laura Pérez', founder: true },
      { estado: 'ACTIVA', accountName: 'Juan Gómez' },
      { estado: 'REVOCADA', accountName: 'Ex Admin' },
    ],
    invitaciones: [],
    sedes: [{ active: true }, { active: true }, { active: true }, { active: false }] as never,
    arca: arca(),
    ...extra,
  }) as LecturaDeOrganizacion;

const alerta = (extra: Suelta) => contenidoDeOrganizacion(lectura(extra));

describe('contenidoDeOrganizacion', () => {
  it('centro completo: ok, razón social y admin fundador con "y 1 más"', () => {
    const c = contenidoDeOrganizacion(lectura());
    expect(c.estado).toEqual({ tono: 'ok', texto: 'Completa' });
    expect(c.renglones).toEqual(['Kinesio Norte SRL', 'admin Laura Pérez y 1 más']);
  });

  it('un solo admin activo: sin "y N más"; prefiere al fundador aunque no sea el primero', () => {
    const uno = contenidoDeOrganizacion(
      lectura({ administradores: [{ estado: 'ACTIVA', accountName: 'Laura Pérez' }] }),
    );
    expect(uno.renglones[1]).toBe('admin Laura Pérez');
    const fundador = contenidoDeOrganizacion(
      lectura({
        administradores: [
          { estado: 'ACTIVA', accountName: 'Juan Gómez' },
          { estado: 'ACTIVA', accountName: 'Laura Pérez', founder: true },
        ],
      }),
    );
    expect(fundador.renglones[1]).toBe('admin Laura Pérez y 1 más');
  });

  it('admin sin nombre resuelto: cuenta sin inventar el nombre', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: [{ estado: 'ACTIVA' }] }));
    expect(c.renglones[1]).toBe('1 admin');
  });

  it('sin poder leer admins: sedes y punto de ARCA', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: null, sedes: [{ active: true }, { active: false }] }),
    );
    expect(c.renglones).toEqual(['Kinesio Norte SRL', '1 sede · ARCA punto 4']);
  });

  it('sin admins, sedes ni ARCA legibles: solo la razón social', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: null, sedes: null, arca: null }));
    expect(c.estado.tono).toBe('ok');
    expect(c.renglones).toEqual(['Kinesio Norte SRL']);
  });

  it('ARCA lista sin punto de venta no inventa el número', () => {
    const c = contenidoDeOrganizacion(
      lectura({ administradores: null, sedes: null, arca: arca({ puntoVenta: null }) }),
    );
    expect(c.renglones).toEqual(['Kinesio Norte SRL']);
  });

  it('sin razón social ni CUIT: "Faltan datos" y qué falta', () => {
    const c = alerta({ datos: { name: 'Kinesio Norte' } });
    expect(c.estado).toEqual({ tono: 'alerta', texto: 'Faltan datos' });
    expect(c.renglones).toEqual(['falta razón social y CUIT']);
  });

  it('falta solo el CUIT', () => {
    const c = alerta({ datos: { name: 'K', legalName: 'K SRL', taxId: '  ' } });
    expect(c.renglones).toEqual(['falta CUIT']);
  });

  it('invitaciones sin aceptar: "Revisar", singular y plural', () => {
    const una = alerta({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'ACEPTADA' }] });
    expect(una.estado).toEqual({ tono: 'alerta', texto: 'Revisar' });
    expect(una.renglones).toEqual(['1 invitación sin aceptar']);
    expect(
      alerta({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'PENDIENTE' }] }).renglones,
    ).toEqual(['2 invitaciones sin aceptar']);
  });

  it('sin admins activos es faltante; con la lectura caída no se inventa', () => {
    expect(alerta({ administradores: [{ estado: 'REVOCADA' }] }).renglones).toEqual([
      'sin admins activos',
    ]);
    expect(alerta({ administradores: [] }).renglones).toEqual(['sin admins activos']);
    expect(alerta({ administradores: null }).estado.tono).toBe('ok');
  });

  it('certificado vencido es faltante; esperando certificado no', () => {
    const c = alerta({ arca: arca({ estado: 'CERTIFICADO_VENCIDO' }) });
    expect(c.estado.texto).toBe('Revisar');
    expect(c.renglones).toEqual(['certificado de ARCA vencido']);
    expect(alerta({ arca: arca({ estado: 'ESPERANDO_CERTIFICADO' }) }).estado.tono).toBe('ok');
  });

  it('ARCA sin configurar: faltante solo si el centro factura solo', () => {
    const sin = { estado: 'SIN_CONFIGURAR', puntoVenta: null };
    const conFactura = alerta({ arca: arca({ ...sin, facturarCobrosAutomaticamente: true }) });
    expect(conFactura.renglones).toEqual(['ARCA sin configurar']);
    expect(alerta({ arca: arca(sin) }).estado.tono).toBe('ok');
  });

  it('con mucho que pedir: dos renglones, en orden de prioridad', () => {
    const c = alerta({
      datos: { name: 'K' },
      invitaciones: [{ estado: 'PENDIENTE' }],
      arca: arca({ estado: 'CERTIFICADO_VENCIDO' }),
    });
    expect(c.estado.texto).toBe('Faltan datos');
    expect(c.renglones).toEqual(['falta razón social y CUIT', '1 invitación sin aceptar']);
  });

  it('lecturas secundarias caídas: solo cuenta lo que se pudo leer', () => {
    const c = alerta({ administradores: null, invitaciones: null, sedes: null, arca: null });
    expect(c.estado.tono).toBe('ok');
  });
});
