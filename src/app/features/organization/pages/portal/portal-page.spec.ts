import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { PortalDelPacienteConfiguracionService } from '../../../../api/generated/api/portal-del-paciente-configuracion.service';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { PortalPage } from './portal-page';

const CONFIG = {
  habilitado: false,
  invitarAlActivar: true,
  anticipacionMinimaHoras: 2,
  cancelacionHastaHoras: 24,
  maxTurnosFuturos: 3,
  diasHaciaAdelante: 30,
  ofertasReservables: [],
  ofertasElegibles: [
    { ofertaId: 1, nombre: 'Kinesiología general', consultorioNombre: 'Sede Centro' },
    { ofertaId: 2, nombre: 'Drenaje linfático', consultorioNombre: 'Sede Centro' },
  ],
  version: 4,
};

describe('PortalPage', () => {
  const api = {
    getConfiguracionDelPortal: vi.fn(),
    getInvitacionEnBloque: vi.fn(),
    updateConfiguracionDelPortal: vi.fn(),
    iniciarInvitacionEnBloque: vi.fn(),
  };
  const avisos = { exito: vi.fn(), error: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    api.getConfiguracionDelPortal.mockReturnValue(of(CONFIG));
    api.getInvitacionEnBloque.mockReturnValue(of(null));
    TestBed.configureTestingModule({
      imports: [PortalPage],
      providers: [
        { provide: PortalDelPacienteConfiguracionService, useValue: api },
        { provide: AvisosStore, useValue: avisos },
        { provide: TenantContextStore, useValue: { organizationId: signal(5) } },
      ],
    });
  });

  async function montar() {
    const fixture = TestBed.createComponent(PortalPage);
    fixture.detectChanges();
    for (let i = 0; i < 3; i++) {
      await fixture.whenStable();
      await Promise.resolve();
      fixture.detectChanges();
    }
    return { fixture, raiz: fixture.nativeElement as HTMLElement };
  }

  function alternar(input: HTMLInputElement) {
    input.checked = !input.checked;
    input.dispatchEvent(new Event('change'));
  }

  it('muestra el estado, cambia reglas y servicios y guarda con la versión leída', async () => {
    api.updateConfiguracionDelPortal.mockReturnValue(of({ ...CONFIG, habilitado: true }));
    const { fixture, raiz } = await montar();

    expect(raiz.textContent).toContain('Apagado');
    expect(raiz.textContent).toContain('Sin reservas desde el portal');
    expect(raiz.textContent).toContain('Primero guardá el portal habilitado.');

    const interruptores = [...raiz.querySelectorAll<HTMLInputElement>('input[role="switch"]')];
    alternar(interruptores[0]!); // Portal habilitado
    alternar(interruptores[1]!); // Invitar al dar de alta
    alternar(interruptores[2]!); // Kinesiología general
    const anticipacion = raiz.querySelector<HTMLInputElement>('#portal-anticipacion')!;
    anticipacion.value = '6';
    anticipacion.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Habilitado');
    expect(raiz.textContent).toContain('1 de 2');

    alternar(interruptores[2]!);
    alternar(interruptores[2]!);
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.updateConfiguracionDelPortal).toHaveBeenCalledWith({
      orgId: 5,
      updateConfiguracionDelPortalRequest: expect.objectContaining({
        habilitado: true,
        invitarAlActivar: false,
        anticipacionMinimaHoras: 6,
        ofertasReservables: [1],
        version: 4,
      }),
    });
    expect(avisos.exito).toHaveBeenCalledWith('Portal del paciente guardado');
  });

  it('avisa si no puede guardar', async () => {
    api.updateConfiguracionDelPortal.mockReturnValue(throwError(() => new Error('409')));
    const { fixture, raiz } = await montar();
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(avisos.error).toHaveBeenCalledWith('No pudimos guardar el portal', {
      descripcion: undefined,
    });
  });

  it('invita a los pacientes actuales y muestra el resultado de la última vez', async () => {
    api.getConfiguracionDelPortal.mockReturnValue(of({ ...CONFIG, habilitado: true }));
    api.getInvitacionEnBloque.mockReturnValue(
      of({
        estado: 'TERMINADA',
        invitados: 4,
        salteadosSinEmail: 1,
        salteadosSinDocumento: 2,
        salteadosOtros: 0,
      }),
    );
    api.iniciarInvitacionEnBloque.mockReturnValue(throwError(() => new Error('red')));
    const { fixture, raiz } = await montar();
    expect(raiz.textContent).toContain('Última vez: 4 invitados');

    const boton = [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('Invitar a los pacientes actuales'),
    )!;
    boton.click();
    await fixture.whenStable();
    expect(api.iniciarInvitacionEnBloque).toHaveBeenCalledWith({ orgId: 5 });
    expect(avisos.error).toHaveBeenCalledWith('No pudimos invitar a los pacientes', {
      descripcion: undefined,
    });
  });

  it('si no puede leer la configuración ofrece reintentar', async () => {
    api.getConfiguracionDelPortal.mockReturnValue(throwError(() => new Error('red')));
    const { fixture, raiz } = await montar();
    expect(raiz.textContent).toContain('No pudimos leer la configuración.');

    api.getConfiguracionDelPortal.mockReturnValue(of(CONFIG));
    [...raiz.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Reintentar'))!
      .click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(raiz.querySelector('#portal-anticipacion')).not.toBeNull();
  });
});
