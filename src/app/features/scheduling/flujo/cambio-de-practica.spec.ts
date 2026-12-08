import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { provideApi } from '../../../api/generated/provide-api';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { CambioDePractica } from './cambio-de-practica';

const SEDE = '/api/v1/consultorios/3';

const OFERTAS = [
  {
    id: 10,
    nombreComercial: 'Sesión de kinesiología',
    duracionMinutos: 30,
    modalidad: 'INDIVIDUAL',
  },
  { id: 11, nombreComercial: 'Evaluación inicial', duracionMinutos: 45, modalidad: 'INDIVIDUAL' },
  { id: 12, nombreComercial: 'Yoga', duracionMinutos: 60, modalidad: 'GRUPAL' },
];

/**
 * Cambiar la práctica del turno desde la recepción: se ofrecen las prácticas de la sede menos la
 * actual (y nunca una actividad grupal), y el cambio viaja con la versión del turno.
 */
describe('CambioDePractica', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [CambioDePractica],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  function montar(): ComponentFixture<CambioDePractica> {
    const fixture = TestBed.createComponent(CambioDePractica);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('turno', {
      id: 7,
      version: 4,
      ofertaId: 10,
      practicaNombre: 'Sesión de kinesiología',
    });
    fixture.detectChanges();
    httpMock
      .expectOne((pedido) => pedido.method === 'GET' && pedido.url === `${SEDE}/ofertas`)
      .flush(OFERTAS);
    fixture.detectChanges();
    return fixture;
  }

  const elemento = (fixture: ComponentFixture<CambioDePractica>): HTMLElement =>
    fixture.nativeElement as HTMLElement;

  const confirmar = (fixture: ComponentFixture<CambioDePractica>): HTMLButtonElement =>
    [...elemento(fixture).querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Cambiar la práctica'),
    ) as HTMLButtonElement;

  function elegir(fixture: ComponentFixture<CambioDePractica>, valor: string): void {
    const select = elemento(fixture).querySelector('select') as HTMLSelectElement;
    select.value = valor;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('ofrece las otras prácticas de la sede y cambia con la versión del turno', () => {
    const fixture = montar();
    const opciones = [...elemento(fixture).querySelectorAll('option')].map((o) =>
      (o.textContent ?? '').trim(),
    );
    expect(opciones).toEqual(['Elegí la práctica nueva', 'Evaluación inicial · 45 min']);
    expect(elemento(fixture).textContent).toContain('Sesión de kinesiología');
    expect(confirmar(fixture).disabled).toBe(true);

    const cambiados: unknown[] = [];
    fixture.componentInstance.cambiado.subscribe((t) => cambiados.push(t));
    elegir(fixture, '11');
    confirmar(fixture).click();

    const pedido = httpMock.expectOne(`${SEDE}/turnos/7/practica`);
    expect(pedido.request.method).toBe('PUT');
    expect(pedido.request.body).toEqual({ ofertaId: 11, expectedVersion: 4 });
    pedido.flush({ id: 7, version: 5, ofertaId: 11 });
    expect(cambiados).toEqual([{ id: 7, version: 5, ofertaId: 11 }]);
  });

  it('con la atención cerrada muestra el motivo y no emite el cambio', () => {
    const fixture = montar();
    const cambiados: unknown[] = [];
    fixture.componentInstance.cambiado.subscribe((t) => cambiados.push(t));
    elegir(fixture, '11');
    confirmar(fixture).click();

    httpMock.expectOne(`${SEDE}/turnos/7/practica`).flush(
      {
        type: 'https://akine.app/problems/turno-con-atencion-cerrada',
        title: 'Turno con atención cerrada',
        status: 409,
        detail: 'La atención ya se cerró.',
      },
      { status: 409, statusText: 'Conflict' },
    );
    fixture.detectChanges();

    expect(cambiados).toEqual([]);
    expect(elemento(fixture).textContent).toContain('No pudimos cambiar la práctica');
    expect(confirmar(fixture).disabled).toBe(false);
  });

  it('sin otra práctica en la sede lo dice en vez de mostrar un selector vacío', () => {
    const fixture = TestBed.createComponent(CambioDePractica);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('turno', { id: 7, version: 4, ofertaId: 10, ofertaNombre: 'X' });
    fixture.detectChanges();
    httpMock.expectOne((p) => p.url === `${SEDE}/ofertas`).flush([OFERTAS[0]]);
    fixture.detectChanges();
    expect(elemento(fixture).textContent).toContain('no tiene otra práctica habilitada');
    expect(elemento(fixture).querySelector('select')).toBeNull();
  });
  it('volver avisa al panel y un error al leer las prácticas se muestra', () => {
    const fixture = montar();
    let volvio = false;
    fixture.componentInstance.volver.subscribe(() => (volvio = true));
    [...elemento(fixture).querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Volver')
      ?.click();
    expect(volvio).toBe(true);

    const otro = TestBed.createComponent(CambioDePractica);
    otro.componentRef.setInput('consultorioId', 3);
    otro.componentRef.setInput('turno', { id: 7, version: 4, ofertaId: 10 });
    otro.detectChanges();
    httpMock
      .expectOne((p) => p.url === `${SEDE}/ofertas`)
      .flush(null, { status: 500, statusText: 'Server Error' });
    otro.detectChanges();
    expect(otro.componentInstance['error']()).not.toBeNull();
  });
});
