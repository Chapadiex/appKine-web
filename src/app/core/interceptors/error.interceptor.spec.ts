import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import {
  AkineHttpError,
  SIN_AVISO_DE_SERVICIO,
  errorInterceptor,
  esSinPermiso,
} from './error.interceptor';
import { AuthTokenStore } from '../services/auth-token.store';
import { ServicioNoDisponibleStore } from '../services/servicio-no-disponible.store';

/**
 * Verifica el interceptor de errores (ADR-0005 del frontend, ADR-0005 del backend).
 *
 * <p>Traduce el ProblemDetail de RFC 7807 que produce el backend a un tipo unico que las
 * pantallas pueden consumir sin conocer HTTP.
 */
describe('errorInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let tokenStore: AuthTokenStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    tokenStore = TestBed.inject(AuthTokenStore);
  });

  afterEach(() => httpMock.verify());

  it('traduce un ProblemDetail de validacion a AkineHttpError con los campos', async () => {
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock.expectOne('/api/v1/pacientes').flush(
      {
        type: 'https://akine.app/problems/validation-error',
        title: 'Error de validacion',
        status: 400,
        detail: 'La solicitud contiene campos invalidos',
        errors: { email: 'debe ser una dirección valida' },
      },
      { status: 400, statusText: 'Bad Request' },
    );

    const error = await capturado;
    expect(error).toBeInstanceOf(AkineHttpError);
    expect(error.status).toBe(400);
    expect(error.message).toBe('Email: debe ser una dirección valida.');
    expect(error.erroresPorCampo['email']).toBe('debe ser una dirección valida');
    expect(error.esDeRed).toBe(false);
  });

  describe('un 400 dice qué campo falla, no "La solicitud contiene campos invalidos"', () => {
    const DETAIL = 'La solicitud contiene campos invalidos';

    function validacion(errors: Record<string, string>): AkineHttpError {
      return new AkineHttpError(
        400,
        { detail: DETAIL, title: 'Error de validacion', errors },
        false,
      );
    }

    it('une los mensajes que el backend redactó, sin repetir el punto final', () => {
      const error = validacion({
        apellido: 'El apellido es obligatorio',
        email: 'El correo no tiene un formato valido.',
      });

      expect(error.mensaje).toBe(
        'El apellido es obligatorio. El correo no tiene un formato valido.',
      );
      expect(error.detalle).toBe(error.mensaje);
    });

    it('nombra el campo si el mensaje es el de Bean Validation, sin repetir dos filas', () => {
      const error = validacion({
        motivo: 'no debe estar vacío',
        fechaDesde: 'no debe ser nulo',
        profesionalId: 'debe ser mayor que 0',
        'items[0].precioUnitario': 'debe ser mayor que o igual a 0.01',
        'items[1].precioUnitario': 'debe ser mayor que o igual a 0.01',
      });

      expect(error.mensaje).toBe(
        'Motivo: no debe estar vacío. Fecha desde: no debe ser nulo. Profesional: debe ser mayor ' +
          'que 0. Precio unitario: debe ser mayor que o igual a 0.01.',
      );
    });

    it('sin mensajes por campo queda el `detail`, que en esos casos sí dice qué pasó', () => {
      const sinMapa = new AkineHttpError(
        400,
        { detail: "El parametro 'orgId' no tiene el formato esperado" },
        false,
      );

      expect(sinMapa.mensaje).toBe("El parametro 'orgId' no tiene el formato esperado");
      expect(validacion({}).mensaje).toBe(DETAIL);
      expect(
        validacion({ campo: 3, otro: '  ' } as unknown as Record<string, string>).mensaje,
      ).toBe(DETAIL);
    });

    it('`detalle` no cae al título, para que la pantalla use su respaldo; `mensaje` sí', () => {
      const soloTitulo = new AkineHttpError(400, { title: 'Error' }, false);

      expect(soloTitulo.detalle).toBeUndefined();
      expect(soloTitulo.mensaje).toBe('Error');
    });

    it('`mensajeSinCampos` saca del cartel lo que el formulario ya marca', () => {
      const error = validacion({
        nombre: 'El nombre es obligatorio',
        precio: 'El precio es obligatorio',
      });
      const marcaNombre = (campo: string) => campo === 'nombre';

      expect(error.mensajeSinCampos(marcaNombre)).toBe('El precio es obligatorio.');
      expect(error.mensajeSinCampos(() => true)).toBe('Revisá los campos marcados.');
      expect(error.mensajeSinCampos(() => false)).toBeNull();
    });

    it('`mensajeDeCampos` no cae al `detail`', () => {
      expect(validacion({}).mensajeDeCampos).toBeNull();
    });
  });

  it('un 401 NO toca el token: el ciclo de vida de la sesión es del authInterceptor', async () => {
    tokenStore.set('jwt-vencido');
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock
      .expectOne('/api/v1/pacientes')
      .flush({ status: 401 }, { status: 401, statusText: 'Unauthorized' });

    await capturado;
    // Cuando el borrado vivia aca, un 401 recuperable dejaba el token en null durante todo
    // el refresh y la aplicacion parpadeaba al login antes de volver sola. Quien sabe si
    // ese 401 termino en sesion recuperada o perdida es el authInterceptor, que es el que
    // corre el refresh: el borrado vive alla.
    expect(tokenStore.token()).toBe('jwt-vencido');
  });

  it('propaga los segundos de Retry-After de un 429', async () => {
    const capturado = esperarError(http.post('/api/v1/auth/login', {}));

    httpMock
      .expectOne('/api/v1/auth/login')
      .flush(
        { type: 'https://akine.app/problems/rate-limited', detail: 'Demasiados intentos' },
        { status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '45' } },
      );

    const error = await capturado;
    // Sin esto la UI solo puede decir "demasiados intentos", que no dice cuanto esperar.
    expect(error.reintentarEnSegundos).toBe(45);
    expect(error.esRateLimited).toBe(true);
  });

  it('esSinPermiso es el 403 de un permiso, no el de la suscripción ni otro status', () => {
    const forbidden = new AkineHttpError(
      403,
      { type: 'https://akine.app/problems/forbidden' },
      false,
    );
    const suspendida = new AkineHttpError(
      403,
      { type: 'https://akine.app/problems/subscription-suspended' },
      false,
    );
    expect(forbidden.esSinPermiso).toBe(true);
    expect(esSinPermiso(forbidden)).toBe(true);
    expect(suspendida.esSinPermiso).toBe(false);
    expect(esSinPermiso(new AkineHttpError(404, null, false))).toBe(false);
    expect(esSinPermiso(new Error('otro'))).toBe(false);
  });

  it('un 429 sin Retry-After visible no rompe: queda en null', async () => {
    const capturado = esperarError(http.post('/api/v1/auth/login', {}));

    httpMock
      .expectOne('/api/v1/auth/login')
      .flush(
        { type: 'https://akine.app/problems/rate-limited' },
        { status: 429, statusText: 'Too Many Requests' },
      );

    const error = await capturado;
    // El header solo es legible entre origenes si el backend lo expone en
    // Access-Control-Expose-Headers. Que no este no puede romper la pantalla.
    expect(error.reintentarEnSegundos).toBeNull();
    expect(error.esRateLimited).toBe(true);
  });

  it('reconoce los tipos de problema de identidad del contrato 0.3.0', async () => {
    const casos = [
      ['invalid-credentials', 401],
      ['invalid-refresh', 401],
      ['invalid-token', 401],
      ['unauthorized', 401],
      ['forbidden', 403],
      ['csrf-rejected', 403],
      ['not-found', 404],
      ['rate-limited', 429],
      ['validation-error', 400],
      ['internal-error', 500],
    ] as const;

    for (const [slug, status] of casos) {
      const capturado = esperarError(http.post('/api/v1/auth/login', {}));

      httpMock
        .expectOne('/api/v1/auth/login')
        .flush(
          { type: `https://akine.app/problems/${slug}`, status },
          { status, statusText: 'Error' },
        );

      expect((await capturado).problemType).toBe(slug);
    }
  });

  it('los tres rechazos de login son indistinguibles y la UI los trata igual', async () => {
    const capturado = esperarError(http.post('/api/v1/auth/login', {}));

    httpMock.expectOne('/api/v1/auth/login').flush(
      {
        type: 'https://akine.app/problems/invalid-credentials',
        detail: 'Email o contraseña incorrectos',
      },
      { status: 401, statusText: 'Unauthorized' },
    );

    const error = await capturado;
    // ADR-0018: email inexistente, contrasena incorrecta y cuenta bloqueada devuelven los
    // tres esto mismo. Un solo mensaje, sin adivinar cual fue.
    expect(error.esCredencialesInvalidas).toBe(true);
    expect(error.mensaje).toBe('Email o contraseña incorrectos');
  });

  it('marca como sesión expirada los tres problemas que obligan a volver al login', async () => {
    for (const slug of ['invalid-refresh', 'invalid-token', 'unauthorized'] as const) {
      const capturado = esperarError(http.get('/api/v1/pacientes'));

      httpMock
        .expectOne('/api/v1/pacientes')
        .flush({ type: `https://akine.app/problems/${slug}` }, { status: 401, statusText: 'x' });

      expect((await capturado).esSesionExpirada).toBe(true);
    }
  });

  it('lee los errores de validacion también cuando vienen anidados en properties', async () => {
    const capturado = esperarError(http.post('/api/v1/auth/register', {}));

    // Hueco de contrato: ProblemDetail 0.3.0 declara `properties` pero no `errors`. Spring
    // los serializa en la raiz; se aceptan las dos formas para que un cambio de forma del
    // backend no deje el formulario sin marcar campos.
    httpMock.expectOne('/api/v1/auth/register').flush(
      {
        type: 'https://akine.app/problems/validation-error',
        properties: { errors: { password: 'debe tener al menos 12 caracteres' } },
      },
      { status: 400, statusText: 'Bad Request' },
    );

    const error = await capturado;
    expect(error.erroresPorCampo['password']).toBe('debe tener al menos 12 caracteres');
  });

  it('distingue un fallo de red de un error del servidor', async () => {
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock
      .expectOne('/api/v1/pacientes')
      .error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });

    const error = await capturado;
    // status 0 = la peticion nunca llego. La UI debe decir "sin conexion", no "error del
    // servidor": son problemas distintos con acciones distintas.
    expect(error.esDeRed).toBe(true);
    expect(error.status).toBe(0);
  });

  it('un 500 sin cuerpo util igual produce un mensaje mostrable', async () => {
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock
      .expectOne('/api/v1/pacientes')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });

    const error = await capturado;
    expect(error.status).toBe(500);
    expect(error.message).toBeTruthy();
    expect(error.erroresPorCampo).toEqual({});
  });

  it('reconoce los tipos de problema del contrato 0.2.0 por su URI', async () => {
    const casos = [
      ['plan-limit-exceeded', 409],
      ['feature-not-available', 403],
      ['subscription-suspended', 409],
      ['invalid-subscription-transition', 409],
      ['idempotency-key-conflict', 409],
      ['conflict', 409],
      ['missing-tenant-context', 403],
    ] as const;

    for (const [slug, status] of casos) {
      const capturado = esperarError(http.post('/api/v1/organizations/1/consultorios', {}));

      httpMock
        .expectOne('/api/v1/organizations/1/consultorios')
        .flush(
          { type: `https://akine.app/problems/${slug}`, status, detail: 'irrelevante' },
          { status, statusText: 'Error' },
        );

      const error = await capturado;
      // La pantalla ramifica por este identificador y no parseando `detail`, que es prosa
      // para humanos y cambia sin avisar.
      expect(error.problemType).toBe(slug);
    }
  });

  it('un tipo desconocido devuelve null en vez del segmento crudo', async () => {
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock
      .expectOne('/api/v1/pacientes')
      .flush(
        { type: 'https://akine.app/problems/algo-que-todavia-no-existe' },
        { status: 409, statusText: 'Conflict' },
      );

    const error = await capturado;
    // Devolver el segmento crudo dejaria al `switch` de la pantalla creyendo que reconocio
    // algo que no reconoce.
    expect(error.problemType).toBeNull();
  });

  it('un error sin ProblemDetail no tiene tipo', async () => {
    const capturado = esperarError(http.get('/api/v1/pacientes'));

    httpMock
      .expectOne('/api/v1/pacientes')
      .flush(null, { status: 500, statusText: 'Internal Server Error' });

    const error = await capturado;
    expect(error.problemType).toBeNull();
    expect(error.esSuscripcionSuspendida).toBe(false);
    expect(error.faltaContexto).toBe(false);
  });

  it('expone los dos casos que mas ramifican las pantallas', async () => {
    const suspendida = esperarError(http.post('/api/v1/turnos', {}));
    httpMock
      .expectOne('/api/v1/turnos')
      .flush(
        { type: 'https://akine.app/problems/subscription-suspended' },
        { status: 409, statusText: 'Conflict' },
      );
    expect((await suspendida).esSuscripcionSuspendida).toBe(true);

    const sinContexto = esperarError(http.get('/api/v1/turnos'));
    httpMock
      .expectOne('/api/v1/turnos')
      .flush(
        { type: 'https://akine.app/problems/missing-tenant-context' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect((await sinContexto).faltaContexto).toBe(true);
  });

  it('un 403 de negocio no limpia el token: el backend nunca emite 401 desde ahi', async () => {
    tokenStore.set('jwt-valido');
    const capturado = esperarError(http.get('/api/v1/organizations/1'));

    httpMock
      .expectOne('/api/v1/organizations/1')
      .flush(
        { type: 'https://akine.app/problems/missing-tenant-context' },
        { status: 403, statusText: 'Forbidden' },
      );

    await capturado;
    // Limpiarlo mandaria al usuario a un login que no hacia falta.
    expect(tokenStore.token()).toBe('jwt-valido');
  });

  it('lee el ProblemDetail que viene dentro de un Blob: la descarga no pierde su tipo', async () => {
    // Una peticion binaria -`responseType: 'blob'`, que es como se baja un adjunto- recibe el
    // cuerpo del error tambien como Blob. Un Blob es un objeto no nulo, asi que pasaba por
    // ProblemDetail sin serlo y `problemType` quedaba en null: la pantalla perdia el unico
    // mensaje accionable del caso.
    const capturado = esperarError(
      http.get('/api/v1/personas/7/adjuntos/3/contenido', { responseType: 'blob' }),
    );

    httpMock.expectOne('/api/v1/personas/7/adjuntos/3/contenido').flush(
      new Blob(
        [
          JSON.stringify({
            type: 'https://akine.app/problems/adjunto-no-disponible',
            detail: 'el almacenamiento perdio el binario',
          }),
        ],
        { type: 'application/problem+json' },
      ),
      { status: 409, statusText: 'Conflict' },
    );

    const error = await capturado;
    expect(error.problemType).toBe('adjunto-no-disponible');
    expect(error.message).toBe('el almacenamiento perdio el binario');
  });

  it('lee el ProblemDetail que viene como texto: la descarga de un CSV no pierde su tipo', async () => {
    const capturado = esperarError(
      http.get('/api/v1/consultorios/1/presentaciones/5/export', { responseType: 'text' }),
    );

    httpMock.expectOne('/api/v1/consultorios/1/presentaciones/5/export').flush(
      JSON.stringify({
        type: 'https://akine.app/problems/not-found',
        detail: 'la presentación no existe',
      }),
      { status: 404, statusText: 'Not Found' },
    );

    const error = await capturado;
    expect(error.problemType).toBe('not-found');
    expect(error.message).toBe('la presentación no existe');
  });

  it('si el Blob del error no se puede leer, igual sale un AkineHttpError', async () => {
    // Leer un Blob puede fallar -archivo detras del Blob ya no disponible-. Si esa promesa
    // rechazada subiera, la pantalla recibiria un error que no es un AkineHttpError y su
    // traductor se caeria encima del rechazo original.
    const ilegible = new Blob(['no importa']);
    Object.defineProperty(ilegible, 'text', {
      value: () => Promise.reject(new Error('no se puede leer')),
    });

    const capturado = esperarError(
      http.get('/api/v1/personas/7/adjuntos/3/contenido', { responseType: 'blob' }),
    );

    httpMock
      .expectOne('/api/v1/personas/7/adjuntos/3/contenido')
      .flush(ilegible, { status: 409, statusText: 'Conflict' });

    const error = await capturado;
    expect(error).toBeInstanceOf(AkineHttpError);
    expect(error.problemType).toBeNull();
  });

  it('un Blob vacío no se intenta parsear: un 500 sin cuerpo sigue siendo un 500', async () => {
    const capturado = esperarError(
      http.get('/api/v1/personas/7/adjuntos/3/contenido', { responseType: 'blob' }),
    );

    httpMock
      .expectOne('/api/v1/personas/7/adjuntos/3/contenido')
      .flush(new Blob([]), { status: 500, statusText: 'Internal Server Error' });

    const error = await capturado;
    expect(error.problemType).toBeNull();
    expect(error.status).toBe(500);
  });

  it('un Blob que no es JSON no inventa un tipo: queda sin problemType y no rompe', async () => {
    // La pagina HTML de un proxy, un cuerpo vacio, el texto de un gateway. Nada de eso es un
    // problema de la API y forzarlo seria inventarle un `type` al rechazo.
    const capturado = esperarError(
      http.get('/api/v1/personas/7/adjuntos/3/contenido', { responseType: 'blob' }),
    );

    httpMock
      .expectOne('/api/v1/personas/7/adjuntos/3/contenido')
      .flush(new Blob(['<html>502 Bad Gateway</html>'], { type: 'text/html' }), {
        status: 502,
        statusText: 'Bad Gateway',
      });

    const error = await capturado;
    expect(error.problemType).toBeNull();
    expect(error.status).toBe(502);
    expect(error.esDeRed).toBe(false);
  });

  it('una respuesta exitosa pasa sin tocar', async () => {
    const respuesta = new Promise((resolve) => http.get('/api/v1/version').subscribe(resolve));

    httpMock.expectOne('/api/v1/version').flush({ application: 'akine-api' });

    expect(await respuesta).toEqual({ application: 'akine-api' });
  });

  describe('503 service-unavailable (contrato 0.85.0)', () => {
    it('publica el aviso global con el Retry-After y NO toca el token', async () => {
      tokenStore.set('jwt-vigente');
      const aviso = TestBed.inject(ServicioNoDisponibleStore);
      const capturado = esperarError(http.get('/api/v1/pacientes'));

      httpMock.expectOne('/api/v1/pacientes').flush(
        {
          type: 'https://akine.app/problems/service-unavailable',
          status: 503,
          detail: 'El servicio no esta disponible.',
        },
        { status: 503, statusText: 'Service Unavailable', headers: { 'Retry-After': '30' } },
      );

      const error = await capturado;
      expect(error.esServicioNoDisponible).toBe(true);
      expect(error.esSesionExpirada).toBe(false);
      expect(error.reintentarEnSegundos).toBe(30);
      expect(aviso.aviso()).toBe('El servicio no está disponible. Reintentá en 30 segundos.');
      expect(tokenStore.token()).toBe('jwt-vigente');
    });

    it('sin Retry-After no inventa un plazo, y la siguiente respuesta exitosa lo descarta', async () => {
      const aviso = TestBed.inject(ServicioNoDisponibleStore);
      const capturado = esperarError(http.get('/api/v1/pacientes'));
      httpMock
        .expectOne('/api/v1/pacientes')
        .flush(null, { status: 503, statusText: 'Service Unavailable' });
      await capturado;
      expect(aviso.aviso()).toBe('El servicio no está disponible, reintentá en unos segundos.');

      http.get('/api/v1/version').subscribe();
      httpMock.expectOne('/api/v1/version').flush({});
      expect(aviso.aviso()).toBeNull();
    });

    it('el 503 de un modelo local ocupado no publica el aviso global; otro 503 sí', async () => {
      const aviso = TestBed.inject(ServicioNoDisponibleStore);
      const avisar = vi.spyOn(aviso, 'avisar');
      const ruta = '/api/v1/consultorios/7/casos/41/evolucion/sugerencias';

      const ocupado = esperarError(http.post(ruta, null));
      httpMock
        .expectOne(ruta)
        .flush(
          { type: 'https://akine.app/problems/modelo-ocupado', status: 503, detail: 'Ocupado.' },
          { status: 503, statusText: 'Service Unavailable' },
        );
      expect((await ocupado).problemType).toBe('modelo-ocupado');
      expect(avisar).not.toHaveBeenCalled();
      expect(aviso.aviso()).toBeNull();

      const caido = esperarError(http.get('/api/v1/pacientes'));
      httpMock
        .expectOne('/api/v1/pacientes')
        .flush(
          { type: 'https://akine.app/problems/service-unavailable', status: 503 },
          { status: 503, statusText: 'Service Unavailable' },
        );
      await caido;
      expect(avisar).toHaveBeenCalledTimes(1);
    });

    it('una petición marcada SIN_AVISO_DE_SERVICIO no publica el aviso global, pero falla igual', async () => {
      const aviso = TestBed.inject(ServicioNoDisponibleStore);
      const contexto = new HttpContext().set(SIN_AVISO_DE_SERVICIO, true);
      const capturado = esperarError(http.get('/api/v1/public/precios', { context: contexto }));
      httpMock
        .expectOne('/api/v1/public/precios')
        .flush(null, { status: 503, statusText: 'Service Unavailable' });
      expect((await capturado).status).toBe(503);
      expect(aviso.aviso()).toBeNull();
    });
  });
});

/** Resuelve con el error que emite el observable. Falla si el observable no falla. */
function esperarError(observable: {
  subscribe: (o: { next: () => void; error: (e: unknown) => void }) => void;
}): Promise<AkineHttpError> {
  return new Promise<AkineHttpError>((resolve, reject) => {
    observable.subscribe({
      next: () => reject(new Error('se esperaba un error y la peticion tuvo exito')),
      error: (error: unknown) => resolve(error as AkineHttpError),
    });
  });
}
