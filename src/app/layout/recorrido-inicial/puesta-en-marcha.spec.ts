import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { CalendarioDeSedeService } from '../../api/generated/api/calendario-de-sede.service';
import { ColaboradoresService } from '../../api/generated/api/colaboradores.service';
import { DisponibilidadProfesionalService } from '../../api/generated/api/disponibilidad-profesional.service';
import { FinanciadoresYPlanesService } from '../../api/generated/api/financiadores-y-planes.service';
import { ServiciosYOfertasService } from '../../api/generated/api/servicios-y-ofertas.service';
import { PERMISO_TENANT_READ } from '../../core/models/permisos';
import { ContratacionStore } from '../../core/services/contratacion.store';
import { PermissionsStore } from '../../core/services/permissions.store';
import { TenantContextStore } from '../../core/services/tenant-context.store';
import { PuestaEnMarcha } from './puesta-en-marcha';

@Component({ template: '' })
class Destino {}

describe('PuestaEnMarcha', () => {
  const calendario = { getCalendarioSede: vi.fn() };
  const colaboradores = { listMemberships: vi.fn() };
  const disponibilidad = { listBloquesDisponibilidad: vi.fn() };
  const ofertas = { listOfertas: vi.fn() };
  const financiadores = { listFinanciadores: vi.fn() };
  let kinesiologia = true;
  let permisos: string[];
  let contexto: { org: number | null; sede: number | null };

  beforeEach(() => {
    vi.clearAllMocks();
    kinesiologia = true;
    permisos = [PERMISO_TENANT_READ];
    contexto = { org: 5, sede: 7 };
    calendario.getCalendarioSede.mockReturnValue(of({ horarioGeneral: [{}] }));
    colaboradores.listMemberships.mockReturnValue(
      of({
        content: [
          { id: 1, roleCode: 'PROFESIONAL' },
          { id: 2, roleCode: 'ADMINISTRATIVO' },
        ],
      }),
    );
    disponibilidad.listBloquesDisponibilidad.mockReturnValue(of([{}]));
    ofertas.listOfertas.mockReturnValue(of([{ precioBase: 1000 }]));
    financiadores.listFinanciadores.mockReturnValue(of([]));
  });

  function montar(pagadoHasta: string | null | 'sin-dato' = '2027-01-01') {
    TestBed.configureTestingModule({
      imports: [PuestaEnMarcha],
      providers: [
        provideRouter([{ path: '**', component: Destino }]),
        { provide: CalendarioDeSedeService, useValue: calendario },
        { provide: ColaboradoresService, useValue: colaboradores },
        { provide: DisponibilidadProfesionalService, useValue: disponibilidad },
        { provide: ServiciosYOfertasService, useValue: ofertas },
        { provide: FinanciadoresYPlanesService, useValue: financiadores },
        {
          provide: TenantContextStore,
          useValue: {
            organizationId: signal(contexto.org),
            consultorioId: signal(contexto.sede),
          },
        },
        {
          provide: ContratacionStore,
          useValue: {
            contratacion: signal(pagadoHasta === 'sin-dato' ? null : { pagadoHasta }),
            tiene: () => kinesiologia,
          },
        },
        { provide: PermissionsStore, useValue: { tiene: (p: string) => permisos.includes(p) } },
      ],
    });
    const fixture = TestBed.createComponent(PuestaEnMarcha);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function pasos(raiz: HTMLElement): string[] {
    return [...raiz.querySelectorAll('.puesta__texto')].map((p) => p.textContent!.trim());
  }

  it('marca lo hecho y dice qué falta', () => {
    const raiz = montar();
    expect(raiz.querySelector('.puesta__resumen')!.textContent).toBe('4 de 5');
    const lista = pasos(raiz);
    expect(lista[0]).toContain('Hecho');
    expect(lista[1]).toContain('Hecho');
    expect(lista[2]).toContain('Hecho');
    expect(lista[3]).toContain('Falta: una obra social');
    expect(lista[4]).toContain('Hecho');
    expect(disponibilidad.listBloquesDisponibilidad).toHaveBeenCalledWith({
      consultorioId: 7,
      membershipId: 1,
    });
  });

  it('sin kinesiología no pide obras sociales; sin profesionales ni pago, faltan', () => {
    kinesiologia = false;
    colaboradores.listMemberships.mockReturnValue(of({ content: [] }));
    ofertas.listOfertas.mockReturnValue(of([{ precioBase: null }]));
    const raiz = montar(null);
    const lista = pasos(raiz);
    expect(lista).toHaveLength(4);
    expect(lista[1]).toContain('Falta: un profesional');
    expect(lista[2]).toContain('Falta: una actividad');
    expect(lista[3]).toContain('Falta: el pago del plan');
    expect(disponibilidad.listBloquesDisponibilidad).not.toHaveBeenCalled();
  });

  // Quien administra solo la sede no puede abrir la suscripción (`tenant:read`): no se le ofrece.
  it('sin tenant:read no ofrece el paso de la suscripción', () => {
    permisos = [];
    const lista = pasos(montar());
    expect(lista).toHaveLength(4);
    expect(lista.join(' ')).not.toContain('Suscripción');
  });

  it('un listado que falla deja el paso sin marca, no pendiente', () => {
    calendario.getCalendarioSede.mockReturnValue(throwError(() => new Error('403')));
    colaboradores.listMemberships.mockReturnValue(throwError(() => new Error('red')));
    ofertas.listOfertas.mockReturnValue(throwError(() => new Error('red')));
    financiadores.listFinanciadores.mockReturnValue(throwError(() => new Error('red')));
    const raiz = montar('sin-dato');
    expect(raiz.querySelector('.puesta__resumen')!.textContent).toBe('0 de 5');
    expect(raiz.querySelectorAll('.puesta__marca--falta')).toHaveLength(0);
    expect(raiz.querySelectorAll('.puesta__marca--hecho')).toHaveLength(0);
  });

  it('elegir un paso avisa para cerrar la guía', () => {
    montar();
    let avisos = 0;
    const componente = TestBed.createComponent(PuestaEnMarcha);
    componente.componentInstance.navega.subscribe(() => avisos++);
    componente.detectChanges();
    (componente.nativeElement as HTMLElement)
      .querySelector<HTMLAnchorElement>('.puesta__paso')!
      .click();
    expect(avisos).toBe(1);
  });

  it('sin sede elegida no consulta nada', () => {
    contexto = { org: 5, sede: null };
    const raiz = montar();
    expect(raiz.querySelectorAll('.puesta__paso')).toHaveLength(0);
    expect(calendario.getCalendarioSede).not.toHaveBeenCalled();
  });
});
