import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';

import { AntecedenteResponseTipoEnum } from '../../../../api/generated/model/antecedente-response';
import { FichaDeIngresoRequestActividadEnum } from '../../../../api/generated/model/ficha-de-ingreso-request';
import { PersonasService } from '../../../../api/generated/api/personas.service';
import { provideApi } from '../../../../api/generated/provide-api';
import { AkineHttpError } from '../../../../core/interceptors/error.interceptor';
import { AvisosStore } from '../../../../core/services/avisos.store';
import { FichaDictada } from '../../models/dictado-de-ficha';
import {
  DatosDeclaradosPage,
  MOTIVO_DESTILDADO,
  MOTIVO_DICTADO_DESHECHO,
  MOTIVO_QUITADO,
  MOTIVO_OBSERVACION_REEMPLAZADA,
  fichaSinElDictado,
} from './datos-declarados-page';
import {
  AdjuntoDeclarado,
  AntecedenteDeclarado,
  DatosDeclaradosApi,
  DatosDeclaradosResponse,
  FichaDeIngresoRequest,
  FichaDeIngresoResponse,
  OcupacionResponse,
} from './datos-declarados.api';

const PERSONA = 25;

function ficha(datos: Record<string, unknown>): FichaDeIngresoResponse {
  return { origen: 'DECLARADO', version: 1, ...datos } as FichaDeIngresoResponse;
}

function dictado(datos: Partial<FichaDictada>): FichaDictada {
  return { condiciones: [], antecedentes: [], ...datos };
}

describe('fichaSinElDictado', () => {
  it('vuelve cada campo dictado a su valor anterior', () => {
    const antes = ficha({ pesoKg: 70, actividad: 'SEDENTARIO', ocupacionId: 1 });
    const actual = ficha({
      pesoKg: 80,
      alturaCm: 175,
      actividad: 'DEPORTISTA',
      ocupacionId: 2,
      ocupacionNombre: 'Programador',
      version: 3,
    });

    const restaurada = fichaSinElDictado(
      {
        dictado: dictado({
          pesoKg: 80,
          alturaCm: 175,
          actividad: FichaDeIngresoRequestActividadEnum.DEPORTISTA,
          ocupacion: 'programador',
        }),
        fichaAntes: antes,
      },
      actual,
    );

    expect(restaurada).toEqual({
      ocupacionId: 1,
      pesoKg: 70,
      alturaCm: undefined,
      actividad: 'SEDENTARIO',
      detalle: undefined,
      version: 3,
    });
  });

  it('respeta lo que se corrigió a mano después del dictado', () => {
    const actual = ficha({ pesoKg: 82, alturaCm: 175, version: 4 });

    const restaurada = fichaSinElDictado(
      { dictado: dictado({ pesoKg: 80, alturaCm: 175 }), fichaAntes: null },
      actual,
    );

    // El peso se corrigio a 82: queda. La altura sigue como se dicto: vuelve a vacia.
    expect(restaurada?.pesoKg).toBe(82);
    expect(restaurada?.alturaCm).toBeUndefined();
  });

  it('el detalle vuelve aunque el dictado no trajera las veces por semana', () => {
    const antes = ficha({ detalle: 'Camina · 2 veces por semana' });
    const actual = ficha({ detalle: 'Fútbol · 2 veces por semana' });

    const restaurada = fichaSinElDictado(
      { dictado: dictado({ detalle: 'fútbol' }), fichaAntes: antes },
      actual,
    );

    expect(restaurada?.detalle).toBe('Camina · 2 veces por semana');
  });

  it('sin nada que cambiar no pide guardar', () => {
    const actual = ficha({ pesoKg: 70 });
    expect(
      fichaSinElDictado({ dictado: dictado({ pesoKg: 70 }), fichaAntes: actual }, actual),
    ).toBeNull();
    expect(fichaSinElDictado({ dictado: dictado({}), fichaAntes: null }, null)).toBeNull();
  });
});

