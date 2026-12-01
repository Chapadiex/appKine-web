import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { PresentacionesPage } from './presentaciones-page';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { provideApi } from '../../../../api/generated/provide-api';

const CONSULTORIO = 3;
const BASE = `/api/v1/consultorios/${CONSULTORIO}`;

const LOTE = {
  id: 77,
  numero: 12,
  estado: 'PRESENTADA',
  financiadorId: 10,
  financiadorNombre: 'OSDE Sintetica',
  periodoDesde: '2026-09-01',
  periodoHasta: '2026-09-30',
  moneda: 'ARS',
  totalPresentado: 24000,
  saldo: 24000,
};

/**
 * Bandeja de presentaciones (M21). Cubre lo que decide comportamiento: que los filtros viajen al
 * servidor, que la cuenta corriente aparezca solo con un financiador elegido, y que abrir un
 * borrador lleve al detalle del lote creado.
 */
describe('PresentacionesPage', () => {
  let httpMock: HttpTestingController;
  let tenantContext: TenantContextStore;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PresentacionesPage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    tenantContext = TestBed.inject(TenantContextStore);
  });

  afterEach(() => httpMock.verify());

  it('lista los lotes de la sede con estado e importes', async () => {
    const fixture = await montar([LOTE]);

    const texto = contenido(fixture);
    expect(texto).toContain('N.º 12');
    expect(texto).toContain('OSDE Sintetica');
    expect(texto).toContain('Presentada');
    expect(texto).toContain('01/09/2026 al 30/09/2026');
    expect(texto).toContain('24.000,00');
    // Patron de listado (UX-14): el contador en la barra de la misma tarjeta que la tabla.
    const barra = (fixture.nativeElement as HTMLElement).querySelector(
      '.filtros-barra__resultados',
    );
    expect(barra?.textContent?.trim()).toBe('1 lote');
    expect(barra?.closest('section.tarjeta')?.querySelector('table')).not.toBeNull();
  });

  it('pagina de a 10 con el pie estándar y ordena por columna en el cliente', async () => {
    const lotes = Array.from({ length: 12 }, (_, i) => ({
      ...LOTE,
      id: i + 1,
      numero: i + 1,
      saldo: 100 * (12 - i),
    }));
    const fixture = await montar(lotes);
    const raiz = fixture.nativeElement as HTMLElement;

    expect(raiz.querySelectorAll('tbody tr')).toHaveLength(10);
    expect(contenido(fixture)).toContain('Mostrando 1–10 de 12');

    Array.from(raiz.querySelectorAll<HTMLButtonElement>('th button'))
      .find((b) => b.textContent?.trim() === 'Saldo')!
      .click();
    fixture.detectChanges();
    expect(raiz.querySelector('tbody tr td')?.textContent?.trim()).toBe('N.º 12');
  });

  it('filtrar por financiador manda el filtro al servidor y muestra sus liquidaciones y pagos', async () => {
    const fixture = await montar([]);
    expect(contenido(fixture)).toContain('Todavía no hay lotes de presentación');

    elegir(fixture, '#filtro-financiador', '10');
    elegir(fixture, '#filtro-estado', 'BORRADOR');
    escribir(fixture, '#filtro-q', ' 0001-123 ');
    enviar(fixture, 0);

    const busqueda = httpMock.expectOne(
      (p) => p.url === `${BASE}/presentaciones` && p.params.get('financiadorId') === '10',
    );
    expect(busqueda.request.params.get('estado')).toBe('BORRADOR');
    // El numero de factura o de lote va como `q` (DP-45), y no cuenta como filtro avanzado.
    expect(busqueda.request.params.get('q')).toBe('0001-123');
    expect(contenido(fixture)).toContain('2 activos');
    busqueda.flush([LOTE]);
    httpMock
      .expectOne(`${BASE}/financiadores/10/cuenta-corriente`)
      .flush({ financiadorNombre: 'OSDE Sintetica', lotes: 3, saldo: 5000.5 });
    // El aviso de cierre de mes: lo que todavia no entro en ningun lote de ese financiador.
    const pendientes = httpMock.expectOne(
      (p) => p.url === `${BASE}/prestaciones-elegibles` && p.params.get('financiadorId') === '10',
    );
    expect(pendientes.request.params.get('limite')).toBe('200');
    pendientes.flush([
      { id: 1, saldo: 7000 },
      { id: 2, saldo: 7000 },
    ]);
    await estabilizar(fixture);

    expect(contenido(fixture)).toContain('Liquidaciones y pagos de OSDE Sintetica');
    expect(contenido(fixture)).toContain('5.000,50');
    expect(contenido(fixture)).toContain('Pendientes de presentar');
    expect(contenido(fixture)).toContain('2 prestaciones');
    expect(contenido(fixture)).toContain('14.000,00');
  });

  it('sin lotes con los filtros lo dice y ofrece limpiarlos', async () => {
    const fixture = await montar([]);
    elegir(fixture, '#filtro-estado', 'BORRADOR');
    enviar(fixture, 0);
    httpMock.expectOne((p) => p.url === `${BASE}/presentaciones`).flush([]);
    await estabilizar(fixture);
    expect(contenido(fixture)).toContain('No hay lotes con esos filtros');

    Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        'app-estado-vacio button',
      ),
    )
      .find((b) => b.textContent?.trim() === 'Limpiar filtros')!
      .click();
    const limpia = httpMock.expectOne((p) => p.url === `${BASE}/presentaciones`);
    expect(limpia.request.params.get('estado')).toBeNull();
    limpia.flush([]);
  });

  it('abrir un borrador lo crea y lleva al detalle del lote', async () => {
    const fixture = await montar([]);
    const router = TestBed.inject(Router);
    const navegar = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    abrirAlta(fixture);
    elegir(fixture, '#alta-financiador', '10');
    escribir(fixture, '#alta-desde', '2026-09-01');
    escribir(fixture, '#alta-hasta', '2026-09-30');
    enviar(fixture, 1);

    const alta = httpMock.expectOne(
      (p) => p.method === 'POST' && p.url === `${BASE}/presentaciones`,
    );
    expect(alta.request.body).toEqual({
      financiadorId: 10,
      moneda: 'ARS',
      periodoDesde: '2026-09-01',
      periodoHasta: '2026-09-30',
    });
    alta.flush({ ...LOTE, id: 91, estado: 'BORRADOR' });
    await estabilizar(fixture);

    expect(navegar).toHaveBeenCalledWith(['/presentaciones', 91]);
  });

  it('no pide nada con el alta incompleta o con el periodo al reves', async () => {
    const fixture = await montar([]);

    abrirAlta(fixture);
    enviar(fixture, 1);
    expect(contenido(fixture)).toContain('Elegí a qué financiador se presenta.');

    elegir(fixture, '#alta-financiador', '10');
    escribir(fixture, '#alta-desde', '2026-09-30');
    escribir(fixture, '#alta-hasta', '2026-09-01');
    enviar(fixture, 1);
    await estabilizar(fixture);

    httpMock.expectNone((p) => p.method === 'POST');
    expect(contenido(fixture)).toContain('El periodo termina antes de empezar');
  });

  it('sin convenio:read lista los lotes igual y explica por que no puede abrir uno', async () => {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(PresentacionesPage);
    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/financiadores')
      .flush(
        { type: 'https://akine.app/problems/forbidden', status: 403 },
        { status: 403, statusText: 'Forbidden' },
      );
    httpMock
      .expectOne((p: HttpRequest<unknown>) => p.url === `${BASE}/presentaciones`)
      .flush([LOTE]);
    await estabilizar(fixture);

    expect(contenido(fixture)).toContain('No tenés permiso para consultar los financiadores');
    expect(contenido(fixture)).toContain('OSDE');
  });

  it('sin sede en el contexto no pide lotes y manda al selector', async () => {
    const fixture = TestBed.createComponent(PresentacionesPage);
    fixture.detectChanges();
    httpMock.expectOne('/api/v1/financiadores').flush([]);
    await estabilizar(fixture);

    httpMock.expectNone(`${BASE}/presentaciones`);
    expect(contenido(fixture)).toContain('Elegir contexto');
  });

  it(
    'no tiene violaciones de accesibilidad con lotes listados',
    async () => {
      const fixture = await montar([LOTE]);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  // ------------------------------------------------------------------------------------

  async function montar(lotes: object[]): Promise<ComponentFixture<PresentacionesPage>> {
    tenantContext.select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: CONSULTORIO,
      consultorioName: 'Sede Centro',
    });
    const fixture = TestBed.createComponent(PresentacionesPage);
    fixture.detectChanges();
    httpMock
      .expectOne('/api/v1/financiadores')
      .flush([{ id: 10, nombre: 'OSDE Sintetica', estado: 'ACTIVO' }]);
    httpMock
      .expectOne((p: HttpRequest<unknown>) => p.url === `${BASE}/presentaciones`)
      .flush(lotes);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<PresentacionesPage>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function contenido(fixture: ComponentFixture<PresentacionesPage>): string {
    return (fixture.nativeElement as HTMLElement).textContent ?? '';
  }

  function elegir(fixture: ComponentFixture<PresentacionesPage>, selector: string, valor: string) {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>(
      selector,
    )!;
    campo.value = valor;
    campo.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function escribir(
    fixture: ComponentFixture<PresentacionesPage>,
    selector: string,
    valor: string,
  ) {
    const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector)!;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  /** El alta vive en un panel lateral que se abre desde "Nuevo lote" (refactor UX/UI). */
  function abrirAlta(fixture: ComponentFixture<PresentacionesPage>) {
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button'))
      .find((b) => b.textContent?.trim() === 'Nuevo lote')!
      .click();
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<PresentacionesPage>, indice: number) {
    const forms = (fixture.nativeElement as HTMLElement).querySelectorAll('form');
    forms[indice].dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  }
});
