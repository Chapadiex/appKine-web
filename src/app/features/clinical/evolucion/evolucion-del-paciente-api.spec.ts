import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { provideApi } from '../../../api/generated/provide-api';
import { EvolucionDelPacienteApi } from './evolucion-del-paciente-api';
import { COMPARACION_MARTA, EVOLUCION_MARTA, PERSONA_MARTA } from './pruebas/datos-de-prueba';

const HEADER = 'X-Justificacion-Acceso';

describe('EvolucionDelPacienteApi', () => {
  let api: EvolucionDelPacienteApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideApi('')],
    });
    api = TestBed.inject(EvolucionDelPacienteApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lee los casos de la historia, con el motivo si se declaró', () => {
    let recibido: unknown;
    api.deLaPersona(3, 90, 'Interconsulta').subscribe((r) => (recibido = r));
    const pedido = http.expectOne('/api/v1/consultorios/3/historias/90/evolucion');
    expect(pedido.request.method).toBe('GET');
    expect(pedido.request.headers.get(HEADER)).toBe('Interconsulta');
    pedido.flush(PERSONA_MARTA);
    expect(recibido).toEqual(PERSONA_MARTA);
  });

  it('lee la evolución del caso sin motivo cuando hay relación asistencial', () => {
    api.delCaso(3, 40, null).subscribe();
    const pedido = http.expectOne('/api/v1/consultorios/3/casos/40/evolucion');
    expect(pedido.request.headers.has(HEADER)).toBe(false);
    pedido.flush(EVOLUCION_MARTA);
  });

  it('compara con el otro caso por parámetro', () => {
    api.comparar(3, 40, 20, 'Interconsulta').subscribe();
    const pedido = http.expectOne(
      (r) => r.url === '/api/v1/consultorios/3/casos/40/evolucion/comparacion',
    );
    expect(pedido.request.params.get('con')).toBe('20');
    expect(pedido.request.headers.get(HEADER)).toBe('Interconsulta');
    pedido.flush(COMPARACION_MARTA);
  });
});