/** Un servidor en memoria con lo declarado de una persona. */
class ServidorFalso {
  antecedentes: AntecedenteDeclarado[] = [];
  ficha: FichaDeIngresoResponse | null = null;
  bajas: { id: number; motivo: string }[] = [];
  fichasGuardadas: FichaDeIngresoRequest[] = [];
  /** Ids que el servidor no deja dar de baja (revisados por un profesional). */
  revisados = new Set<number>();
  adjuntos: AdjuntoDeclarado[] = [];
  subidos: { nombre: string; categoria: string }[] = [];
  ocupacionesAgregadas: string[] = [];
  /** El error con que responde la proxima lectura, si hay. */
  fallaAlLeer: unknown = null;
  private proximoId = 100;

  readonly api: Partial<DatosDeclaradosApi> = {
    ver: () => {
      const falla = this.fallaAlLeer;
      this.fallaAlLeer = null;
      return falla ? throwError(() => falla) : of(this.datos());
    },
    agregarOcupacion: (nombre: string) => {
      this.ocupacionesAgregadas.push(nombre);
      return of({ id: 7, nombre } as OcupacionResponse);
    },
    declararAdjunto: (_persona: number, archivo: File, categoria: string) => {
      this.subidos.push({ nombre: archivo.name, categoria });
      return of({ id: this.proximoId++ } as AdjuntoDeclarado);
    },
    ocupaciones: () => of([{ id: 1, nombre: 'Docente' } as never]),
    declararAntecedente: (
      _persona: number,
      tipo: string,
      descripcion: string,
      _j,
      detalle = {},
    ) => {
      const nuevo = {
        id: this.proximoId++,
        tipo,
        descripcion,
        ...detalle,
      } as AntecedenteDeclarado;
      this.antecedentes.push(nuevo);
      return of(nuevo);
    },
    darDeBaja: (_persona: number, _tipo, id: number, motivo: string): Observable<void> => {
      if (this.revisados.has(id)) {
        return throwError(() => new Error('revisado'));
      }
      this.bajas.push({ id, motivo });
      this.antecedentes = this.antecedentes.filter((a) => a.id !== id);
      this.adjuntos = this.adjuntos.filter((a) => a.id !== id);
      return of(undefined);
    },
    declararFicha: (_persona: number, pedido: FichaDeIngresoRequest) => {
      this.fichasGuardadas.push(pedido);
      this.ficha = ficha({
        ...pedido,
        ocupacionNombre: pedido.ocupacionId === 1 ? 'Docente' : undefined,
        version: (this.ficha?.version ?? 0) + 1,
      } as Partial<FichaDeIngresoResponse>);
      return of(this.ficha);
    },
  };

  datos(): DatosDeclaradosResponse {
    return {
      antecedentes: [...this.antecedentes],
      adjuntos: [...this.adjuntos],
      historiaClinicaId: 9,
      ficha: this.ficha ?? undefined,
    } as DatosDeclaradosResponse;
  }
}

/**
 * El deshacer del dictado de la ficha (09/12/2026): cada toque revierte el ultimo dictado, hasta
 * volver a como estaba antes del primero, sin pisar lo que se cambio a mano.
 */
