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
  servicioId: 7,
  servicioNombre: 'Kinesiología',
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

  it('lista todo el catálogo, aplica un arancel a las elegidas y pide el servicio de las nuevas', async () => {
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
    httpMock
      .expectOne((r) => r.url.endsWith('/catalogo') || r.url.includes('catalogo'))
      .flush(CATALOGO);
    httpMock.expectOne((r) => r.url === '/api/v1/coberturas/practicas').flush([CON_ARANCEL]);
    httpMock
      .expectOne((r) => r.url.includes('servicios'))
      .flush([
        { id: 7, nombre: 'Kinesiología' },
        { id: 8, nombre: 'Fisioterapia' },
      ]);
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelectorAll('.aranceles__lista tbody tr').length).toBe(3);
    expect(html.textContent).toContain('2 sin arancel');

    // Bobath y Maitland, $ 9000 a las dos; el servicio sólo a Bobath.
    marcar(html, '#elegir-2');
    marcar(html, '#elegir-3');
    fixture.detectChanges();
    escribir(html, '#aranceles-lote-importe', '9000');
    fixture.detectChanges();
    pulsar(html, 'Aplicar');
    fixture.detectChanges();
    elegir(html, '#servicio-2', '8');
    fixture.detectChanges();

    html.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(html.textContent).toContain('Maitland: elegí el servicio al que pertenece.');
    httpMock.expectNone((r) => r.method === 'PUT');

    elegir(html, '#servicio-3', '7');
    fixture.detectChanges();
    html.querySelector('form')?.dispatchEvent(new Event('submit'));
    const esArancel = (r: HttpRequest<unknown>) => r.url.endsWith('/arancel');
    const bobath = httpMock.expectOne(esArancel);
    expect(bobath.request.url).toContain('/practicas/2/');
    expect(bobath.request.body).toEqual({ arancel: 9000, servicioId: 8 });
    bobath.flush({});
    const maitland = httpMock.expectOne(esArancel);
    expect(maitland.request.body).toEqual({ arancel: 9000, servicioId: 7 });
    maitland.flush({});

    httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
    httpMock.expectOne((r) => r.url === '/api/v1/coberturas/practicas').flush([CON_ARANCEL]);
    httpMock.expectOne((r) => r.url.includes('servicios')).flush([]);
    fixture.detectChanges();
    expect(html.textContent).toContain('Se guardaron 2 aranceles');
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

function elegir(html: HTMLElement, selector: string, valor: string): void {
  const campo = html.querySelector<HTMLSelectElement>(selector)!;
  campo.value = valor;
  campo.dispatchEvent(new Event('change'));
}

function pulsar(html: HTMLElement, etiqueta: string): void {
  [...html.querySelectorAll('button')]
    .find((b) => (b.textContent ?? '').trim() === etiqueta)
    ?.click();
}
