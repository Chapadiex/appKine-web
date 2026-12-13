import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { provideApi } from '../../../api/generated/provide-api';
import { errorInterceptor } from '../../../core/interceptors/error.interceptor';
import { EVOLUCION_MARTA, PERSONA_MARTA } from '../evolucion/pruebas/datos-de-prueba';
import { EstadoDelResumen, ResumenClinicoApi } from './resumen-clinico-api';

const PERSONA = 12;
const HISTORIA = `/api/v1/historias-clinicas/por-persona/${PERSONA}`;
const CASOS = '/api/v1/consultorios/3/historias/90/evolucion';
const DEL_CASO = '/api/v1/consultorios/3/casos/40/evolucion';
const ACTIVIDADES = '/api/v1/consultorios/3/casos/40/actividades';
const HEADER = 'X-Justificacion-Acceso';

const SIN_RELACION = {
  type: 'https://akine.app/problems/justificacion-de-acceso-requerida',
  status: 403,
  detail: 'Hace falta declarar el motivo del acceso.',
  requiereJustificacion: true,
};

const NO_ENCONTRADO = {
  type: 'https://akine.app/problems/not-found',
  status: 404,
  detail: 'No existe.',
};

describe('ResumenClinicoApi', () => {
  let api: ResumenClinicoApi;
  let http: HttpTestingController;
  let estado: EstadoDelResumen | null;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideApi(''),
      ],
    });
    api = TestBed.inject(ResumenClinicoApi);
    http = TestBed.inject(HttpTestingController);
    estado = null;
    api.cargar(PERSONA, 3).subscribe((e) => (estado = e));
  });

  afterEach(() => http.verify());

  it('lee la historia, los casos, el caso abierto y sus actividades, todo sin motivo de acceso', () => {
    const historia = http.expectOne(HISTORIA);
    expect(historia.request.headers.has(HEADER)).toBe(false);
    historia.flush({
      id: 90,
      antecedentes: [{ tipo: 'QUIRURGICO', descripcion: 'apendicectomía', anio: 2012 }],
    });
    const casos = http.expectOne(CASOS);
    expect(casos.request.headers.has(HEADER)).toBe(false);
    casos.flush(PERSONA_MARTA);
    const delCaso = http.expectOne(DEL_CASO);
    expect(delCaso.request.headers.has(HEADER)).toBe(false);
    delCaso.flush(EVOLUCION_MARTA);
    const actividades = http.expectOne(ACTIVIDADES);
    expect(actividades.request.headers.has(HEADER)).toBe(false);
    actividades.flush([]);

    expect(estado).toMatchObject({ tipo: 'lista' });
    const datos = (
      estado as unknown as {
        datos: { caso: { casoId: number }; casosAnteriores: unknown[]; antecedentes: unknown[] };
      }
    ).datos;
    expect(datos.caso.casoId).toBe(40);
    expect(datos.casosAnteriores).toHaveLength(3);
    expect(datos.antecedentes).toEqual([
      {
        tipo: 'Quirúrgico',
        texto: 'apendicectomía (2012)',
        precaucion: false,
        esAlergia: false,
        declarado: false,
      },
    ]);
  });

  it('sin caso abierto no pide la evolución ni las actividades', () => {
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne(CASOS).flush({
      historiaClinicaId: 90,
      casos: PERSONA_MARTA.casos!.filter((c) => c.estado !== 'ACTIVO'),
    });
    expect(estado).toMatchObject({ tipo: 'lista', datos: { caso: null } });
  });

  it('si fallan las actividades, el resumen sigue', () => {
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne(CASOS).flush(PERSONA_MARTA);
    http.expectOne(DEL_CASO).flush(EVOLUCION_MARTA);
    http.expectOne(ACTIVIDADES).flush({ status: 500 }, { status: 500, statusText: 'Error' });
    expect(estado).toMatchObject({ tipo: 'lista' });
  });

  it('si el servidor pide el motivo, el estado es «acceso con motivo» (en la historia o en los casos)', () => {
    http.expectOne(HISTORIA).flush(SIN_RELACION, { status: 403, statusText: 'Forbidden' });
    expect(estado).toEqual({ tipo: 'acceso-con-motivo' });
  });

  it('si el servidor pide el motivo al leer los casos, también', () => {
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne(CASOS).flush(SIN_RELACION, { status: 403, statusText: 'Forbidden' });
    expect(estado).toEqual({ tipo: 'acceso-con-motivo' });
  });

  it('una persona sin historia no es un error: no tiene nada clínico todavía', () => {
    http.expectOne(HISTORIA).flush(NO_ENCONTRADO, { status: 404, statusText: 'Not Found' });
    expect(estado).toMatchObject({ tipo: 'lista', datos: { caso: null, casosAnteriores: [] } });
  });

  it('un error del servidor es un error con su mensaje', () => {
    http.expectOne(HISTORIA).flush({ status: 500 }, { status: 500, statusText: 'Error' });
    expect(estado).toMatchObject({ tipo: 'error', error: { causa: 'otro' } });
  });

  it('con la evolución apagada en el centro (404), lo dice', () => {
    http.expectOne(HISTORIA).flush({ id: 90 });
    http.expectOne(CASOS).flush(NO_ENCONTRADO, { status: 404, statusText: 'Not Found' });
    expect(estado).toMatchObject({
      tipo: 'error',
      error: { mensaje: 'La evolución no está habilitada en este centro.' },
    });
  });
});
