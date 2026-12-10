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

const textos = (c: ReturnType<typeof contenidoDeOrganizacion>) => c.renglones.map((r) => r.texto);

describe('contenidoDeOrganizacion', () => {
  it('centro completo: razón social, admin fundador con "y 1 más" y punto de venta', () => {
    const c = contenidoDeOrganizacion(lectura());
    expect(c.titular).toBe('Kinesio Norte SRL');
    expect(c.atencion).toBeFalsy();
    expect(textos(c)).toEqual(['Admin: Laura Pérez y 1 más', 'ARCA punto de venta 4']);
    expect(c.renglones.some((r) => r.aviso)).toBe(false);
  });

  it('un solo admin activo: sin "y N más"; prefiere al fundador aunque no sea el primero', () => {
    const uno = contenidoDeOrganizacion(
      lectura({ administradores: [{ estado: 'ACTIVA', accountName: 'Laura Pérez' }] }),
    );
    expect(uno.renglones[0].texto).toBe('Admin: Laura Pérez');
    const fundador = contenidoDeOrganizacion(
      lectura({
        administradores: [
          { estado: 'ACTIVA', accountName: 'Juan Gómez' },
          { estado: 'ACTIVA', accountName: 'Laura Pérez', founder: true },
        ],
      }),
    );
    expect(fundador.renglones[0].texto).toBe('Admin: Laura Pérez y 1 más');
  });

  it('admin sin nombre resuelto: cuenta sin inventar el nombre', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: [{ estado: 'ACTIVA' }] }));
    expect(c.renglones[0].texto).toBe('1 admin');
  });

  it('sin poder leer admins: lo que haya (ARCA configurado, o sedes si no hay ARCA)', () => {
    const sinPunto = contenidoDeOrganizacion(
      lectura({ administradores: null, arca: arca({ puntoVenta: null }) }),
    );
    expect(textos(sinPunto)).toEqual(['ARCA configurado']);
    const sinArca = contenidoDeOrganizacion(
      lectura({ administradores: null, arca: null, sedes: [{ active: true }, { active: false }] }),
    );
    expect(textos(sinArca)).toEqual(['1 sede']);
  });

  it('sin admins, sedes ni ARCA legibles: solo la razón social', () => {
    const c = contenidoDeOrganizacion(lectura({ administradores: null, sedes: null, arca: null }));
    expect(c.atencion).toBeFalsy();
    expect(c.titular).toBe('Kinesio Norte SRL');
    expect(c.renglones).toEqual([]);
  });

  it('sin ARCA y con admin: admin y sedes', () => {
    const c = contenidoDeOrganizacion(lectura({ arca: null }));
    expect(textos(c)).toEqual(['Admin: Laura Pérez y 1 más', '3 sedes']);
  });

  it('sin razón social ni CUIT: "Faltan datos" en atención, aviso y renglón neutro', () => {
    const c = alerta({ datos: { name: 'Kinesio Norte' } });
    expect(c.titular).toBe('Faltan datos');
    expect(c.atencion).toBe(true);
    expect(c.renglones).toEqual([
      { texto: 'Falta razón social y CUIT', aviso: true },
      { texto: '2 admins · 3 sedes' },
    ]);
  });

  it('falta solo el CUIT', () => {
    const c = alerta({ datos: { name: 'K', legalName: 'K SRL', taxId: '  ' } });
    expect(c.renglones[0]).toEqual({ texto: 'Falta CUIT', aviso: true });
  });

  it('invitaciones sin aceptar: "Revisar", singular y plural', () => {
    const una = alerta({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'ACEPTADA' }] });
    expect(una.titular).toBe('Revisar');
    expect(una.atencion).toBe(true);
    expect(una.renglones[0]).toEqual({ texto: '1 invitación sin aceptar', aviso: true });
    expect(
      alerta({ invitaciones: [{ estado: 'PENDIENTE' }, { estado: 'PENDIENTE' }] }).renglones[0]
        .texto,
    ).toBe('2 invitaciones sin aceptar');
  });

  it('sin admins activos es faltante y "Faltan datos"; con la lectura caída no se inventa', () => {
    const c = alerta({ administradores: [{ estado: 'REVOCADA' }] });
    expect(c.titular).toBe('Faltan datos');
    expect(c.renglones[0]).toEqual({ texto: 'Sin admins activos', aviso: true });
    expect(alerta({ administradores: [] }).renglones[0].texto).toBe('Sin admins activos');
    expect(alerta({ administradores: null }).atencion).toBeFalsy();
  });

  it('certificado vencido es faltante; esperando certificado no', () => {
    const c = alerta({ arca: arca({ estado: 'CERTIFICADO_VENCIDO' }) });
    expect(c.titular).toBe('Revisar');
    expect(c.renglones[0]).toEqual({ texto: 'Certificado de ARCA vencido', aviso: true });
    expect(alerta({ arca: arca({ estado: 'ESPERANDO_CERTIFICADO' }) }).atencion).toBeFalsy();
  });

  it('ARCA sin configurar: faltante solo si el centro factura solo', () => {
    const sin = { estado: 'SIN_CONFIGURAR', puntoVenta: null };
    const conFactura = alerta({ arca: arca({ ...sin, facturarCobrosAutomaticamente: true }) });
    expect(conFactura.renglones[0]).toEqual({ texto: 'ARCA sin configurar', aviso: true });
    expect(alerta({ arca: arca(sin) }).atencion).toBeFalsy();
  });

  it('con mucho que pedir: dos avisos, en orden de prioridad, sin renglón neutro', () => {
    const c = alerta({
      datos: { name: 'K' },
      invitaciones: [{ estado: 'PENDIENTE' }],
      arca: arca({ estado: 'CERTIFICADO_VENCIDO' }),
    });
    expect(c.titular).toBe('Faltan datos');
    expect(c.renglones).toEqual([
      { texto: 'Falta razón social y CUIT', aviso: true },
      { texto: '1 invitación sin aceptar', aviso: true },
    ]);
  });

  it('lecturas secundarias caídas: solo cuenta lo que se pudo leer', () => {
    const c = alerta({ administradores: null, invitaciones: null, sedes: null, arca: null });
    expect(c.atencion).toBeFalsy();
  });
});
