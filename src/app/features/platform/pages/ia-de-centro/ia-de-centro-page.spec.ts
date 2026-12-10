import { Location } from '@angular/common';
import { Component, input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { PlataformaService } from '../../../../api/generated';
import { IaDelCentro } from '../../components/ia-del-centro/ia-del-centro';
import { IaDeCentroPage } from './ia-de-centro-page';

@Component({ selector: 'app-ia-del-centro', template: '' })
class IaDelCentroStub {
  readonly orgId = input.required<number>();
}

describe('IaDeCentroPage', () => {
  let fixture: ComponentFixture<IaDeCentroPage>;
  const plataforma = {
    getDatosDeCentroEnPlataforma: vi.fn(() => of({ id: 7, name: 'Kine Norte' })),
  };
  const html = (): HTMLElement => fixture.nativeElement as HTMLElement;

  const abrir = async (orgId: string, nombre?: string): Promise<void> => {
    fixture = TestBed.createComponent(IaDeCentroPage);
    fixture.componentRef.setInput('orgId', orgId);
    if (nombre) fixture.componentRef.setInput('nombre', nombre);
    await fixture.whenStable();
  };

  beforeEach(async () => {
    plataforma.getDatosDeCentroEnPlataforma.mockClear();
    await TestBed.configureTestingModule({
      imports: [IaDeCentroPage],
      providers: [provideRouter([]), { provide: PlataformaService, useValue: plataforma }],
    })
      .overrideComponent(IaDeCentroPage, {
        remove: { imports: [IaDelCentro] },
        add: { imports: [IaDelCentroStub] },
      })
      .compileComponents();
  });

  it('titula con el nombre del query y no lo busca', async () => {
    await abrir('7', 'Kine Centro');
    expect(html().querySelector('h1')?.textContent).toContain(
      'Inteligencia artificial · Kine Centro',
    );
    expect(plataforma.getDatosDeCentroEnPlataforma).not.toHaveBeenCalled();
  });

  it('sin nombre en la dirección, lo lee del centro', async () => {
    await abrir('7');
    expect(plataforma.getDatosDeCentroEnPlataforma).toHaveBeenCalledWith({ orgId: 7 });
    expect(html().querySelector('h1')?.textContent).toContain(
      'Inteligencia artificial · Kine Norte',
    );
  });

  it('con un orgId inválido avisa que el centro no existe', async () => {
    await abrir('abc');
    expect(html().textContent).toContain('Ese centro no existe');
    expect(html().querySelector('app-ia-del-centro')).toBeNull();
    expect(plataforma.getDatosDeCentroEnPlataforma).not.toHaveBeenCalled();
  });

  it('el enlace de volver apunta al listado con la fila abierta', async () => {
    await abrir('7', 'X');
    const enlace = html().querySelector<HTMLAnchorElement>('[data-testid="volver-al-listado"]')!;
    expect(enlace.getAttribute('href')).toBe('/plataforma/suscripciones?abierto=7');
  });

  function veniaDe(router: Router, url: string): void {
    vi.spyOn(router as never, 'lastSuccessfulNavigation' as never, 'get' as never).mockReturnValue(
      signal({ previousNavigation: { finalUrl: router.parseUrl(url) } }) as never,
    );
  }

  it('vuelve atrás si se llegó desde el listado', async () => {
    await abrir('7', 'X');
    const router = TestBed.inject(Router);
    veniaDe(router, '/plataforma/suscripciones?abierto=7&pagina=2');
    const atras = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    const navegar = vi.spyOn(router, 'navigate');
    html().querySelector<HTMLAnchorElement>('[data-testid="volver-al-listado"]')!.click();
    expect(atras).toHaveBeenCalled();
    expect(navegar).not.toHaveBeenCalled();
  });

  it('con link directo navega al listado con la fila abierta', async () => {
    await abrir('7', 'X');
    const router = TestBed.inject(Router);
    const atras = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    const navegar = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    html().querySelector<HTMLAnchorElement>('[data-testid="volver-al-listado"]')!.click();
    expect(atras).not.toHaveBeenCalled();
    expect(navegar).toHaveBeenCalledWith(['/plataforma/suscripciones'], {
      queryParams: { abierto: 7 },
    });
  });

  it('si se venía del historial no vuelve atrás: navega al listado', async () => {
    await abrir('7', 'X');
    const router = TestBed.inject(Router);
    veniaDe(router, '/plataforma/centros/7/consumo-de-ia');
    const atras = vi.spyOn(TestBed.inject(Location), 'back').mockImplementation(() => undefined);
    const navegar = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    html().querySelector<HTMLAnchorElement>('[data-testid="volver-al-listado"]')!.click();
    expect(atras).not.toHaveBeenCalled();
    expect(navegar).toHaveBeenCalled();
  });

  it('con Ctrl+clic deja que el navegador abra otra pestaña', async () => {
    await abrir('7', 'X');
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate');
    const evento = new MouseEvent('click', { ctrlKey: true, cancelable: true, bubbles: true });
    html().querySelector('[data-testid="volver-al-listado"]')!.dispatchEvent(evento);
    expect(evento.defaultPrevented).toBe(false);
    expect(navegar).not.toHaveBeenCalled();
  });
});
