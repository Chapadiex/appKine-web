import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { provideApi } from '../../../../api/generated/provide-api';
import { errorInterceptor } from '../../../../core/interceptors/error.interceptor';
import { PermissionsStore } from '../../../../core/services/permissions.store';
import { TenantContextStore } from '../../../../core/services/tenant-context.store';
import { TIMEOUT_AXE, esperarSinViolaciones } from '../../../../core/testing/axe';
import { crearConCabeceraDeFichaFija } from '../../../../layout/cabecera-de-ficha-fija/cabecera-de-ficha-fija.testing';
import { VisitaClinica } from '../../services/visita-clinica';
import {
  COMPARACION_MARTA,
  EVOLUCION_LUCAS,
  EVOLUCION_MARTA,
  PERSONA_LUCAS,
  PERSONA_MARTA,
} from '../pruebas/datos-de-prueba';
import { coincideLaMedida } from '../components/graficos/tabla-de-medidas/tabla-de-medidas';
import { EvolucionDelPacientePage } from './evolucion-del-paciente-page';

const PERSONA = 12;
const HISTORIA_POR_PERSONA = `/api/v1/historias-clinicas/por-persona/${PERSONA}`;
const HEADER = 'X-Justificacion-Acceso';
const HISTORIA = {
  id: 90,
  personaId: PERSONA,
  personaNombreCompleto: 'Gómez, Marta',
  personaDocumento: 'DNI 20111222',
  abiertaEn: '2023-03-06T12:00:00Z',
};
const delaPersona = (hc: number) => `/api/v1/consultorios/3/historias/${hc}/evolucion`;
const delCaso = (caso: number) => `/api/v1/consultorios/3/casos/${caso}/evolucion`;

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

/**
 * La pestaña «Evolución»: la misma visita que la historia (el motivo viaja en cada lectura), los
 * estados de la pantalla y el recorrido de la maqueta (cambiar de problema, historial, comparar).
 */
