import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AuthTokenStore } from './auth-token.store';
import { CambioEnVivo, CambiosEnVivo } from './cambios-en-vivo';
import { PerfilPropioStore } from './perfil-propio.store';
import { EstadoSesion, SessionService } from './session.service';
import { TenantContextStore } from './tenant-context.store';

/** Un stream que el test va alimentando. */
class Stream {
  private control!: ReadableStreamDefaultController<Uint8Array>;
  readonly respuesta = new Response(
    new ReadableStream<Uint8Array>({ start: (c) => (this.control = c) }),
  );

  mandar(texto: string): void {
    this.control.enqueue(new TextEncoder().encode(texto));
  }

  cerrar(): void {
    this.control.close();
  }
}

const LISTO = 'event: listo\ndata: {}\n\n';
const cambio = (datos: object): string => `event: cambio\ndata: ${JSON.stringify(datos)}\n\n`;

describe('CambiosEnVivo', () => {
  let pedidos: { url: string; init: RequestInit }[];
  let respuestas: (Response | Error)[];
  let estado: ReturnType<typeof signal<EstadoSesion>>;
  let refrescar: ReturnType<typeof vi.fn>;
  let servicio: CambiosEnVivo;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    pedidos = [];
    respuestas = [];
    vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
      pedidos.push({ url, init });
      const siguiente = respuestas.shift() ?? new Stream().respuesta;
      return siguiente instanceof Error ? Promise.reject(siguiente) : Promise.resolve(siguiente);
    });
    estado = signal<EstadoSesion>('activa');
    refrescar = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SessionService,
          useValue: { estado, epocaDeIdentidad: signal(1), refrescar },
        },
        {
          provide: PerfilPropioStore,
          useValue: { perfil: signal({ accountId: 9 }), asegurarCargado: vi.fn() },
        },
      ],
    });
    TestBed.inject(AuthTokenStore).set('el-token');
    sede(3);
    servicio = TestBed.inject(CambiosEnVivo);
  });

  afterEach(() => {
    estado.set('anonimo');
    TestBed.tick();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function sede(consultorioId: number): void {
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro',
      consultorioId,
      consultorioName: 'Sede',
    });
  }

  /** Corre los efectos y deja avanzar las promesas del bucle de conexion. */
  async function correr(ms = 0): Promise<void> {
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(ms);
  }

  const senal = (i: number): AbortSignal => pedidos[i].init.signal as AbortSignal;

  it('sin pantallas suscriptas no conecta; con dos abre una sola conexión', async () => {
    await correr();
    expect(pedidos).toHaveLength(0);

    const a = servicio.cambios('turnos').subscribe();
    const b = servicio.cambios('caja').subscribe();
    await correr();

    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toContain('/api/v1/consultorios/3/cambios');
    expect(pedidos[0].init.headers).toEqual({
      Authorization: 'Bearer el-token',
      Accept: 'text/event-stream',
    });

    a.unsubscribe();
    await correr();
    expect(senal(0).aborted).toBe(false);
    b.unsubscribe();
    await correr();
    expect(senal(0).aborted).toBe(true);
  });

  it('entrega por tema, marca lo propio e ignora latidos y basura', async () => {
    const stream = new Stream();
    respuestas.push(stream.respuesta);
    const turnos: CambioEnVivo[] = [];
    servicio.cambios('turnos').subscribe((c) => turnos.push(c));
    await correr();

    stream.mandar(`${LISTO}: latido\n\nevent: cambio\ndata: no-es-json\n\n`);
    stream.mandar(cambio({ tema: 'turnos', tipo: 'alta', ids: [700], cuentaId: 4 }));
    stream.mandar(cambio({ tema: 'caja', tipo: 'alta', ids: [1], cuentaId: 4 }));
    stream.mandar(cambio({ tema: 'turnos', tipo: 'cambio', ids: [], cuentaId: 9 }));
    stream.mandar(cambio({ tema: 'turnos', tipo: 'alta', ids: [701], cuentaId: null }));
    await correr();

    expect(turnos.map((c) => [c.tipo, c.ids, c.propio])).toEqual([
      ['alta', [700], false],
      ['cambio', [], true],
      ['alta', [701], false],
    ]);
  });

  it('acepta el tema cobros y expone las personas; sin ellas, lista vacía', async () => {
    const stream = new Stream();
    respuestas.push(stream.respuesta);
    const cobros: CambioEnVivo[] = [];
    servicio.cambios('cobros').subscribe((c) => cobros.push(c));
    await correr();

    stream.mandar(LISTO);
    stream.mandar(cambio({ tema: 'cobros', tipo: 'alta', ids: [91008], personaIds: [8387] }));
    stream.mandar(cambio({ tema: 'cobros', tipo: 'cambio', ids: [91008] }));
    await correr();

    expect(cobros.map((c) => [c.tipo, c.personaIds])).toEqual([
      ['alta', [8387]],
      ['cambio', []],
    ]);
  });

  it('reconecta con esperas crecientes y avisa al volver, no la primera vez', async () => {
    const primero = new Stream();
    const vuelta = new Stream();
    respuestas.push(primero.respuesta, new Error('red'), new Error('red'), vuelta.respuesta);
    let reconexiones = 0;
    servicio.reconectado.subscribe(() => reconexiones++);
    servicio.cambios('turnos').subscribe();
    await correr();
    primero.mandar(LISTO);
    await correr();
    expect(reconexiones).toBe(0);

    primero.cerrar();
    await correr(999);
    expect(pedidos).toHaveLength(1);
    await correr(1);
    expect(pedidos).toHaveLength(2);
    await correr(2000);
    expect(pedidos).toHaveLength(3);
    await correr(5000);
    expect(pedidos).toHaveLength(4);

    vuelta.mandar(LISTO);
    await correr();
    expect(reconexiones).toBe(1);
  });

  it('ante un 401 refresca una vez y reintenta', async () => {
    respuestas.push(new Response(null, { status: 401 }), new Stream().respuesta);
    servicio.cambios('turnos').subscribe();
    await correr();

    expect(refrescar).toHaveBeenCalledOnce();
    expect(pedidos).toHaveLength(2);
  });

  it('si el refresco dice que no hay sesión, no insiste', async () => {
    respuestas.push(new Response(null, { status: 401 }));
    refrescar.mockReturnValue(throwError(() => ({ status: 401 })));
    servicio.cambios('turnos').subscribe();
    await correr(60000);

    expect(pedidos).toHaveLength(1);
  });

  it.each([403, 404])('ante un %i no reconecta', async (status) => {
    respuestas.push(new Response(null, { status }));
    servicio.cambios('turnos').subscribe();
    await correr(60000);

    expect(pedidos).toHaveLength(1);
  });

  it('al cambiar de sede cierra y abre la nueva; al cerrar sesión cierra', async () => {
    servicio.cambios('turnos').subscribe();
    await correr();

    sede(8);
    await correr();
    expect(senal(0).aborted).toBe(true);
    expect(pedidos[1].url).toContain('/consultorios/8/cambios');

    // El refresco del token vuelve a fijar la misma sede: la conexión sigue.
    sede(8);
    await correr();
    expect(pedidos).toHaveLength(2);
    expect(senal(1).aborted).toBe(false);

    estado.set('anonimo');
    await correr(60000);
    expect(senal(1).aborted).toBe(true);
    expect(pedidos).toHaveLength(2);
  });
});
