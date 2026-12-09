import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PlataformaService } from '../../../../../api/generated';
import { ResumenOrganizacion } from './resumen-organizacion';

function montar(sobre: Record<string, unknown> = {}) {
  const servicio = {
    getDatosDeCentroEnPlataforma: vi.fn(() =>
      of({ name: 'K', legalName: 'K SRL', taxId: '30712345678' }),
    ),
    listAdministradoresDeCentroEnPlataforma: vi.fn(() =>
      of([{ estado: 'ACTIVA', accountName: 'Laura Pérez' }]),
    ),
    listInvitacionesDeAdministradorEnPlataforma: vi.fn(() => of([])),
    listSedesDeCentroEnPlataforma: vi.fn(() => of([{ active: true }])),
    getArcaEnPlataforma: vi.fn(() => of({ estado: 'LISTA', puntoVenta: 4 })),
    ...sobre,
  };
  TestBed.configureTestingModule({
    providers: [{ provide: PlataformaService, useValue: servicio }],
  });
  const fixture = TestBed.createComponent(ResumenOrganizacion);
  fixture.componentRef.setInput('centro', { id: 4, name: 'K' });
  fixture.componentRef.setInput('idDelBloque', 'c4-organizacion');
  fixture.detectChanges();
  return {
    fixture,
    servicio,
    texto: () => (fixture.nativeElement as HTMLElement).textContent ?? '',
  };
}

describe('ResumenOrganizacion', () => {
  it('muestra razón social, admin y ARCA', () => {
    const { texto } = montar();
    expect(texto()).toContain('K SRL');
    expect(texto()).toContain('Admin: Laura Pérez');
    expect(texto()).toContain('ARCA punto de venta 4');
    expect(texto()).toContain('Datos');
  });

  it('con invitación pendiente el atajo es Administradores', () => {
    const { texto } = montar({
      listInvitacionesDeAdministradorEnPlataforma: vi.fn(() => of([{ estado: 'PENDIENTE' }])),
    });
    expect(texto()).toContain('Revisar');
    expect(texto()).toContain('1 invitación sin aceptar');
    expect(texto()).toContain('Admins');
  });

  it('si falla una lectura secundaria, el resto se muestra', () => {
    const { texto } = montar({
      getArcaEnPlataforma: vi.fn(() => throwError(() => new Error('500'))),
    });
    expect(texto()).toContain('K SRL');
    expect(texto()).toContain('Admin: Laura Pérez');
  });

  it('si fallan los datos, error del bloque y Reintentar vuelve a leer', () => {
    let fallar = true;
    const { fixture, servicio, texto } = montar({
      getDatosDeCentroEnPlataforma: vi.fn(() =>
        fallar
          ? throwError(() => new Error('caído'))
          : of({ name: 'K', legalName: 'K SRL', taxId: '1' }),
      ),
    });
    expect(texto()).toContain('Reintentar');
    fallar = false;
    const boton = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.includes('Reintentar'));
    boton?.click();
    fixture.detectChanges();
    expect(servicio.getDatosDeCentroEnPlataforma).toHaveBeenCalledTimes(2);
    expect(texto()).toContain('K SRL');
  });
});
