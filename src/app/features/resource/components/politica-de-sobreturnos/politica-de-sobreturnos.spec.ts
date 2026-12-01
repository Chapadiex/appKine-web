import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PERMISO_AGENDA_HORARIO } from '../../../../core/models/permisos';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { RUTA_PERMISOS_EFECTIVOS } from '../../../../core/testing/rutas-api';
import { PoliticaDeSobreturnos } from './politica-de-sobreturnos';

const POLITICA = '/api/v1/consultorios/3/agenda/politica';

/**
 * Sobreturnos de la sede (RQ-CAL-04). Lo que decide: "sin tope" y "ninguno" son decisiones distintas
 * —ausente y cero en el contrato—, se guarda con la version leida, y sin el permiso sobre la sede entera
 * la politica se lee pero no se cambia.
 */
describe('PoliticaDeSobreturnos', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PoliticaDeSobreturnos],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sin fila guardada dice que no hay tope y no ofrece guardar hasta que algo cambie', async () => {
    const fixture = await montar({ consultorioId: 3, version: 0 });

    expect(texto(fixture)).toContain('Hoy la sede no tiene tope');
    expect(radio(fixture, 'SIN_TOPE').checked).toBe(true);
    expect(boton(fixture, 'Guardar')?.disabled).toBe(true);
    expect(texto(fixture)).not.toContain('Hay un cambio sin guardar');
  });

  it('"hasta una cantidad" manda el numero con la version leida y muestra lo que quedo', async () => {
    const fixture = await montar({ consultorioId: 3, version: 0 });

    elegir(fixture, 'HASTA');
    escribirTope(fixture, '2');
    expect(texto(fixture)).toContain('Hay un cambio sin guardar');
    enviar(fixture);

    const guardado = httpMock.expectOne({ method: 'PUT', url: POLITICA });
    expect(guardado.request.body).toEqual({ maxSobreturnosPorFranja: 2, expectedVersion: 0 });
    guardado.flush({ consultorioId: 3, maxSobreturnosPorFranja: 2, version: 1 });
    await asentar(fixture);

    expect(texto(fixture)).toContain('Hoy la sede admite hasta 2 sobreturnos por horario.');
    expect(boton(fixture, 'Guardar')?.disabled).toBe(true);
  });

  it('"no admitir" manda cero, y volver a "sin tope" omite el campo', async () => {
    const fixture = await montar({ consultorioId: 3, maxSobreturnosPorFranja: 1, version: 4 });
    expect(texto(fixture)).toContain('Hoy la sede admite 1 sobreturno por horario.');
    expect(radio(fixture, 'HASTA').checked).toBe(true);

    elegir(fixture, 'NINGUNO');
    enviar(fixture);
    const cero = httpMock.expectOne({ method: 'PUT', url: POLITICA });
    expect(cero.request.body).toEqual({ maxSobreturnosPorFranja: 0, expectedVersion: 4 });
    cero.flush({ consultorioId: 3, maxSobreturnosPorFranja: 0, version: 5 });
    await asentar(fixture);
    expect(texto(fixture)).toContain('Hoy la sede no admite sobreturnos.');

    elegir(fixture, 'SIN_TOPE');
    enviar(fixture);
    const sinTope = httpMock.expectOne({ method: 'PUT', url: POLITICA });
    expect(sinTope.request.body).toEqual({ expectedVersion: 5 });
    sinTope.flush({ consultorioId: 3, version: 6 });
    await asentar(fixture);
    expect(texto(fixture)).toContain('Hoy la sede no tiene tope');
  });

  it('un tope fuera de 1 a 20 lo dice y no sale a la red', async () => {
    const fixture = await montar({ consultorioId: 3, version: 0 });

    elegir(fixture, 'HASTA');
    escribirTope(fixture, '21');
    expect(texto(fixture)).toContain('Escribí un número entre 1 y 20.');
    enviar(fixture);
    httpMock.expectNone({ method: 'PUT', url: POLITICA });

    escribirTope(fixture, '1.5');
    expect(boton(fixture, 'Guardar')?.disabled).toBe(true);
  });

  it('si el guardado falla lo dice y conserva lo elegido', async () => {
    const fixture = await montar({ consultorioId: 3, version: 0 });

    elegir(fixture, 'NINGUNO');
    enviar(fixture);
    httpMock.expectOne({ method: 'PUT', url: POLITICA }).flush(
      {
        type: 'https://akine.app/problems/concurrent-modification',
        title: 'Modificacion concurrente',
        status: 409,
        detail: 'Otra persona lo cambio',
      },
      { status: 409, statusText: 'Conflict' },
    );
    await asentar(fixture);

    expect(texto(fixture)).toContain('No pudimos guardar la política de sobreturnos');
    expect(radio(fixture, 'NINGUNO').checked).toBe(true);
  });

  it('si la lectura falla se puede reintentar', async () => {
    const fixture = crear([PERMISO_AGENDA_HORARIO]);
    httpMock
      .expectOne({ method: 'GET', url: POLITICA })
      .flush({ status: 500 }, { status: 500, statusText: 'Error' });
    await asentar(fixture);
    expect(texto(fixture)).toContain('No pudimos leer la política de sobreturnos');

    boton(fixture, 'Reintentar')?.click();
    httpMock.expectOne({ method: 'GET', url: POLITICA }).flush({ consultorioId: 3, version: 0 });
    await asentar(fixture);
    expect(texto(fixture)).toContain('Hoy la sede no tiene tope');
  });

  it('sin agenda:horario se lee en modo lectura: sin boton y con las opciones deshabilitadas', async () => {
    const fixture = await montar({ consultorioId: 3, maxSobreturnosPorFranja: 0, version: 2 }, []);

    expect(texto(fixture)).toContain('Hoy la sede no admite sobreturnos.');
    expect(texto(fixture)).toContain('Modo lectura');
    expect(boton(fixture, 'Guardar')).toBeUndefined();
    expect(raiz(fixture).querySelector('fieldset')?.disabled).toBe(true);
    enviar(fixture);
    httpMock.expectNone({ method: 'PUT', url: POLITICA });
  });

  it('sin sede elegida no consulta nada', async () => {
    const fixture = TestBed.createComponent(PoliticaDeSobreturnos);
    fixture.detectChanges();
    await asentar(fixture);

    httpMock.expectNone({ method: 'GET', url: POLITICA });
    expect(raiz(fixture).querySelector('form')).toBeNull();
  });

  function crear(permisos: readonly string[]): ComponentFixture<PoliticaDeSobreturnos> {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId: 3,
      consultorioName: 'Sede',
    });
    TestBed.inject(PermissionsStore).cargar().subscribe();
    httpMock.match(RUTA_PERMISOS_EFECTIVOS).forEach((p) => p.flush({ permissions: [...permisos] }));
    const fixture = TestBed.createComponent(PoliticaDeSobreturnos);
    fixture.detectChanges();
    return fixture;
  }

  async function montar(
    politica: object,
    permisos: readonly string[] = [PERMISO_AGENDA_HORARIO],
  ): Promise<ComponentFixture<PoliticaDeSobreturnos>> {
    const fixture = crear(permisos);
    httpMock.expectOne({ method: 'GET', url: POLITICA }).flush(politica);
    await asentar(fixture);
    return fixture;
  }

  function raiz(fixture: ComponentFixture<PoliticaDeSobreturnos>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function texto(fixture: ComponentFixture<PoliticaDeSobreturnos>): string {
    return (raiz(fixture).textContent ?? '').replace(/\s+/g, ' ');
  }

  function radio(
    fixture: ComponentFixture<PoliticaDeSobreturnos>,
    valor: string,
  ): HTMLInputElement {
    return raiz(fixture).querySelector(`input[type="radio"][value="${valor}"]`) as HTMLInputElement;
  }

  function elegir(fixture: ComponentFixture<PoliticaDeSobreturnos>, valor: string): void {
    const opcion = radio(fixture, valor);
    opcion.checked = true;
    opcion.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  function escribirTope(fixture: ComponentFixture<PoliticaDeSobreturnos>, valor: string): void {
    const campo = raiz(fixture).querySelector('#sobreturnos-tope') as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function enviar(fixture: ComponentFixture<PoliticaDeSobreturnos>): void {
    raiz(fixture)
      .querySelector('form')
      ?.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
  }

  function boton(
    fixture: ComponentFixture<PoliticaDeSobreturnos>,
    rotulo: string,
  ): HTMLButtonElement | undefined {
    return Array.from(raiz(fixture).querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === rotulo,
    );
  }

  async function asentar(fixture: ComponentFixture<PoliticaDeSobreturnos>): Promise<void> {
    await fixture.whenStable();
    fixture.detectChanges();
  }
});
