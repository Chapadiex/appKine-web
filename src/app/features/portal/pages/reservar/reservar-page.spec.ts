import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { PortalStore } from '../../portal.store';
import { ReservarPage } from './reservar-page';

const SIN_PRACTICAS = 'no tiene prácticas para reservar';

describe('ReservarPage', () => {
  const api = { listarOfertasDelPortal: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [ReservarPage],
      providers: [
        provideRouter([]),
        { provide: PortalDelPacienteService, useValue: api },
        { provide: PortalStore, useValue: { cargar: vi.fn() } },
      ],
    });
  });

  async function montar(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ReservarPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('sin prácticas ofrecidas avisa que el centro no tiene prácticas para reservar', async () => {
    api.listarOfertasDelPortal.mockReturnValue(of([]));

    const raiz = await montar();

    expect(raiz.textContent).toContain(SIN_PRACTICAS);
    expect(raiz.querySelector('[role="alert"]')).toBeNull();
  });

  it('si la lista no se pudo cargar muestra sólo el error, no que el centro no tiene prácticas', async () => {
    api.listarOfertasDelPortal.mockReturnValue(
      throwError(
        () =>
          new AkineHttpError(
            403,
            {
              type: 'https://akine/problems/portal-sin-acceso',
              title: 'Sin acceso al portal',
              status: 403,
            },
            false,
          ),
      ),
    );

    const raiz = await montar();

    expect(raiz.querySelector('[role="alert"]')).not.toBeNull();
    expect(raiz.textContent).not.toContain(SIN_PRACTICAS);
    expect(raiz.querySelector('#paso-practica')).toBeNull();
  });
});
