import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';

import { PortalDelPacienteService } from '../../../../api/generated/api/portal-del-paciente.service';
import { PortalHorarioResponse } from '../../../../api/generated/model/portal-horario-response';
import { PortalOfertaResponse } from '../../../../api/generated/model/portal-oferta-response';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { PortalStore } from '../../portal.store';
import { ReservarPage } from './reservar-page';

const SIN_PRACTICAS = 'no tiene prácticas para reservar';

describe('ReservarPage', () => {
  const api = { listarOfertasDelPortal: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      imports: [ReservarPage],
      providers: [
        provideRouter([]),
        { provide: PortalDelPacienteService, useValue: api },
        { provide: PortalStore, useValue: { cargar: vi.fn() } },
      ],
    });
  });

  async function montar(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(ReservarPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('sin prácticas ofrecidas avisa que el centro no tiene prácticas para reservar', async () => {
    api.listarOfertasDelPortal.mockReturnValue(of([]));

    const raiz = await montar();

    expect(raiz.textContent).toContain(SIN_PRACTICAS);
    expect(raiz.querySelector('[role="alert"]')).toBeNull();
  });

  it('si la lista no se pudo cargar muestra sólo el error, no que el centro no tiene prácticas', async () => {
    api.listarOfertasDelPortal.mockReturnValue(
      throwError(
        () =>
          new AkineHttpError(
            403,
            {
              type: 'https://akine/problems/portal-sin-acceso',
              title: 'Sin acceso al portal',
              status: 403,
            },
            false,
          ),
      ),
    );

    const raiz = await montar();

    expect(raiz.querySelector('[role="alert"]')).not.toBeNull();
    expect(raiz.textContent).not.toContain(SIN_PRACTICAS);
    expect(raiz.querySelector('#paso-practica')).toBeNull();
  });

  describe('el flujo de reserva', () => {
    const ZONA = 'America/Argentina/Cordoba';
    const kinesio: PortalOfertaResponse = {
      ofertaId: 1,
      nombre: 'Sesión de kinesiología',
      consultorioId: 3,
      consultorioNombre: 'Centro',
      timezone: ZONA,
      latitud: -31.4,
      longitud: -64.18,
    };
    const drenaje: PortalOfertaResponse = {
      ofertaId: 7,
      nombre: 'Drenaje linfático',
      consultorioId: 4,
      consultorioNombre: 'Norte',
      timezone: ZONA,
    };

    /** 09:00 (mañana) con Martina y 15:00 (tarde) con Tomás, siete días seguidos desde el 14/12. */
    const horarios: PortalHorarioResponse[] = Array.from({ length: 7 }, (_, i) => {
      const dia = String(14 + i).padStart(2, '0');
      return [
        {
          desde: `2026-12-${dia}T12:00:00Z`,
          profesionalId: 10,
          profesionalNombre: 'Martina Gómez',
        },
        {
          desde: `2026-12-${dia}T18:00:00Z`,
          profesionalId: 20,
          profesionalNombre: 'Tomás Herrera',
        },
      ];
    }).flat();

    interface Interno {
      ofertasFiltradas(): PortalOfertaResponse[];
      sedes(): { id: number; distancia: string | null }[];
      estadoUbicacion(): string;
      profesionales(): { id: number; nombre: string }[];
      dias(): { dia: string }[];
      dia(): string | null;
      diasVisibles(): { dia: string }[];
      horariosDelDia(): PortalHorarioResponse[];
      pagina(): number;
      horario(): PortalHorarioResponse | null;
      reservado(): unknown;
      error(): string | null;
      conBuscador(): boolean;
      busqueda: { set(v: string): void };
      elegirSede(sede: number | null): void;
      pedirUbicacion(): void;
      elegirOferta(o: PortalOfertaResponse): Promise<void>;
      elegirFranja(f: 'TODAS' | 'MANANA' | 'TARDE'): void;
      elegirProfesional(valor: string): void;
      moverPagina(delta: number): void;
      elegirDia(dia: string): void;
      elegirHorario(h: PortalHorarioResponse): void;
      confirmar(): Promise<void>;
    }

    const servicio = {
      listarOfertasDelPortal: vi.fn(),
      buscarDisponibilidadDelPortal: vi.fn(),
      reservarTurnoDelPortal: vi.fn(),
    };
    const store = { cargar: vi.fn() };

    beforeEach(() => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [ReservarPage],
        providers: [
          provideRouter([]),
          { provide: PortalDelPacienteService, useValue: servicio },
          { provide: PortalStore, useValue: store },
        ],
      });
      servicio.buscarDisponibilidadDelPortal.mockReturnValue(of(horarios));
    });

    async function pagina(ofertas: PortalOfertaResponse[]): Promise<Interno> {
      servicio.listarOfertasDelPortal.mockReturnValue(of(ofertas));
      const fixture = TestBed.createComponent(ReservarPage);
      fixture.detectChanges();
      await fixture.whenStable();
      return fixture.componentInstance as unknown as Interno;
    }

    it('con una sola práctica la elige sola y arranca en el primer día con horarios', async () => {
      const p = await pagina([drenaje]);

      expect(servicio.buscarDisponibilidadDelPortal).toHaveBeenCalledWith({
        portalDisponibilidadRequest: { ofertaId: 7, consultorioId: 4 },
      });
      expect(p.dia()).toBe('2026-12-14');
      expect(p.dias()).toHaveLength(7);
      expect(p.diasVisibles()).toHaveLength(5);
    });

    it('filtra las prácticas por sede y por texto sin tildes', async () => {
      const p = await pagina([kinesio, drenaje]);

      p.busqueda.set('linfatico');
      expect(p.ofertasFiltradas().map((o) => o.ofertaId)).toEqual([7]);

      p.busqueda.set('');
      p.elegirSede(3);
      expect(p.ofertasFiltradas().map((o) => o.ofertaId)).toEqual([1]);
      expect(p.conBuscador()).toBe(false);
    });

    it('la búsqueda también mira la sede y la duración que muestra cada opción', async () => {
      const p = await pagina([
        { ...kinesio, duracionMinutos: 30 },
        { ...drenaje, duracionMinutos: 45 },
      ]);

      p.busqueda.set('NORTE');
      expect(p.ofertasFiltradas().map((o) => o.ofertaId)).toEqual([7]);
      p.busqueda.set('45 min');
      expect(p.ofertasFiltradas().map((o) => o.ofertaId)).toEqual([7]);
      p.busqueda.set('centro kinesiologia');
      expect(p.ofertasFiltradas().map((o) => o.ofertaId)).toEqual([1]);
    });

    it('los filtros de franja y profesional dejan sólo sus horarios y la grilla pagina', async () => {
      const p = await pagina([kinesio, drenaje]);
      await p.elegirOferta(kinesio);

      expect(p.profesionales()).toEqual([
        { id: 10, nombre: 'Martina Gómez' },
        { id: 20, nombre: 'Tomás Herrera' },
      ]);
      expect(p.horariosDelDia()).toHaveLength(2);

      p.elegirFranja('TARDE');
      expect(p.horariosDelDia().map((h) => h.profesionalId)).toEqual([20]);

      p.elegirFranja('TODAS');
      p.elegirProfesional('10');
      expect(p.horariosDelDia().map((h) => h.profesionalId)).toEqual([10]);
      p.elegirProfesional('');
      expect(p.horariosDelDia()).toHaveLength(2);

      p.moverPagina(1);
      expect(p.pagina()).toBe(1);
      p.moverPagina(5);
      expect(p.pagina()).toBe(1);
      p.moverPagina(-5);
      expect(p.pagina()).toBe(0);

      p.elegirDia('2026-12-16');
      expect(p.dia()).toBe('2026-12-16');
    });

    it('confirmar reserva el horario elegido y recarga el portal', async () => {
      const turno = { turnoId: 99 };
      servicio.reservarTurnoDelPortal.mockReturnValue(of(turno));
      const p = await pagina([kinesio, drenaje]);
      await p.elegirOferta(drenaje);
      p.elegirHorario(horarios[1]);

      await p.confirmar();

      expect(servicio.reservarTurnoDelPortal).toHaveBeenCalledWith({
        idempotencyKey: expect.any(String),
        portalReservaRequest: {
          ofertaId: 7,
          inicio: horarios[1].desde,
          profesionalId: 20,
          consultorioId: 4,
        },
      });
      expect(p.reservado()).toEqual(turno);
      expect(store.cargar).toHaveBeenCalled();
    });

    it('si el horario se ocupó, avisa y vuelve a buscar los horarios', async () => {
      servicio.reservarTurnoDelPortal.mockReturnValue(
        throwError(
          () =>
            new AkineHttpError(
              409,
              {
                type: 'https://akine/problems/slot-no-disponible',
                title: 'El horario ya no está disponible',
                status: 409,
              },
              false,
            ),
        ),
      );
      const p = await pagina([kinesio, drenaje]);
      await p.elegirOferta(kinesio);
      p.elegirHorario(horarios[0]);
      servicio.buscarDisponibilidadDelPortal.mockClear();

      await p.confirmar();

      expect(p.error()).not.toBeNull();
      expect(p.horario()).toBeNull();
      expect(p.reservado()).toBeNull();
      expect(servicio.buscarDisponibilidadDelPortal).toHaveBeenCalledTimes(1);
    });

    it('se reserva de punta a punta con los botones de la pantalla', async () => {
      const turno = { turnoId: 99 };
      servicio.reservarTurnoDelPortal.mockReturnValue(of(turno));
      vi.stubGlobal('navigator', { geolocation: { getCurrentPosition: vi.fn() } });
      try {
        // Con cinco prácticas o más aparece el buscador.
        const extras = [2, 3, 4].map((n) => ({
          ...kinesio,
          ofertaId: 10 + n,
          nombre: `Otra ${n}`,
        }));
        servicio.listarOfertasDelPortal.mockReturnValue(of([kinesio, drenaje, ...extras]));
        const fixture = TestBed.createComponent(ReservarPage);
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        const raiz = fixture.nativeElement as HTMLElement;
        const pulsar = async (texto: string) => {
          const boton = [...raiz.querySelectorAll('button')].find((b) =>
            (b.textContent ?? '').replace(/\s+/g, ' ').includes(texto),
          );
          expect(boton, `botón "${texto}"`).toBeTruthy();
          boton!.click();
          await fixture.whenStable();
          fixture.detectChanges();
        };

        await pulsar('Norte');
        await pulsar('Todas las sedes');
        await pulsar('Ordenar por cercanía');
        const buscador = raiz.querySelector<HTMLInputElement>('input[type="search"]')!;
        buscador.value = 'drenaje';
        buscador.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        await pulsar('Drenaje linfático');

        await pulsar('Tarde');
        await pulsar('Mañana');
        await pulsar('Todo el día');
        const select = raiz.querySelector('select')!;
        select.value = '20';
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();
        select.value = '';
        select.dispatchEvent(new Event('change'));
        fixture.detectChanges();

        (raiz.querySelector('[aria-label="Días siguientes"]') as HTMLButtonElement).click();
        fixture.detectChanges();
        (raiz.querySelector('[aria-label="Días anteriores"]') as HTMLButtonElement).click();
        fixture.detectChanges();
        (raiz.querySelector('[aria-label*="15 de diciembre"]') as HTMLButtonElement).click();
        fixture.detectChanges();
        await pulsar('Tomás Herrera');
        await pulsar('Confirmar');

        expect(servicio.reservarTurnoDelPortal).toHaveBeenCalled();
        expect(raiz.textContent).toContain('Tu turno quedó reservado');
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it('con la ubicación del paciente ordena las sedes por cercanía; sin permiso lo dice', async () => {
      const getCurrentPosition = vi.fn();
      vi.stubGlobal('navigator', { geolocation: { getCurrentPosition } });
      try {
        const p = await pagina([drenaje, kinesio]);

        getCurrentPosition.mockImplementationOnce((ok: PositionCallback) =>
          ok({ coords: { latitude: -31.41, longitude: -64.19 } } as GeolocationPosition),
        );
        p.pedirUbicacion();
        expect(p.estadoUbicacion()).toBe('LISTA');
        expect(p.sedes()[0].id).toBe(3);
        expect(p.sedes()[0].distancia).not.toBeNull();

        getCurrentPosition.mockImplementationOnce(
          (_ok: PositionCallback, falla: PositionErrorCallback) =>
            falla({ code: 1, PERMISSION_DENIED: 1 } as GeolocationPositionError),
        );
        p.pedirUbicacion();
        expect(p.estadoUbicacion()).toBe('DENEGADA');

        vi.stubGlobal('navigator', {});
        p.pedirUbicacion();
        expect(p.estadoUbicacion()).toBe('NO_DISPONIBLE');
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
