import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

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

const GALENO = {
  id: 52,
  nombre: 'GALENO',
  tipo: 'PREPAGA',
  planes: [
    { id: 86, nombre: 'Azul 200' },
    { id: 87, nombre: 'Oro 440' },
  ],
};
const MAITLAND_CON_PRECIO = {
  practicaId: 3,
  codigo: 'KIN-03',
  nombre: 'Maitland',
  arancel: 10000,
  arancelVersion: 1,
};

describe('CargaDeArancelesPage', () => {
  let httpMock: HttpTestingController;

  function conRuta(parametros: Record<string, string>): void {
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: { snapshot: { queryParamMap: convertToParamMap(parametros) } },
    });
  }

  function entrar(): ReturnType<typeof TestBed.createComponent<CargaDeArancelesPage>> {
    // La ruta se fija antes de instanciar el módulo: recién acá se inyecta.
    httpMock = TestBed.inject(HttpTestingController);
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
    httpMock.expectOne('/api/v1/coberturas/financiadores').flush([GALENO]);
    return fixture;
  }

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
  });

  afterEach(() => httpMock?.verify());

  it('sin cobertura elegida no muestra prácticas', () => {
    conRuta({});
    const fixture = entrar();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('.aranceles__lista')).toBeNull();
    expect(html.textContent).toContain('Elegí la cobertura');
  });

  it('particular: lista todo el catálogo y aplica el mismo arancel a las elegidas', async () => {
    conRuta({ cobertura: 'particular' });
    const fixture = entrar();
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
    // Lo escrito en la fila de lote va solo a las elegidas.
    escribir(html, '#aranceles-lote-importe', '9000');
    fixture.detectChanges();
    expect(html.querySelector<HTMLInputElement>('#arancel-2')?.value).toBe('9000');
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

  it('obra social: el arancel es lo que paga en el plan; edita su regla o crea una de monto', async () => {
    conRuta({ financiador: '52', plan: '86' });
    const fixture = entrar();
    const conPrecio = [CON_ARANCEL, MAITLAND_CON_PRECIO];
    const regla = {
      id: 900,
      financiadorId: 52,
      planId: 86,
      practicaId: 1,
      consultorioId: null,
      tipo: 'MONTO',
      valor: 8000,
      version: 2,
      vigenciaDesde: '2026-11-01',
      vigente: true,
    };
    const leer = () => {
      httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
      httpMock
        .expectOne(
          (r) => r.url === '/api/v1/coberturas/practicas' && !r.params.has('financiadorId'),
        )
        .flush(conPrecio);
      const cubiertas = httpMock.expectOne(
        (r) => r.url === '/api/v1/coberturas/practicas' && r.params.has('financiadorId'),
      );
      expect(cubiertas.request.params.get('planId')).toBe('86');
      cubiertas.flush([{ ...CON_ARANCEL, pagaFinanciador: 8000 }]);
      httpMock.expectOne('/api/v1/financiadores/52/reglas-de-cobertura').flush([regla]);
    };
    leer();
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('form')?.getAttribute('aria-label')).toBe(
      'Aranceles de GALENO · Azul 200',
    );
    // Bobath no tiene precio particular: no se le puede cargar lo que paga la obra social.
    expect(html.querySelector('#arancel-2')).toBeNull();
    expect(html.textContent).toContain('Falta el precio particular');
    expect(html.querySelector<HTMLInputElement>('#elegir-2')?.disabled).toBe(true);

    escribir(html, '#arancel-1', '9000');
    escribir(html, '#arancel-3', '6000');
    fixture.detectChanges();
    html.querySelector('form')?.dispatchEvent(new Event('submit'));

    // En orden de la tabla: Maitland (nueva regla) y Sesión (su regla de monto, editada).
    const nueva = httpMock.expectOne(
      (r) => r.method === 'POST' && r.url === '/api/v1/financiadores/52/reglas-de-cobertura',
    );
    expect(nueva.request.body).toEqual(
      expect.objectContaining({ planId: 86, practicaId: 3, tipo: 'MONTO', valor: 6000 }),
    );
    nueva.flush({});
    const editada = httpMock.expectOne(
      (r) => r.method === 'PUT' && r.url === '/api/v1/financiadores/52/reglas-de-cobertura/900',
    );
    expect(editada.request.body).toEqual(
      expect.objectContaining({
        planId: 86,
        practicaId: 1,
        tipo: 'MONTO',
        valor: 9000,
        vigenciaDesde: '2026-11-01',
        expectedVersion: 2,
      }),
    );
    editada.flush({});
    leer();
    fixture.detectChanges();
    expect(html.textContent).toContain('Se guardaron 2 aranceles');
  });

  it('obra social: no deja que pague más que el precio particular', async () => {
    conRuta({ financiador: '52', plan: '86' });
    const fixture = entrar();
    httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
    httpMock
      .expectOne((r) => r.url === '/api/v1/coberturas/practicas' && !r.params.has('financiadorId'))
      .flush([CON_ARANCEL]);
    httpMock
      .expectOne((r) => r.url === '/api/v1/coberturas/practicas' && r.params.has('financiadorId'))
      .flush([]);
    httpMock.expectOne('/api/v1/financiadores/52/reglas-de-cobertura').flush([]);
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    escribir(html, '#arancel-1', '25000');
    fixture.detectChanges();
    html.querySelector('form')?.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(html.textContent).toContain('no puede pagar más que el precio particular');
  });

  it('obra social: en porcentaje y con tope; cambiar sólo el tope edita la regla', async () => {
    conRuta({ financiador: '52', plan: '86' });
    const fixture = entrar();
    const regla = {
      id: 900,
      financiadorId: 52,
      planId: 86,
      practicaId: 1,
      consultorioId: null,
      tipo: 'PORCENTAJE',
      valor: 60,
      limiteSesionesMensual: 10,
      version: 2,
      vigenciaDesde: '2026-11-01',
      vigente: true,
    };
    httpMock.expectOne((r) => r.url.includes('catalogo')).flush(CATALOGO);
    httpMock
      .expectOne((r) => r.url === '/api/v1/coberturas/practicas' && !r.params.has('financiadorId'))
      .flush([CON_ARANCEL, MAITLAND_CON_PRECIO]);
    httpMock
      .expectOne((r) => r.url === '/api/v1/coberturas/practicas' && r.params.has('financiadorId'))
      .flush([]);
    httpMock.expectOne('/api/v1/financiadores/52/reglas-de-cobertura').flush([regla]);
    await fixture.whenStable();
    fixture.detectChanges();
    const html = fixture.nativeElement as HTMLElement;
    expect(html.textContent).toContain('60 %');
    expect(html.textContent).toContain('Hasta 10 por mes');
    expect(html.querySelector<HTMLInputElement>('#tope-1')?.value).toBe('10');

    // Sesión: sólo cambia el tope. Maitland: 50 % con tope de 8.
    escribir(html, '#tope-1', '12');
    html
      .querySelectorAll<HTMLButtonElement>('.aranceles__unidad')
      .forEach((b) => b.getAttribute('aria-label')?.includes('Maitland') && b.click());
    escribir(html, '#arancel-3', '50');
    escribir(html, '#tope-3', '8');
    fixture.detectChanges();
    html.querySelector('form')?.dispatchEvent(new Event('submit'));

    const nueva = httpMock.expectOne((r) => r.method === 'POST');
    expect(nueva.request.body).toEqual(
      expect.objectContaining({
        practicaId: 3,
        tipo: 'PORCENTAJE',
        valor: 50,
        limiteSesionesMensual: 8,
      }),
    );
    nueva.flush({});
    const editada = httpMock.expectOne((r) => r.method === 'PUT');
    expect(editada.request.body).toEqual(
      expect.objectContaining({
        practicaId: 1,
        tipo: 'PORCENTAJE',
        valor: 60,
        limiteSesionesMensual: 12,
        expectedVersion: 2,
      }),
    );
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