describe('EvolucionDelPacientePage', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EvolucionDelPacientePage],
      providers: [
        provideHttpClient(withInterceptors([errorInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        VisitaClinica,
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(TenantContextStore).select({
      organizationId: 1,
      organizationName: 'Centro Belgrano',
      consultorioId: 3,
      consultorioName: 'Sede Centro',
    });
  });

  afterEach(() => {
    http
      .match((r) => r.url.endsWith('/me/permissions'))
      .forEach((r) => r.flush({ permissions: [] }));
    // Las actividades se piden cuando un caso no trae función; acá no son lo que se prueba.
    http
      .match((r) => r.url.endsWith('/actividades'))
      .filter((r) => !r.cancelled)
      .forEach((r) => r.flush([]));
    http.verify();
  });

  async function montar(): Promise<ComponentFixture<EvolucionDelPacientePage>> {
    const fixture = crearConCabeceraDeFichaFija(EvolucionDelPacientePage);
    TestBed.inject(VisitaClinica).iniciar(PERSONA);
    await estabilizar(fixture);
    return fixture;
  }

  async function estabilizar(fixture: ComponentFixture<EvolucionDelPacientePage>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const texto = (fixture: ComponentFixture<EvolucionDelPacientePage>) =>
    ((fixture.nativeElement as HTMLElement).textContent ?? '').replace(/\s+/g, ' ');

  /** Contesta la historia, los casos y la evolución del caso abierto. */
  async function abrirConDatos(
    persona = PERSONA_MARTA,
    evolucion = EVOLUCION_MARTA,
  ): Promise<ComponentFixture<EvolucionDelPacientePage>> {
    const fixture = await montar();
    http.expectOne(HISTORIA_POR_PERSONA).flush({ ...HISTORIA, id: persona.historiaClinicaId });
    await estabilizar(fixture);
    http.expectOne(delaPersona(persona.historiaClinicaId!)).flush(persona);
    await estabilizar(fixture);
    http.expectOne(delCaso(evolucion.casoId!)).flush(evolucion);
    await estabilizar(fixture);
    return fixture;
  }

  function chip(fixture: ComponentFixture<EvolucionDelPacientePage>, inicio: string) {
    const botones = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
      '.chip-tactil',
    );
    const encontrado = Array.from(botones).find((b) => b.textContent?.trim().startsWith(inicio));
    if (!encontrado) {
      throw new Error(`No hay chip «${inicio}»`);
    }
    return encontrado;
  }

  it('mientras lee dice que está cargando', async () => {
    const fixture = await montar();
    expect(texto(fixture)).toContain('Cargando la evolución…');
    http.expectOne(HISTORIA_POR_PERSONA).flush(HISTORIA);
    await estabilizar(fixture);
    http.expectOne(delaPersona(90)).flush(PERSONA_MARTA);
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Cargando la evolución del caso…');
    http.expectOne(delCaso(40)).flush(EVOLUCION_MARTA);
  });

  it('sin relación asistencial pide el motivo y lo manda en cada lectura', async () => {
    const fixture = await montar();
    http
      .expectOne(HISTORIA_POR_PERSONA)
      .flush(SIN_RELACION, { status: 403, statusText: 'Forbidden' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Declará el motivo del acceso');

    TestBed.inject(VisitaClinica).declarar('Interconsulta');
    await estabilizar(fixture);
    const historia = http.expectOne(HISTORIA_POR_PERSONA);
    expect(historia.request.headers.get(HEADER)).toBe('Interconsulta');
    historia.flush(HISTORIA);
    await estabilizar(fixture);
    const casos = http.expectOne(delaPersona(90));
    expect(casos.request.headers.get(HEADER)).toBe('Interconsulta');
    casos.flush(PERSONA_MARTA);
    await estabilizar(fixture);
    const caso = http.expectOne(delCaso(40));
    expect(caso.request.headers.get(HEADER)).toBe('Interconsulta');
    caso.flush(EVOLUCION_MARTA);
  });

  it('con la pestaña apagada en el despliegue dice que no está habilitada', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA_POR_PERSONA).flush(HISTORIA);
    await estabilizar(fixture);
    http.expectOne(delaPersona(90)).flush(NO_ENCONTRADO, { status: 404, statusText: 'Not Found' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('La evolución no está habilitada en este centro.');
  });

  it('sin historia clínica lo dice y lleva a la historia', async () => {
    const fixture = await montar();
    http
      .expectOne(HISTORIA_POR_PERSONA)
      .flush(NO_ENCONTRADO, { status: 404, statusText: 'Not Found' });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Todavía no tiene historia clínica');
  });

  it('un paciente sin casos lo dice en una línea con su acción', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA_POR_PERSONA).flush(HISTORIA);
    await estabilizar(fixture);
    http.expectOne(delaPersona(90)).flush({ historiaClinicaId: 90, casos: [] });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Todavía no tiene casos clínicos');
    expect(texto(fixture)).toContain('Ir a la historia clínica');
  });

  it('un error del servidor se muestra con su mensaje y se puede reintentar', async () => {
    const fixture = await montar();
    http
      .expectOne(HISTORIA_POR_PERSONA)
      .flush(
        { type: 'about:blank', status: 500, detail: 'Falla' },
        { status: 500, statusText: 'Error' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('No pudimos abrir la evolución');
    const reintentar = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('button'),
    ).find((b) => b.textContent?.trim() === 'Reintentar')!;
    reintentar.click();
    await estabilizar(fixture);
    http.expectOne(HISTORIA_POR_PERSONA).flush(HISTORIA);
    await estabilizar(fixture);
    http.expectOne(delaPersona(90)).flush(PERSONA_MARTA);
    await estabilizar(fixture);
    http.expectOne(delCaso(40)).flush(EVOLUCION_MARTA);
  });

  it('Marta: abre en el problema que se está tratando, con todas las secciones', async () => {
    const fixture = await abrirConDatos();
    const t = texto(fixture);
    expect(t).toContain('Para hoy');
    expect(t).toContain('OSDE: quedan 2 autorizadas');
    expect(chip(fixture, 'Rodilla derecha').getAttribute('aria-pressed')).toBe('true');
    expect(t).toContain('Caso 4 · Gonalgia, recaída');
    expect(t).toContain('Cómo viene');
    expect(t).toContain('Desde la última sesión');
    expect(t).toContain('Sesión por sesión');
    expect(t).toContain('Todas las medidas');
    expect(t).toContain('7 medidas con su tendencia');
    // La banda dice de quién es, con lo que trajo la historia.
    expect(t).toContain('Gómez, Marta');
  });

  it('cambiar de problema lee ese caso una vez; «Para hoy» sigue siendo del caso abierto', async () => {
    const fixture = await abrirConDatos();
    chip(fixture, 'Columna lumbar').click();
    await estabilizar(fixture);
    const lumbar = http.expectOne(delCaso(10));
    lumbar.flush({ ...EVOLUCION_LUCAS, casoId: 10, desdeLaUltimaSesion: null });
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Caso 1 · Lumbalgia mecánica');
    expect(texto(fixture)).toContain('OSDE: quedan 2 autorizadas');
    // Un caso cerrado no tiene «Desde la última sesión»: es para atender.
    expect(texto(fixture)).not.toContain('Desde la última sesión');

    chip(fixture, 'Rodilla derecha').click();
    await estabilizar(fixture);
    http.expectNone(delCaso(40));
    expect(texto(fixture)).toContain('Caso 4 · Gonalgia, recaída');
  });

  it('el historial completo reúne todos los casos y un clic abre ese problema', async () => {
    const fixture = await abrirConDatos();
    chip(fixture, 'Historial completo').click();
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Línea de tiempo');
    expect(texto(fixture)).toContain('Resumen por caso');
    expect(texto(fixture)).toContain('Para hoy');

    const caso = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      'tbody tr:nth-child(2) button',
    )!;
    caso.click();
    await estabilizar(fixture);
    http.expectOne(delCaso(30)).flush({ ...EVOLUCION_LUCAS, casoId: 30 });
    await estabilizar(fixture);
    expect(chip(fixture, 'Hombro izquierdo').getAttribute('aria-pressed')).toBe('true');
  });

  it('comparar pide la comparación con el episodio anterior y vuelve al caso actual', async () => {
    const fixture = await abrirConDatos();
    const radios = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
      'app-encabezado-del-caso input[type=radio]',
    );
    radios[1].click();
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Comparando los episodios…');
    const pedido = http.expectOne((r) => r.url === `${delCaso(40)}/comparacion`);
    expect(pedido.request.params.get('con')).toBe('20');
    pedido.flush(COMPARACION_MARTA);
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Este episodio contra el de 2024');
    const html = fixture.nativeElement as HTMLElement;
    expect(html.querySelector('app-como-viene')).toBeNull();

    radios[0].click();
    await estabilizar(fixture);
    expect(html.querySelector('app-como-viene')).not.toBeNull();
    expect(html.querySelector('app-comparar-episodios')).toBeNull();
  });

  it('Lucas: un caso con pocos datos y sin nada con qué comparar', async () => {
    const fixture = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
    const t = texto(fixture);
    expect(t).toContain('Primeras sesiones: todavía se compara contra la evaluación inicial.');
    expect(t).toContain('Historial completo · 1 caso');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        'app-encabezado-del-caso app-segmentado',
      ),
    ).toBeNull();
  });

  it('sin función ni metas cargadas, ofrece cargarlas en el caso solo con permiso de escritura', async () => {
    const sinPermiso = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
    expect(texto(sinPermiso)).toContain('Sin datos de función cargados');
    expect(
      (sinPermiso.nativeElement as HTMLElement).querySelector('.como-viene__cargar'),
    ).toBeNull();
    sinPermiso.destroy();
  });

  it('con permiso de escritura, el vacío lleva al detalle del caso abierto', async () => {
    vi.spyOn(TestBed.inject(PermissionsStore), 'tiene').mockImplementation(
      (permiso) => permiso === 'hc:read' || permiso === 'hc:write',
    );
    const fixture = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
    const enlaces = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>(
        '.como-viene__cargar',
      ),
    );
    expect(enlaces.map((a) => a.getAttribute('href'))).toEqual([
      `/historia-clinica/personas/${PERSONA}/casos/70`,
      `/historia-clinica/personas/${PERSONA}/casos/70`,
    ]);
  });

  it('si falla la evolución del caso, lo dice ahí y deja reintentar', async () => {
    const fixture = await montar();
    http.expectOne(HISTORIA_POR_PERSONA).flush(HISTORIA);
    await estabilizar(fixture);
    http.expectOne(delaPersona(90)).flush(PERSONA_MARTA);
    await estabilizar(fixture);
    http
      .expectOne(delCaso(40))
      .flush(
        { type: 'about:blank', status: 500, detail: 'Falla' },
        { status: 500, statusText: 'Error' },
      );
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('No pudimos cargar la evolución del caso');
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Reintentar')!
      .click();
    await estabilizar(fixture);
    http.expectOne(delCaso(40)).flush(EVOLUCION_MARTA);
    await estabilizar(fixture);
    expect(texto(fixture)).toContain('Cómo viene');
  });

  it(
    'no tiene violaciones de accesibilidad',
    async () => {
      const fixture = await abrirConDatos();
      await esperarSinViolaciones(fixture.nativeElement as HTMLElement);
    },
    TIMEOUT_AXE,
  );

  describe('función sin valores en sesiones cerradas (P7)', () => {
    const actividades = `/api/v1/consultorios/3/casos/${EVOLUCION_LUCAS.casoId}/actividades`;

    it('con actividades cargadas y sin valores dice eso, sin ofrecer cargarlas', async () => {
      const fixture = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
      const pedido = http.expectOne(actividades);
      expect(pedido.request.method).toBe('GET');
      pedido.flush([{ id: 5, casoId: EVOLUCION_LUCAS.casoId, nombre: 'Correr', orden: 1 }]);
      await estabilizar(fixture);
      expect(texto(fixture)).toContain(
        'Actividades cargadas; todavía sin valores en sesiones cerradas',
      );
      expect(texto(fixture)).not.toContain('Sin datos de función cargados');
      expect(texto(fixture)).not.toContain('Cargarlos en el caso');
    });

    it('sin actividades sigue diciendo que no hay datos de función', async () => {
      const fixture = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
      http.expectOne(actividades).flush([]);
      await estabilizar(fixture);
      expect(texto(fixture)).toContain('Sin datos de función cargados');
    });

    it('si la lectura de actividades falla, queda como sin datos de función', async () => {
      const fixture = await abrirConDatos(PERSONA_LUCAS, EVOLUCION_LUCAS);
      http.expectOne(actividades).flush(NO_ENCONTRADO, { status: 404, statusText: 'Not Found' });
      await estabilizar(fixture);
      expect(texto(fixture)).toContain('Sin datos de función cargados');
    });

    it('con la función en la evolución no pide las actividades', async () => {
      await abrirConDatos();
      http.expectNone((r) => r.url.endsWith('/actividades'));
    });
  });

  describe('enlaces profundos', () => {
    async function conEnlace(
      consulta: string,
    ): Promise<ComponentFixture<EvolucionDelPacientePage>> {
      await TestBed.inject(Router).navigateByUrl(`/${consulta}`);
      const fixture = await montar();
      document.body.appendChild(fixture.nativeElement);
      http
        .expectOne(HISTORIA_POR_PERSONA)
        .flush({ ...HISTORIA, id: PERSONA_MARTA.historiaClinicaId });
      await estabilizar(fixture);
      http.expectOne(delaPersona(PERSONA_MARTA.historiaClinicaId!)).flush(PERSONA_MARTA);
      await estabilizar(fixture);
      http.expectOne(delCaso(EVOLUCION_MARTA.casoId!)).flush(EVOLUCION_MARTA);
      await estabilizar(fixture);
      await estabilizar(fixture);
      return fixture;
    }

    it('?seccion=sesiones lleva el foco a «Sesión por sesión»', async () => {
      const fixture = await conEnlace('?seccion=sesiones');
      expect(document.activeElement?.id).toBe('sesion-por-sesion-titulo');
      fixture.nativeElement.remove();
    });

    it('?medida= abre «Todas las medidas» con esa fila desplegada y con el foco', async () => {
      const fixture = await conEnlace('?medida=LEFS');
      const raiz = fixture.nativeElement as HTMLElement;
      expect(raiz.querySelector<HTMLDetailsElement>('.evolucion__todas')?.open).toBe(true);
      const fila = raiz.querySelector<HTMLButtonElement>('[data-medida="LEFS-NO_APLICA"]');
      expect(fila?.getAttribute('aria-expanded')).toBe('true');
      expect(document.activeElement).toBe(fila);
      raiz.remove();
    });

    it('una medida que no existe abre «Todas las medidas» sin desplegar ninguna fila', async () => {
      const fixture = await conEnlace('?medida=NO_EXISTE');
      const raiz = fixture.nativeElement as HTMLElement;
      expect(raiz.querySelector<HTMLDetailsElement>('.evolucion__todas')?.open).toBe(true);
      expect(raiz.querySelectorAll('[aria-expanded="true"][data-medida]').length).toBe(0);
      raiz.remove();
    });

    it('sin parámetros no mueve el foco ni abre nada', async () => {
      const fixture = await conEnlace('');
      const raiz = fixture.nativeElement as HTMLElement;
      expect(raiz.querySelector<HTMLDetailsElement>('.evolucion__todas')?.open).toBe(false);
      expect(document.activeElement?.id).not.toBe('sesion-por-sesion-titulo');
      raiz.remove();
    });

    it('coincideLaMedida acepta la clave con o sin guion final y sin mayúsculas', () => {
      expect(coincideLaMedida('LEFS-NO_APLICA', 'LEFS')).toBe(true);
      expect(coincideLaMedida('LEFS-', 'lefs-')).toBe(true);
      expect(coincideLaMedida('GONIO_RODILLA_FLEXION-DERECHA', 'GONIO_RODILLA_FLEXION')).toBe(true);
      expect(
        coincideLaMedida('GONIO_RODILLA_FLEXION-IZQUIERDA', 'gonio_rodilla_flexion-izquierda'),
      ).toBe(true);
      expect(coincideLaMedida('dolor', 'dolor')).toBe(true);
      expect(coincideLaMedida('LEFS-NO_APLICA', 'LEFS-DERECHA')).toBe(false);
      expect(coincideLaMedida('LEFS-NO_APLICA', 'LEF')).toBe(false);
    });
  });
});
