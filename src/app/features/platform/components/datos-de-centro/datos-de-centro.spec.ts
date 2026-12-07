import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { PlataformaService } from '../../../../api/generated';
import { DatosDeCentro } from './datos-de-centro';

const ORG = {
  id: 7,
  name: 'Centro Uno',
  slug: 'centro-uno',
  timezone: 'America/Argentina/Cordoba',
  version: 3,
};
const SEDE = { id: 11, name: 'Sede Centro', timezone: 'America/Argentina/Cordoba', version: 1 };
const INVITACION = { id: 21, email: 'admin@ejemplo.test', expiresAt: '2026-12-20T12:00:00Z' };

function crear(parte: 'datos' | 'administradores' | 'sedes') {
  const plataforma = {
    getDatosDeCentroEnPlataforma: vi.fn(() => of(ORG)),
    listSedesDeCentroEnPlataforma: vi.fn(() => of([SEDE])),
    listAdministradoresDeCentroEnPlataforma: vi.fn(() => of([])),
    listInvitacionesDeAdministradorEnPlataforma: vi.fn(() => of([INVITACION])),
    editarDatosDeCentroEnPlataforma: vi.fn(() => of({ ...ORG, name: 'Centro Dos', version: 4 })),
    invitarAdministradorEnPlataforma: vi.fn(() => of({ id: 22, email: 'nuevo@ejemplo.test' })),
    reenviarInvitacionDeAdministradorEnPlataforma: vi.fn(() => of({ ...INVITACION, id: 23 })),
    cambiarCorreoDeInvitacionDeAdministradorEnPlataforma: vi.fn(() =>
      of({ ...INVITACION, id: 24, email: 'otro@ejemplo.test' }),
    ),
    cancelarInvitacionDeAdministradorEnPlataforma: vi.fn(() => of({})),
    editarSedeDeCentroEnPlataforma: vi.fn(() => of({ ...SEDE, name: 'Sede Norte', version: 2 })),
  };
  TestBed.configureTestingModule({
    imports: [DatosDeCentro],
    providers: [{ provide: PlataformaService, useValue: plataforma }],
  });
  const fixture = TestBed.createComponent(DatosDeCentro);
  fixture.componentRef.setInput('orgId', ORG.id);
  fixture.componentRef.setInput('parte', parte);
  fixture.detectChanges();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { fixture, plataforma, c: fixture.componentInstance as any };
}

describe('DatosDeCentro (pestañas del panel de plataforma)', () => {
  it('lee los datos y guarda los cambios con la versión leída', () => {
    const { fixture, plataforma, c } = crear('datos');
    const texto = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(texto).toContain('Datos de la organización');
    expect(texto).not.toContain('Administradores');

    const renombrado = vi.fn();
    fixture.componentInstance.renombrado.subscribe(renombrado);
    c.formDatos.controls.name.setValue('Centro Dos');
    c.formDatos.markAsDirty();
    c.guardarDatos();

    expect(plataforma.editarDatosDeCentroEnPlataforma).toHaveBeenCalledWith(
      expect.objectContaining({
        orgId: 7,
        updateOrganizationRequest: expect.objectContaining({ name: 'Centro Dos', version: 3 }),
      }),
    );
    expect(renombrado).toHaveBeenCalledWith('Centro Dos');
  });

  it('maneja las invitaciones de administrador', () => {
    const { fixture, plataforma, c } = crear('administradores');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('admin@ejemplo.test');

    c.correoNuevo.setValue('nuevo@ejemplo.test');
    c.invitar();
    expect(plataforma.invitarAdministradorEnPlataforma).toHaveBeenCalled();

    c.reenviar(INVITACION);
    expect(plataforma.reenviarInvitacionDeAdministradorEnPlataforma).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 7, invitacionId: 21 }),
    );

    c.empezarCorreccion({ ...INVITACION, id: 23 });
    c.correoCorregido.setValue('otro@ejemplo.test');
    c.corregirCorreo({ ...INVITACION, id: 23 });
    expect(plataforma.cambiarCorreoDeInvitacionDeAdministradorEnPlataforma).toHaveBeenCalled();

    c.empezarCancelacion({ ...INVITACION, id: 24 });
    c.motivoDeCancelacion.setValue('Ya no trabaja en el centro');
    c.cancelar({ ...INVITACION, id: 24 });
    expect(plataforma.cancelarInvitacionDeAdministradorEnPlataforma).toHaveBeenCalled();
    expect(typeof c.vence(INVITACION)).toBe('string');
  });

  it('corrige nombre y zona de una sede', () => {
    const { fixture, plataforma, c } = crear('sedes');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Sede Centro');

    c.editarSede(SEDE);
    c.formSede.controls.name.setValue('Sede Norte');
    c.guardarSede(SEDE);
    expect(plataforma.editarSedeDeCentroEnPlataforma).toHaveBeenCalledWith(
      expect.objectContaining({ orgId: 7, consultorioId: 11 }),
    );
    expect(c.etiquetaDeZona('America/Argentina/Cordoba')).toBeTruthy();
  });
});