describe('DatosDeclaradosPage: deshacer dictado', () => {
  let servidor: ServidorFalso;
  let fixture: ComponentFixture<DatosDeclaradosPage>;
  let page: DatosDeclaradosPage;

  beforeEach(async () => {
    servidor = new ServidorFalso();
    await TestBed.configureTestingModule({
      imports: [DatosDeclaradosPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: DatosDeclaradosApi, useValue: servidor.api },
        { provide: PersonasService, useValue: { verPersona: () => of(null) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DatosDeclaradosPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    page = fixture.componentInstance;
    await estabilizar();
  });

  async function estabilizar(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  function botonDeshacer(): HTMLButtonElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector('.declarados__deshacer');
  }

  async function dictar(lo: FichaDictada): Promise<void> {
    await page['cargarDictado'](lo);
    await estabilizar();
  }

  async function deshacer(): Promise<void> {
    botonDeshacer()?.click();
    await estabilizar();
  }

  it('sin dictados no muestra el botón', () => {
    expect(botonDeshacer()).toBeNull();
  });

  it('da de baja lo que cargó el dictado y vuelve la ficha atrás', async () => {
    servidor.ficha = ficha({ pesoKg: 70, version: 1 });
    page['refrescar']();
    await estabilizar();

    await dictar(
      dictado({
        pesoKg: 80,
        condiciones: ['DIABETES'],
        antecedentes: [{ tipo: AntecedenteResponseTipoEnum.ALERGIA, descripcion: 'Penicilina' }],
      }),
    );
    expect(servidor.ficha?.pesoKg).toBe(80);
    expect(servidor.antecedentes).toHaveLength(2);
    expect(botonDeshacer()?.textContent).toContain('Deshacer dictado');

    await deshacer();

    expect(servidor.antecedentes).toHaveLength(0);
    expect(servidor.bajas.every((b) => b.motivo === MOTIVO_DICTADO_DESHECHO)).toBe(true);
    expect(servidor.ficha?.pesoKg).toBe(70);
    expect(botonDeshacer()).toBeNull();
  });

  it('deshace de a uno, del último al primero, hasta el estado inicial', async () => {
    await dictar(dictado({ condiciones: ['DIABETES'] }));
    await dictar(dictado({ condiciones: ['HIPERTENSION'] }));
    expect(botonDeshacer()?.textContent).toContain('2');

    await deshacer();
    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Diabetes']);
    expect(botonDeshacer()?.textContent).not.toContain('2');

    await deshacer();
    expect(servidor.antecedentes).toHaveLength(0);
    expect(botonDeshacer()).toBeNull();
  });

  it('vuelve las observaciones a como estaban', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'OTRO', descripcion: 'Derivado.' } as never);
    page['refrescar']();
    await estabilizar();

    await dictar(
      dictado({
        antecedentes: [{ tipo: AntecedenteResponseTipoEnum.OTRO, descripcion: '10 sesiones.' }],
      }),
    );
    expect(page['observacionActual']()).toBe('Derivado. 10 sesiones.');

    await deshacer();

    expect(page['observacionActual']()).toBe('Derivado.');
    expect(servidor.bajas.at(-1)?.motivo).toBe(MOTIVO_OBSERVACION_REEMPLAZADA);
  });

  it('lo que ya revisó un profesional queda, y lo avisa', async () => {
    const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
    await dictar(dictado({ condiciones: ['DIABETES'] }));
    servidor.revisados.add(servidor.antecedentes[0].id ?? 0);

    await deshacer();

    expect(servidor.antecedentes).toHaveLength(1);
    expect(error).toHaveBeenCalledWith('El dictado no se deshizo del todo', expect.anything());
    expect(botonDeshacer()).toBeNull();
  });
});

/** La pantalla de datos declarados: listas, altas, bajas, tildes, observaciones y archivos. */
describe('DatosDeclaradosPage', () => {
  let servidor: ServidorFalso;
  let fixture: ComponentFixture<DatosDeclaradosPage>;
  let page: DatosDeclaradosPage;

  async function montar(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [DatosDeclaradosPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideApi(''),
        { provide: DatosDeclaradosApi, useValue: servidor.api },
        { provide: PersonasService, useValue: { verPersona: () => of(null) } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(DatosDeclaradosPage);
    fixture.componentRef.setInput('personaId', String(PERSONA));
    page = fixture.componentInstance;
    await estabilizar();
  }

  async function estabilizar(): Promise<void> {
    for (let i = 0; i < 4; i++) {
      fixture.detectChanges();
      await fixture.whenStable();
    }
  }

  function raiz(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function campo<T extends HTMLElement>(selector: string): T {
    const elemento = raiz().querySelector<T>(selector);
    if (!elemento) {
      throw new Error(`No está ${selector}`);
    }
    return elemento;
  }

  function escribir(selector: string, valor: string, evento = 'input'): void {
    const elemento = campo<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(selector);
    elemento.value = valor;
    elemento.dispatchEvent(new Event(evento));
  }

  function casilla(texto: string): HTMLInputElement {
    const etiqueta = Array.from(raiz().querySelectorAll('label')).find(
      (l) => l.textContent?.trim() === texto,
    );
    const entrada = etiqueta?.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (!entrada) {
      throw new Error(`No está la casilla ${texto}`);
    }
    return entrada;
  }

  beforeEach(() => {
    servidor = new ServidorFalso();
  });

  it('lista lo declarado con su detalle y quién lo cargó', async () => {
    servidor.antecedentes.push(
      {
        id: 1,
        tipo: 'QUIRURGICO',
        descripcion: 'Artroscopía',
        zona: 'Rodilla derecha',
        anio: 2019,
        cargadoPorNombre: 'Ana',
        registradoEn: '2026-11-14T12:00:00Z',
      } as never,
      {
        id: 2,
        tipo: 'ALERGIA',
        descripcion: 'Penicilina',
        revisadoEn: '2026-11-15T12:00:00Z',
        revisadoPorNombre: 'Dr. Pérez',
      } as never,
    );
    servidor.adjuntos.push({
      id: 3,
      categoria: 'ESTUDIO',
      nombreArchivo: 'rx.pdf',
      subidoEn: '2026-11-12T12:00:00Z',
    } as never);
    await montar();

    const texto = raiz().textContent ?? '';
    expect(texto).toContain('Artroscopía');
    expect(texto).toContain('(Rodilla derecha · 2019)');
    expect(texto).toContain('Revisado');
    expect(texto).toContain('rx.pdf');
    const fila = campo('.declarados__texto');
    expect(fila.title).toContain('Sin revisar · Ana');
    // Lo revisado no tiene "Quitar".
    expect(raiz().querySelector('[aria-label="Quitar Penicilina"]')).toBeNull();
  });

  it('sin descripción no agrega y lo dice; con descripción agrega la cirugía', async () => {
    await montar();

    campo<HTMLFormElement>('form.declarados__linea').dispatchEvent(new Event('submit'));
    await estabilizar();
    expect(raiz().textContent).toContain('Escribí lo que declara el paciente.');
    expect(servidor.antecedentes).toHaveLength(0);

    escribir('#declarados-tipo', 'QUIRURGICO', 'change');
    await estabilizar();
    escribir(
      '#declarados-zona',
      campo<HTMLSelectElement>('#declarados-zona').options[1].value,
      'change',
    );
    escribir('#declarados-descripcion', 'Menisco');
    await estabilizar();
    campo<HTMLFormElement>('form.declarados__linea').dispatchEvent(new Event('submit'));
    await estabilizar();

    expect(servidor.antecedentes).toHaveLength(1);
    expect(servidor.antecedentes[0]).toMatchObject({ tipo: 'QUIRURGICO', descripcion: 'Menisco' });
    expect(servidor.antecedentes[0].zona).toBeTruthy();
    expect(campo<HTMLInputElement>('#declarados-descripcion').value).toBe('');
  });

  it('"Quitar" da de baja con el motivo fijo', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'ALERGIA', descripcion: 'Polen' } as never);
    servidor.adjuntos.push({ id: 3, categoria: 'ESTUDIO', nombreArchivo: 'rx.pdf' } as never);
    await montar();

    campo<HTMLButtonElement>('[aria-label="Quitar Polen"]').click();
    campo<HTMLButtonElement>('[aria-label="Quitar rx.pdf"]').click();
    await estabilizar();

    expect(servidor.bajas).toEqual([
      { id: 1, motivo: MOTIVO_QUITADO },
      { id: 3, motivo: MOTIVO_QUITADO },
    ]);
    expect(raiz().textContent).toContain('Nada declarado todavía.');
  });

  it('tildar una enfermedad la declara y destildarla la da de baja', async () => {
    await montar();

    casilla('Diabetes').click();
    await estabilizar();
    expect(servidor.antecedentes[0]).toMatchObject({ tipo: 'MEDICO', codigo: 'DIABETES' });

    casilla('Diabetes').click();
    await estabilizar();
    expect(servidor.bajas).toEqual([{ id: 100, motivo: MOTIVO_DESTILDADO }]);
  });

  it('las condiciones típicas y "Otra" se cargan sin código y se destildan', async () => {
    await montar();

    casilla('Artrosis').click();
    await estabilizar();
    page['agregarOtraCondicion']('Migraña');
    page['agregarOtraCondicion']('migraña');
    await estabilizar();
    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Artrosis', 'Migraña']);

    casilla('Artrosis').click();
    await estabilizar();
    expect(servidor.bajas).toEqual([{ id: 100, motivo: MOTIVO_DESTILDADO }]);
  });

  it('las observaciones nuevas reemplazan a las anteriores al salir del campo', async () => {
    servidor.antecedentes.push({ id: 1, tipo: 'OTRO', descripcion: 'Derivado.' } as never);
    await montar();
    expect(campo<HTMLTextAreaElement>('#declarados-observaciones').value).toBe('Derivado.');

    escribir('#declarados-observaciones', 'Derivado por traumatólogo.', 'blur');
    await estabilizar();

    expect(servidor.antecedentes.map((a) => a.descripcion)).toEqual(['Derivado por traumatólogo.']);
    expect(servidor.bajas).toEqual([{ id: 1, motivo: MOTIVO_OBSERVACION_REEMPLAZADA }]);
  });

  it('si no carga lo dice y deja reintentar', async () => {
    servidor.fallaAlLeer = new Error('caido');
    await montar();
    expect(raiz().textContent).toContain('No pudimos cargar los datos declarados');

    Array.from(raiz().querySelectorAll('button'))
      .find((b) => b.textContent?.includes('Volver a intentar'))
      ?.click();
    await estabilizar();
    expect(raiz().textContent).toContain('Ficha de ingreso');
  });

  it('sin perfil de paciente manda a la ficha', async () => {
    servidor.fallaAlLeer = new AkineHttpError(
      409,
      { type: 'https://akine.app/problems/persona-sin-perfil-paciente', status: 409 },
      false,
    );
    await montar();
    expect(raiz().textContent).toContain('Esta persona no tiene perfil de paciente');
  });

  it('una ocupación nueva se agrega al catálogo y a la ficha', async () => {
    await montar();

    page['agregarOcupacion']('Kinesióloga');
    await estabilizar();

    expect(servidor.ocupacionesAgregadas).toEqual(['Kinesióloga']);
    expect(servidor.fichasGuardadas.at(-1)?.ocupacionId).toBe(7);
  });

  it('un archivo soltado se sube con la categoría elegida', async () => {
    await montar();
    escribir('#declarados-categoria', 'INFORME', 'change');
    const zona = campo('.declarados__soltar');

    const arrastre = new Event('dragover') as DragEvent;
    zona.dispatchEvent(arrastre);
    await estabilizar();
    expect(zona.classList).toContain('declarados__soltar--activo');

    const soltar = new Event('drop') as DragEvent & { dataTransfer: unknown };
    Object.defineProperty(soltar, 'dataTransfer', {
      value: { files: [new File(['%PDF'], 'informe.pdf', { type: 'application/pdf' })] },
    });
    zona.dispatchEvent(soltar);
    await estabilizar();

    expect(servidor.subidos).toEqual([{ nombre: 'informe.pdf', categoria: 'INFORME' }]);
    expect(zona.classList).not.toContain('declarados__soltar--activo');
  });

  it('"Ver" abre y cierra el visor del archivo', async () => {
    servidor.adjuntos.push({ id: 3, categoria: 'IMAGEN', nombreArchivo: 'foto.jpg' } as never);
    await montar();
    const ver = campo<HTMLButtonElement>('.declarados__ver');

    ver.click();
    await estabilizar();
    expect(ver.getAttribute('aria-expanded')).toBe('true');
    expect(page['descargaDe'](3)).toBeTypeOf('function');

    ver.click();
    await estabilizar();
    expect(ver.getAttribute('aria-expanded')).toBe('false');
  });

  it('un error del dictado se muestra como aviso', async () => {
    await montar();
    const error = vi.spyOn(TestBed.inject(AvisosStore), 'error');
    page['problemaDeDictado']('No se entendió');
    expect(error).toHaveBeenCalledWith('Dictado', { descripcion: 'No se entendió' });
  });
});
