import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { CargaDeArancelesPage } from './carga-de-aranceles-page';

const CON_ARANCEL = {
  practicaId: 1,
  codigo: 'KIN-01',
  nombre: 'Sesión',
  arancel: 20000,
  arancelVersion: 4,
};
const CATALOGO = {
  content: [
    { id: 1, codigo: 'KIN-01', name: 'Sesión' },
    { id: 2, codigo: 'KIN-02', name: 'Bobath' },
    { id: 3, codigo: 'KIN-03', name: 'Maitland' },
  ],
  page: 0,
  totalPages: 1,
};

describe('CargaDeArancelesPage', () => {
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [CargaDeArancelesPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('lista todo el catálogo y aplica el mismo arancel a las elegidas, sin servicio', async () => {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_CONVENIO_MANAGE] });

    const fixture = TestBed.createComponent(CargaDeArancelesPage);
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
    httpMock.expectOne((r) => r.url === '/api/v1/coberturas/practicas').flush([CON_ARANCEL]);
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelectorAll('.aranceles__lista tbody tr').length).toBe(3);
    expect(html.textContent).toContain('2 sin arancel');

    // Bobath y Maitland a $ 9000; la Sesión, de 20000 a 21000 escribiéndolo en su renglón.
    marcar(html, '#elegir-2');
    marcar(html, '#elegir-3');
    fixture.detectChanges();
    escribir(html, '#aranceles-lote-importe', '9000');
    fixture.detectChanges();
    pulsar(html, 'Aplicar');
    escribir(html, '#arancel-1', '21000');
    fixture.detectChanges();
    expect(html.querySelector<HTMLInputElement>('#arancel-3')?.value).toBe('9000');

    html.querySelector('form')?.dispatchEvent(new Event('submit'));
    const esArancel = (r: HttpRequest<unknown>) => r.url.endsWith('/arancel');
    // Se guardan en el orden de la tabla: Bobath, Maitland, Sesión.
    const bobath = httpMock.expectOne(esArancel);
    expect(bobath.request.url).toContain('/practicas/2/');
    expect(bobath.request.body).toEqual({ arancel: 9000 });
    bobath.flush({});
    httpMock.expectOne(esArancel).flush({});
    const sesion = httpMock.expectOne(esArancel);
    expect(sesion.request.body).toEqual({ arancel: 21000, expectedVersion: 4 });
    sesion.flush({});

    httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
    httpMock.expectOne((r) => r.url === '/api/v1/coberturas/practicas').flush([CON_ARANCEL]);
    fixture.detectChanges();
    expect(html.textContent).toContain('Se guardaron 3 aranceles');
  });
});

function marcar(html: HTMLElement, selector: string): void {
  html.querySelector<HTMLInputElement>(selector)?.click();
}

function escribir(html: HTMLElement, selector: string, valor: string): void {
  const campo = html.querySelector<HTMLInputElement>(selector)!;
  campo.value = valor;
  campo.dispatchEvent(new Event('input'));
}

function pulsar(html: HTMLElement, etiqueta: string): void {
  [...html.querySelectorAll('button')]
    .find((b) => (b.textContent ?? '').trim() === etiqueta)
    ?.click();
}
