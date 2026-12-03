import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { CargaMasivaDeCoberturasPage } from './carga-masiva-de-coberturas-page';

const FINANCIADORES = '/api/v1/coberturas/financiadores';
const PRACTICAS = '/api/v1/coberturas/practicas';
const REGLAS = '/api/v1/financiadores/31/reglas-de-cobertura';

const OSDE = {
  id: 31,
  nombre: 'OSDE',
  tipo: 'PREPAGA',
  planes: [
    { id: 210, nombre: '210', conExcepcion: false },
    { id: 310, nombre: '310', conExcepcion: false },
  ],
  reglas: 1,
};
const SESION = {
  practicaId: 1,
  codigo: 'KIN-01',
  nombre: 'Sesión',
  servicioId: 7,
  servicioNombre: 'Kinesiología',
  arancel: 20000,
};
const HIDRO = { ...SESION, practicaId: 3, codigo: 'KIN-03', nombre: 'Hidrokinesia' };
/** Hidrokinesia ya tiene regla en el plan 210: se saltea sin pedirla. */
const EXISTENTE = {
  id: 9,
  financiadorId: 31,
  planId: 210,
  practicaId: 3,
  consultorioId: null,
  servicioId: 7,
  tipo: 'PORCENTAJE',
  valor: 40,
  vigenciaDesde: '2026-01-01',
  vigenciaHasta: null,
  vigente: true,
  version: 0,
};

describe('CargaMasivaDeCoberturasPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([{ path: 'carga', component: CargaMasivaDeCoberturasPage }]),
        provideApi(''),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('crea una regla por práctica y plan, copia el primer valor y saltea lo que ya tiene regla', async () => {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_CONVENIO_MANAGE] });

    const harness = await RouterTestingHarness.create('/carga?financiador=31');
    httpMock.expectOne(FINANCIADORES).flush([OSDE]);
    httpMock.expectOne((r) => r.url === PRACTICAS).flush([SESION, HIDRO]);
    httpMock.expectOne(REGLAS).flush([EXISTENTE]);
    harness.detectChanges();
    const html = harness.routeNativeElement as HTMLElement;

    expect(html.querySelectorAll('.carga-masiva__grilla tbody tr').length).toBe(2);
    const todas = [...html.querySelectorAll<HTMLLabelElement>('.carga-masiva__todas')][0];
    todas.querySelector('input')?.click();
    const tipo = html.querySelector<HTMLSelectElement>('#tipo-0');
    tipo!.value = 'MONTO';
    tipo!.dispatchEvent(new Event('change'));
    harness.detectChanges();
    const valor = html.querySelector<HTMLInputElement>('#valor-0');
    valor!.value = '5000';
    valor!.dispatchEvent(new Event('input'));
    pulsar(html, 'Copiar el primero a todos');
    harness.detectChanges();
    expect(html.querySelector<HTMLInputElement>('#valor-1')?.value).toBe('5000');

    html.querySelector('form')?.dispatchEvent(new Event('submit'));
    const esAlta = (r: HttpRequest<unknown>) => r.method === 'POST' && r.url === REGLAS;
    const primero = httpMock.expectOne(esAlta);
    expect(primero.request.body).toEqual(
      expect.objectContaining({
        servicioId: 7,
        practicaId: 1,
        planId: 210,
        tipo: 'MONTO',
        valor: 5000,
      }),
    );
    primero.flush({ id: 20 });
    httpMock.expectOne(esAlta).flush({ id: 21 });
    const tercero = httpMock.expectOne(esAlta);
    expect(tercero.request.body).toEqual(expect.objectContaining({ practicaId: 3, planId: 310 }));
    tercero.flush(
      { type: 'https://akine.app/problems/regla-cobertura-solapada', status: 409 },
      { status: 409, statusText: 'Conflict' },
    );
    httpMock.expectOne(REGLAS).flush([]);
    harness.detectChanges();

    const texto = html.textContent ?? '';
    expect(texto).toContain('Se cargaron 2 reglas');
    expect(texto).toContain('Se saltearon 2');
    expect(texto).toContain('Hidrokinesia · 210');
  });
});

function pulsar(html: HTMLElement, etiqueta: string): void {
  [...html.querySelectorAll('button')]
    .find((b) => (b.textContent ?? '').trim() === etiqueta)
    ?.click();
}
