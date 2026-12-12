import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ActividadesDeSesion, combinar } from './actividades-de-sesion';
import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';

const VALORES = '/api/v1/consultorios/3/sesiones/40/actividades';
const DEL_CASO = '/api/v1/consultorios/3/casos/9/actividades';

const ESCALERAS = { id: 4, casoId: 9, nombre: 'Subir escaleras', orden: 1, version: 0 };
const CORRER = { id: 5, casoId: 9, nombre: 'Correr', orden: 2, version: 0 };

/**
 * Las actividades del paciente en la sesion (0.239.0). Lo que importa: que cada toque mande la
 * lista COMPLETA (el PUT es un reemplazo), que dos toques seguidos no se crucen, que una sesion
 * cerrada solo se lea, y que los errores de la atencion entera suban a la pantalla.
 */
describe('ActividadesDeSesion', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ActividadesDeSesion],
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

  it('una escala de 0 a 10 por actividad del caso, con el valor ya registrado elegido', async () => {
    const fixture = await montar([ESCALERAS, CORRER], [{ actividadId: 5, valor: 6, orden: 2 }]);
    const escalas = (fixture.nativeElement as HTMLElement).querySelectorAll('app-escala');
    expect(escalas.length).toBe(2);
    expect(escalas[0].getAttribute('aria-label')).toBe(
      'Subir escaleras: de 0 (no puede) a 10 (como antes)',
    );
    expect(escalas[1].querySelector('[aria-pressed="true"]')?.textContent?.trim()).toBe('6');
    // Mas es mejor: el 10 va en verde y el 0 en rojo, al reves que el dolor.
    expect(escalas[0].querySelectorAll('button')[10].className).toContain('--bajo');
    expect(escalas[0].querySelectorAll('button')[0].className).toContain('--alto');
    expect(texto(fixture)).toContain('1 de 2 registradas');
  });

  it('tocar un valor guarda la lista completa; dos toques seguidos esperan su turno', async () => {
    const fixture = await montar([ESCALERAS, CORRER], [{ actividadId: 5, valor: 6, orden: 2 }]);
    tocar(fixture, 0, 3);
    const primero = httpMock.expectOne((r) => r.url === VALORES && r.method === 'PUT');
    expect(primero.request.body).toEqual({
      valores: [
        { actividadId: 4, valor: 3 },
        { actividadId: 5, valor: 6 },
      ],
    });
    expect(texto(fixture)).toContain('Guardando…');

    // Tocar el valor elegido lo borra; con un PUT en vuelo, el segundo espera.
    tocar(fixture, 1, 6);
    httpMock.expectNone((r) => r.url === VALORES && r.method === 'PUT');
    primero.flush([]);
    const segundo = httpMock.expectOne((r) => r.url === VALORES && r.method === 'PUT');
    expect(segundo.request.body).toEqual({ valores: [{ actividadId: 4, valor: 3 }] });
    segundo.flush([]);
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Guardado');
  });

  it('un 409 de sesión cerrada sube a la pantalla; otro error se muestra en el bloque', async () => {
    const fixture = await montar([ESCALERAS], []);
    const problemas: unknown[] = [];
    fixture.componentInstance.problema.subscribe((p) => problemas.push(p));

    tocar(fixture, 0, 5);
    httpMock
      .expectOne((r) => r.url === VALORES && r.method === 'PUT')
      .flush(
        { type: 'https://akine.app/problems/sesion-cerrada', status: 409 },
        { status: 409, statusText: 'C' },
      );
    await estabilizar(fixture);
    expect(problemas.length).toBe(1);

    tocar(fixture, 0, 7);
    httpMock
      .expectOne((r) => r.url === VALORES && r.method === 'PUT')
      .flush(
        {
          type: 'https://akine.app/problems/actividad-del-caso-no-accesible',
          status: 404,
          detail: 'La actividad no es del caso',
        },
        { status: 404, statusText: 'N' },
      );
    await estabilizar(fixture);
    expect(problemas.length).toBe(1);
    expect(texto(fixture)).toContain('No pudimos guardar las actividades');
  });

  it('un caso sin actividades lo dice en una línea y lleva al caso', async () => {
    const fixture = await montar([], [], { rutaDelCaso: '/historia-clinica/personas/7/casos/9' });
    expect(fixture.nativeElement.querySelector('app-escala')).toBeNull();
    expect(texto(fixture)).toContain('El caso no tiene actividades del paciente.');
    const enlace = (fixture.nativeElement as HTMLElement).querySelector('a.enlace');
    expect(enlace?.getAttribute('href')).toBe('/historia-clinica/personas/7/casos/9');
  });

  it('sin caso no pide nada ni muestra el bloque', async () => {
    const fixture = TestBed.createComponent(ActividadesDeSesion);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('sesionId', 40);
    await estabilizar(fixture);
    httpMock.expectNone(VALORES);
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
  });

  it('cerrada se lee sin escala, con lo registrado, y sin pedir las del caso', async () => {
    const fixture = TestBed.createComponent(ActividadesDeSesion);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('sesionId', 40);
    fixture.componentRef.setInput('casoId', 9);
    fixture.componentRef.setInput('editable', false);
    await estabilizar(fixture);
    httpMock.expectNone(DEL_CASO);
    httpMock
      .expectOne(VALORES)
      .flush([{ actividadId: 4, nombre: 'Subir escaleras', orden: 1, valor: 8 }]);
    await estabilizar(fixture);
    expect(fixture.nativeElement.querySelector('app-escala')).toBeNull();
    expect(texto(fixture)).toContain('Subir escaleras 8 de 10');
  });

  it('cerrada y sin valores no se muestra', async () => {
    const fixture = TestBed.createComponent(ActividadesDeSesion);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('sesionId', 40);
    fixture.componentRef.setInput('casoId', 9);
    fixture.componentRef.setInput('editable', false);
    await estabilizar(fixture);
    httpMock.expectOne(VALORES).flush([]);
    await estabilizar(fixture);
    expect(fixture.nativeElement.querySelector('section')).toBeNull();
  });

  it('una actividad sacada del caso que ya tenía valor en la sesión se sigue mostrando', () => {
    const filas = combinar(
      [CORRER],
      [
        { actividadId: 3, nombre: 'Caminar', orden: 0, valor: 4 },
        { actividadId: 5, nombre: 'Correr', orden: 2, valor: 2 },
      ],
    );
    expect(filas).toEqual([
      { actividadId: 3, nombre: 'Caminar', orden: 0, valor: 4 },
      { actividadId: 5, nombre: 'Correr', orden: 2, valor: 2 },
    ]);
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await montar([ESCALERAS, CORRER], []);
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  async function montar(
    delCaso: object[],
    valores: object[],
    opciones: { rutaDelCaso?: string } = {},
  ): Promise<ComponentFixture<ActividadesDeSesion>> {
    const fixture = TestBed.createComponent(ActividadesDeSesion);
    fixture.componentRef.setInput('consultorioId', 3);
    fixture.componentRef.setInput('sesionId', 40);
    fixture.componentRef.setInput('casoId', 9);
    if (opciones.rutaDelCaso) fixture.componentRef.setInput('rutaDelCaso', opciones.rutaDelCaso);
    await estabilizar(fixture);
    const pedidoDelCaso = httpMock.expectOne(DEL_CASO);
    expect(pedidoDelCaso.request.headers.get('X-Justificacion-Acceso')).toBeTruthy();
    pedidoDelCaso.flush(delCaso);
    httpMock.expectOne((r) => r.url === VALORES && r.method === 'GET').flush(valores);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<ActividadesDeSesion>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function texto(fixture: ComponentFixture<ActividadesDeSesion>): string {
    return ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');
  }

  function tocar(
    fixture: ComponentFixture<ActividadesDeSesion>,
    fila: number,
    valor: number,
  ): void {
    const escala = (fixture.nativeElement as HTMLElement).querySelectorAll('app-escala')[fila];
    (escala.querySelectorAll('button')[valor] as HTMLButtonElement).click();
    fixture.detectChanges();
  }
});
