import { HttpRequest, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_CONVENIO_MANAGE } from '../../../../core/models/permisos';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS, rutaPlanes } from '../../../../core/testing/rutas-api';
import { PlanesDeFinanciador } from './planes-de-financiador';

const FINANCIADOR = { id: 10, codigo: 'OSDE', nombre: 'OSDE', tipo: 'PREPAGA', estado: 'ACTIVO' };
const PLANES = rutaPlanes(10);
const VIGENTE = {
  id: 100,
  codigo: 'PLAN_210',
  nombre: 'Plan 210',
  vigenciaDesde: '2026-01-01',
  vigenciaHasta: '2026-12-31',
  copago: 1500,
  moneda: 'ARS',
  requiereAutorizacion: true,
  requiereCredencial: false,
  estado: 'ACTIVO',
  vigente: true,
  version: 3,
};

describe('PlanesDeFinanciador', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PlanesDeFinanciador],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lista los planes con desde y hasta en dd/mm/aaaa y los requisitos tildados', async () => {
    const fixture = await montar();
    const html = fixture.nativeElement as HTMLElement;
    const celdas = [...html.querySelectorAll('tbody tr td')].map((td) => td.textContent?.trim());

    expect(celdas).toContain('01/01/2026');
    expect(celdas).toContain('31/12/2026');
    // Pide autorización y no credencial: un tilde solo.
    expect(html.querySelectorAll('tbody .tilde-redondo').length).toBe(1);
    expect(html.textContent).toContain('Activo');
    expect(html.textContent).not.toContain('vigente');
  });

  it('un plan activo que ya venció va en rojo y dice cuándo', async () => {
    const fixture = await montar([{ ...VIGENTE, vigenciaHasta: '2026-01-31', vigente: false }]);
    const fila = (fixture.nativeElement as HTMLElement).querySelector('tbody tr')!;

    expect(fila.classList).toContain('fila-plan--fuera-de-fecha');
    expect(fila.textContent).toContain('Venció el 31/01/2026');
  });

  it('agrega varios planes y los crea de a uno, sin repetir uno existente', async () => {
    const fixture = await montar();

    pulsar(fixture, 'Agregar planes');
    escribir(fixture, '#alta-plan-nuevo-nombre', 'plan 210');
    pulsar(fixture, 'Agregar');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Ya hay un plan con ese nombre',
    );
    escribir(fixture, '#alta-plan-nuevo-nombre', 'Familiar');
    pulsar(fixture, 'Agregar');
    escribir(fixture, '#alta-plan-nuevo-nombre', 'Joven');
    enviar(fixture);

    const esAlta = (peticion: HttpRequest<unknown>) =>
      peticion.method === 'POST' && peticion.url === PLANES;
    const primero = httpMock.expectOne(esAlta);
    expect(primero.request.body).toEqual(expect.objectContaining({ codigo: 'FAMILIAR' }));
    primero.flush({ ...VIGENTE, id: 101 });
    const segundo = httpMock.expectOne(esAlta);
    expect(segundo.request.body).toEqual(expect.objectContaining({ codigo: 'JOVEN' }));
    segundo.flush({ ...VIGENTE, id: 102 });
    httpMock.expectOne(esListado).flush([VIGENTE]);
    await fixture.whenStable();

    const [aviso] = TestBed.inject(AvisosStore).avisos();
    expect(aviso?.titulo).toBe('Planes dados de alta');
  });

  it('la edición manda sólo lo que cambió, con la versión', async () => {
    const fixture = await montar();

    pulsar(fixture, 'Editar');
    escribir(fixture, '#editar-plan-nombre', 'Plan 210 Plus');
    enviar(fixture);

    const edicion = httpMock.expectOne(
      (peticion: HttpRequest<unknown>) =>
        peticion.method === 'PUT' && peticion.url === `${PLANES}/100`,
    );
    expect(edicion.request.body).toEqual({ expectedVersion: 3, nombre: 'Plan 210 Plus' });
    edicion.flush(VIGENTE);
    httpMock.expectOne(esListado).flush([VIGENTE]);
    await fixture.whenStable();
  });

  async function montar(
    planes: unknown[] = [VIGENTE],
  ): Promise<ComponentFixture<PlanesDeFinanciador>> {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.expectOne(RUTA_PERMISOS_EFECTIVOS).flush({ permissions: [PERMISO_CONVENIO_MANAGE] });

    const fixture = TestBed.createComponent(PlanesDeFinanciador);
    fixture.componentRef.setInput('financiador', FINANCIADOR);
    fixture.detectChanges();
    httpMock.expectOne(esListado).flush(planes);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }
});

function esListado(peticion: HttpRequest<unknown>): boolean {
  return peticion.method === 'GET' && peticion.url === PLANES;
}

function pulsar(fixture: ComponentFixture<unknown>, etiqueta: string): void {
  const boton = [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find(
    (candidato) => (candidato.textContent ?? '').trim() === etiqueta,
  );
  if (boton === undefined) {
    throw new Error(`No existe el botón ${etiqueta}`);
  }
  boton.click();
  fixture.detectChanges();
}

function escribir(fixture: ComponentFixture<unknown>, selector: string, valor: string): void {
  const campo = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(selector);
  if (campo === null) {
    throw new Error(`No existe el campo ${selector}`);
  }
  campo.value = valor;
  campo.dispatchEvent(new Event('input'));
  fixture.detectChanges();
}

function enviar(fixture: ComponentFixture<unknown>): void {
  (fixture.nativeElement as HTMLElement)
    .querySelector<HTMLFormElement>('.panel-lateral form')
    ?.dispatchEvent(new Event('submit'));
  fixture.detectChanges();
}
