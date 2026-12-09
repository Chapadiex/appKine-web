import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideApi } from '../../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../../core/interceptors/error.interceptor';
import { nombreVisibleDePlan } from '../../../models/contratacion';
import { ResumenContratado } from './resumen-contratado';

describe('ResumenContratado', () => {
  let fixture: ComponentFixture<ResumenContratado>;
  let http: HttpTestingController;
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;

  async function abrir(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ResumenContratado);
    fixture.componentRef.setInput('centro', {
      id: 4,
      planCode: 'CRECIMIENTO',
      servicios: ['KINESIOLOGIA'],
    });
    fixture.componentRef.setInput('idDelBloque', 'resumen-4-contratado');
    await fixture.whenStable();
  }

  function pendientes(): {
    contratacion: ReturnType<typeof http.match>;
    ajustes: ReturnType<typeof http.match>;
  } {
    const todas = http.match(() => true);
    return {
      contratacion: todas.filter((r) => r.request.url.endsWith('/contratacion')),
      ajustes: todas.filter((r) => r.request.url.endsWith('/contratacion/ajustes')),
    };
  }

  it('muestra plan, servicios, IA y el cambio programado', async () => {
    await abrir();
    const { contratacion, ajustes } = pendientes();
    expect(contratacion.length).toBe(1);
    expect(ajustes.length).toBe(1);
    contratacion[0].flush({
      planCode: 'CRECIMIENTO',
      servicios: ['KINESIOLOGIA', 'ACTIVIDADES'],
      adicionales: ['IA'],
      maxPacientes: 20,
      maxProfesionales: 2,
      maxSedes: 1,
    });
    ajustes[0].flush({ cambioProgramado: { planCode: 'RED', rigeDesde: '2027-01-15' } });
    await fixture.whenStable();
    const texto = html().textContent ?? '';
    expect(texto).toContain('Kinesiología + Actividades');
    expect(texto).toContain('IA');
    expect(texto).toContain('Topes del plan');
    expect(texto).toContain('20 pacientes · 2 profesionales');
    expect(texto).toContain('1 sede');
    expect(texto).toContain(`pasa a Plan ${nombreVisibleDePlan('RED')} el 15/01`);
  });

  it('si fallan los ajustes, arma el bloque sin el dato del cambio', async () => {
    await abrir();
    const { contratacion, ajustes } = pendientes();
    contratacion[0].flush({ planCode: 'CRECIMIENTO', soloLectura: true });
    ajustes[0].flush({}, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    const texto = html().textContent ?? '';
    expect(texto).toContain('Kinesiología');
    expect(texto).toContain('en solo lectura');
    expect(texto).toContain('Sin topes');
    expect(texto).not.toContain('pasa a Plan');
    expect(html().querySelector('[role="alert"]')).toBeNull();
  });

  it('si falla la contratación, muestra el error', async () => {
    await abrir();
    const { contratacion } = pendientes();
    contratacion[0].flush({}, { status: 500, statusText: 'Error' });
    await fixture.whenStable();
    expect(html().querySelectorAll('[role="alert"]').length).toBe(2);
  });
});
