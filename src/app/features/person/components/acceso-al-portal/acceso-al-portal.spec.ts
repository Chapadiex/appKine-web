import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AccesoAlPortal } from './acceso-al-portal';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { provideApi } from '../../../../api/generated/provide-api';

const PERSONA = 7;
const URL = `/api/v1/personas/${PERSONA}/portal`;

describe('AccesoAlPortal', () => {
  let httpMock: HttpTestingController;
  let avisos: AvisosStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AccesoAlPortal],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    avisos = TestBed.inject(AvisosStore);
  });

  afterEach(() => httpMock.verify());

  async function montar(respuesta: object): Promise<ComponentFixture<AccesoAlPortal>> {
    const fixture = TestBed.createComponent(AccesoAlPortal);
    fixture.componentRef.setInput('personaId', PERSONA);
    fixture.detectChanges();
    expect(texto(fixture)).toContain('Leyendo el acceso al portal');
    httpMock.expectOne(URL).flush(respuesta);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<AccesoAlPortal>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const texto = (fixture: ComponentFixture<AccesoAlPortal>) =>
    (fixture.nativeElement as HTMLElement).textContent?.replace(/\s+/g, ' ') ?? '';

  function boton(fixture: ComponentFixture<AccesoAlPortal>, rotulo: string): HTMLButtonElement {
    const encontrado = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === rotulo);
    if (!encontrado) throw new Error(`No hay botón "${rotulo}"`);
    return encontrado;
  }

  it('sin invitar y sin impedimento ofrece invitar, y al invitar avisa', async () => {
    const fixture = await montar({ estado: 'SIN_INVITAR', email: 'ana@ejemplo.test' });
    expect(texto(fixture)).toContain('Sin invitar');
    const exito = vi.spyOn(avisos, 'exito');

    boton(fixture, 'Invitar al portal').click();
    const pedido = httpMock.expectOne(URL);
    expect(pedido.request.method).toBe('POST');
    pedido.flush({
      estado: 'INVITADO',
      email: 'ana@ejemplo.test',
      invitadoEn: '2026-11-30T12:00:00Z',
    });
    await estabilizar(fixture);

    expect(exito).toHaveBeenCalledWith('Invitación enviada');
    expect(texto(fixture)).toContain('Invitada');
    expect(texto(fixture)).toContain('ana@ejemplo.test');
  });

  it('con un impedimento lo explica y no ofrece invitar', async () => {
    const fixture = await montar({ estado: 'SIN_INVITAR', motivoSinInvitar: 'SIN_EMAIL' });
    expect(texto(fixture)).toContain('Sin correo: cargalo para poder invitarla.');
    expect(() => boton(fixture, 'Invitar al portal')).toThrow();
  });

  it('revocado muestra el motivo y vuelve a ofrecer invitar', async () => {
    const fixture = await montar({ estado: 'REVOCADO', revocadoMotivo: 'Pidió la baja' });
    expect(texto(fixture)).toContain('Sin acceso · Pidió la baja');
    expect(boton(fixture, 'Invitar al portal')).toBeTruthy();
    expect(() => boton(fixture, 'Quitar acceso')).toThrow();
  });

  it('invitada se puede reenviar', async () => {
    const fixture = await montar({ estado: 'INVITADO', invitadoEn: '2026-11-30T12:00:00Z' });
    boton(fixture, 'Reenviar invitación').click();
    httpMock
      .expectOne(`${URL}/reenvio`)
      .flush({ estado: 'INVITADO', invitadoEn: '2026-12-01T12:00:00Z' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Invitada');
  });

  it('con acceso: quitarlo pide motivo, lo manda y vuelve al estado sin acceso', async () => {
    const fixture = await montar({
      estado: 'ACTIVO',
      email: 'ana@ejemplo.test',
      activoDesde: '2026-11-01T12:00:00Z',
    });
    expect(texto(fixture)).toContain('Con acceso');

    boton(fixture, 'Quitar acceso').click();
    fixture.detectChanges();
    const confirmar = boton(fixture, 'Quitar acceso');
    expect(confirmar.disabled).toBe(true);

    // Volver cierra el paso sin pedir nada.
    boton(fixture, 'Volver').click();
    fixture.detectChanges();
    boton(fixture, 'Quitar acceso').click();
    fixture.detectChanges();

    const campo = (fixture.nativeElement as HTMLElement).querySelector(
      '#portal-motivo',
    ) as HTMLInputElement;
    campo.value = 'Pidió la baja';
    campo.dispatchEvent(new Event('input'));
    await estabilizar(fixture);

    boton(fixture, 'Quitar acceso').click();
    const pedido = httpMock.expectOne(`${URL}/revocacion`);
    expect(pedido.request.body).toEqual({ motivo: 'Pidió la baja' });
    pedido.flush({ estado: 'REVOCADO', revocadoMotivo: 'Pidió la baja' });
    await estabilizar(fixture);

    expect(texto(fixture)).toContain('Sin acceso · Pidió la baja');
  });

  it('un error del servidor se avisa y la pantalla sigue usable', async () => {
    const fixture = await montar({ estado: 'SIN_INVITAR' });
    const error = vi.spyOn(avisos, 'error');

    boton(fixture, 'Invitar al portal').click();
    httpMock.expectOne(URL).flush(null, { status: 500, statusText: 'Error' });
    await estabilizar(fixture);

    expect(error).toHaveBeenCalledWith('Portal del paciente', expect.anything());
    expect(boton(fixture, 'Invitar al portal').disabled).toBe(false);
  });
});
