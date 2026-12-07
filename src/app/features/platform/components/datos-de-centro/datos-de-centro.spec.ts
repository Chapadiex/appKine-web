import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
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
const SEDE = {
  id: 11,
  name: 'Sede Centro',
  timezone: 'America/Argentina/Cordoba',
  version: 1,
  active: true,
};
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
  it('maneja invitaciones y sedes desde los botones de la plantilla', () => {
    const admins = crear('administradores');
    const raiz = admins.fixture.nativeElement as HTMLElement;
    const pulsar = (texto: string) => {
      [...raiz.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto)!.click();
      admins.fixture.detectChanges();
    };
    const enviar = (selector: string) => {
      raiz.querySelector(selector)!.dispatchEvent(new Event('submit'));
      admins.fixture.detectChanges();
    };

    pulsar('Reenviar');
    expect(admins.plataforma.reenviarInvitacionDeAdministradorEnPlataforma).toHaveBeenCalled();

    pulsar('Cambiar correo');
    pulsar('Volver');
    pulsar('Cambiar correo');
    admins.c.correoCorregido.setValue('otro@ejemplo.test');
    enviar('.lista__edicion');
    expect(
      admins.plataforma.cambiarCorreoDeInvitacionDeAdministradorEnPlataforma,
    ).toHaveBeenCalled();

    pulsar('Cancelar');
    pulsar('Volver');
    pulsar('Cancelar');
    admins.c.motivoDeCancelacion.setValue('Se equivocaron de correo');
    enviar('.lista__edicion');
    expect(admins.plataforma.cancelarInvitacionDeAdministradorEnPlataforma).toHaveBeenCalled();

    admins.c.correoNuevo.setValue('nuevo@ejemplo.test');
    enviar('form.invitar');
    expect(admins.plataforma.invitarAdministradorEnPlataforma).toHaveBeenCalled();
    TestBed.resetTestingModule();

    const sedes = crear('sedes');
    const raizSedes = sedes.fixture.nativeElement as HTMLElement;
    const pulsarEnSedes = (texto: string) => {
      [...raizSedes.querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === texto)!
        .click();
      sedes.fixture.detectChanges();
    };
    pulsarEnSedes('Editar');
    pulsarEnSedes('Volver');
    pulsarEnSedes('Editar');
    sedes.c.formSede.controls.name.setValue('Sede Norte');
    raizSedes.querySelector('.lista__edicion')!.dispatchEvent(new Event('submit'));
    expect(sedes.plataforma.editarSedeDeCentroEnPlataforma).toHaveBeenCalled();
  });

  it('guarda los datos desde el formulario y reintenta si la lectura falla', () => {
    const { fixture, plataforma, c } = crear('datos');
    const raiz = fixture.nativeElement as HTMLElement;
    c.formDatos.controls.name.setValue('Centro Dos');
    c.formDatos.markAsDirty();
    raiz.querySelector('form.datos__form')!.dispatchEvent(new Event('submit'));
    expect(plataforma.editarDatosDeCentroEnPlataforma).toHaveBeenCalled();

    plataforma.getDatosDeCentroEnPlataforma.mockReturnValue(throwError(() => new Error('caída')));
    c.leer();
    fixture.detectChanges();
    const reintentar = [...raiz.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Reintentar',
    );
    expect(reintentar).toBeTruthy();
    plataforma.getDatosDeCentroEnPlataforma.mockReturnValue(of(ORG));
    reintentar!.click();
    expect(plataforma.getDatosDeCentroEnPlataforma).toHaveBeenCalledTimes(3);
  });
});
