import { HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { catchError, of, throwError } from 'rxjs';

import { DictadoService } from '../../api/generated/api/dictado.service';
import { BASE_PATH } from '../../api/generated/variables';
import { AkineHttpError } from '../../core/interceptors/error.interceptor';
import { PermissionsStore } from '../../core/services/permissions.store';
import { TenantContextStore } from '../../core/services/tenant-context.store';
import { DictadoStore, agregarAlCampo } from './dictado.store';

describe('agregarAlCampo', () => {
  it('agrega al final con un espacio, avisa con input y respeta el largo máximo', () => {
    const campo = document.createElement('textarea');
    campo.value = 'Dolor';
    campo.maxLength = 12;
    const escuchado = vi.fn();
    campo.addEventListener('input', escuchado);

    agregarAlCampo(campo, 'seis en rodilla');

    expect(campo.value).toBe('Dolor seis e');
    expect(escuchado).toHaveBeenCalledTimes(1);
  });

  it('no duplica el espacio ni agrega uno a un campo vacío', () => {
    const campo = document.createElement('input');
    agregarAlCampo(campo, 'hola');
    expect(campo.value).toBe('hola');
    campo.value = 'hola ';
    agregarAlCampo(campo, 'chau');
    expect(campo.value).toBe('hola chau');
  });
});

describe('DictadoStore', () => {
  const consultorioId = signal<number | null>(1);
  const api = {
    transcribirDictado: vi.fn(),
    proponerEvaluacionDictada: vi.fn(),
  };

  function crear(): DictadoStore {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(
          withInterceptors([
            // Como el interceptor de errores de la app: un rechazo HTTP llega como `AkineHttpError`.
            (req, next) =>
              next(req).pipe(
                catchError((e: HttpErrorResponse) =>
                  throwError(() => new AkineHttpError(e.status, e.error, false)),
                ),
              ),
          ]),
        ),
        provideHttpClientTesting(),
        { provide: BASE_PATH, useValue: 'http://api.test/' },
        { provide: DictadoService, useValue: api },
        { provide: PermissionsStore, useValue: { tiene: () => true } },
        { provide: TenantContextStore, useValue: { consultorioId } },
      ],
    });
    return TestBed.inject(DictadoStore);
  }

  beforeEach(() => {
    consultorioId.set(1);
    api.transcribirDictado.mockReset();
    api.proponerEvaluacionDictada.mockReset();
  });

  it('sin micrófono en el navegador no se ofrece y empezar falla traducido', async () => {
    const store = crear();
    const dueno = {};

    expect(store.disponible()).toBe(false);
    await expect(store.empezar(dueno)).rejects.toMatchObject({ causa: 'otro' });
    expect(store.grabando(dueno)).toBe(false);
  });

  it('transcribir de quien no está grabando no llama al servidor', async () => {
    const store = crear();

    expect(await store.transcribir({})).toBe('');
    expect(api.transcribirDictado).not.toHaveBeenCalled();
  });

  it('proponer sin sede elegida no llama al servidor', async () => {
    consultorioId.set(null);
    const store = crear();

    expect(await store.proponerEvaluacion('dolor 5')).toEqual({});
    expect(api.proponerEvaluacionDictada).not.toHaveBeenCalled();
  });

  it('propone con la sede activa y devuelve la propuesta', async () => {
    api.proponerEvaluacionDictada.mockReturnValue(of({ dolorEva: 5 }));
    const store = crear();

    expect(await store.proponerEvaluacion('dolor 5')).toEqual({ dolorEva: 5 });
    expect(api.proponerEvaluacionDictada).toHaveBeenCalledWith({
      consultorioId: 1,
      proponerEvaluacionDictada: { texto: 'dolor 5' },
    });
  });

  it('un 409 dictado-deshabilitado apaga el dictado hasta recargar', async () => {
    api.proponerEvaluacionDictada.mockReturnValue(
      throwError(
        () =>
          new AkineHttpError(
            409,
            { type: 'https://akine.app/problems/dictado-deshabilitado' },
            false,
          ),
      ),
    );
    const store = crear();

    await expect(store.proponerEvaluacion('x')).rejects.toMatchObject({ causa: 'deshabilitado' });
    expect(store.disponible()).toBe(false);
  });
  describe('proponerFicha (provisorio con HttpClient hasta regenerar el cliente)', () => {
    const URL = 'http://api.test/api/v1/consultorios/1/dictado/fichas';

    it('manda el texto a /dictado/fichas con la base del cliente generado y devuelve los ítems', async () => {
      const store = crear();
      const http = TestBed.inject(HttpTestingController);

      const promesa = store.proponerFicha('Peso 80');
      const pedido = http.expectOne(URL);
      expect(pedido.request.method).toBe('POST');
      expect(pedido.request.body).toEqual({ texto: 'Peso 80' });
      pedido.flush({ items: [{ campo: 'PESO', valor: '80', origen: 'MODELO' }] });

      await expect(promesa).resolves.toEqual([{ campo: 'PESO', valor: '80', origen: 'MODELO' }]);
      http.verify();
    });

    it('sin sede elegida no llama a nada', async () => {
      const store = crear();
      consultorioId.set(null);
      await expect(store.proponerFicha('Peso 80')).resolves.toEqual([]);
      TestBed.inject(HttpTestingController).verify();
    });

    it('un 503 llega traducido y un 409 dictado-deshabilitado no apaga el micrófono', async () => {
      const store = crear();
      const http = TestBed.inject(HttpTestingController);

      const caido = store.proponerFicha('x');
      http
        .expectOne(URL)
        .flush(
          { type: 'https://akine.app/problems/dictado-no-disponible' },
          { status: 503, statusText: 'No disponible' },
        );
      await expect(caido).rejects.toMatchObject({ causa: 'no-disponible' });

      const apagado = store.proponerFicha('x');
      http
        .expectOne(URL)
        .flush(
          { type: 'https://akine.app/problems/dictado-deshabilitado' },
          { status: 409, statusText: 'Conflicto' },
        );
      await expect(apagado).rejects.toMatchObject({ causa: 'deshabilitado' });
      // Ni el 409 de la propuesta de la ficha cambió la disponibilidad: ya transcribió bien.
      expect(store['apagado']()).toBe(false);
    });
  });
});
