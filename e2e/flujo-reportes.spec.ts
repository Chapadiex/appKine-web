import * as nodeFs from 'node:fs';

import { expect, ingresar, navegar, test } from './support/agenda-real';
import {
  crearOferta,
  crearPersona,
  diaDeTrabajo,
  reservarElPrimeroLibre,
} from './support/sembrado';
import { DIAS_INVENTARIO, cancelarTurno, leerCsv } from './support/sembrado-inventario';

/**
 * E2E del tablero de reportes (G-8, M23) contra el backend REAL: generar el reporte de Turnos de un
 * dia por pantalla y descargar su CSV.
 *
 * <p>El dia es del bloque propio de este spec ({@link DIAS_INVENTARIO}.reporte): nadie mas reserva
 * ahi, asi que los numeros son exactos. Se reservan dos turnos y se cancela uno: el reporte tiene que
 * decir 2 turnos, 1 reservado y 1 cancelado —en la pantalla, con fuente y fecha de corte, y en el
 * CSV—, que es lo que ningun test unitario con `HttpTestingController` podia afirmar.
 */
test.describe('Reportes contra el backend real', () => {
  test('el reporte de turnos de un dia cuenta lo reservado y lo cancelado, y se descarga en CSV', async ({
    page,
    api,
    centro,
  }) => {
    const oferta = await crearOferta(api, centro);
    const { fecha, slots } = await diaDeTrabajo(api, centro, oferta.id, DIAS_INVENTARIO.reporte);
    const persona = await crearPersona(api);
    const queda = await reservarElPrimeroLibre(api, centro, oferta.id, persona.id, slots);
    const cancelado = await reservarElPrimeroLibre(
      api,
      centro,
      oferta.id,
      persona.id,
      slots.filter((s) => s.desde !== queda.inicio),
    );
    await cancelarTurno(api, centro, cancelado, 'El paciente aviso que no viene');

    await ingresar(page, centro);
    // Turnos no tiene secciones clinicas: se genera solo, sin "Ver reporte".
    await navegar(page, '/reportes?reporte=TURNOS');
    await expect(page.getByRole('heading', { name: 'Reportes', level: 1 })).toBeVisible();
    await expect(page.getByLabel('Reporte', { exact: true })).toHaveValue('TURNOS');

    // El dia a mano: "Otro…", las dos fechas y "Aplicar" (escribir no pide nada).
    const generado = page.waitForResponse((r) => {
      const url = new URL(r.url());
      return (
        /\/reportes\/TURNOS$/.test(url.pathname) &&
        url.searchParams.get('desde') === fecha &&
        url.searchParams.get('hasta') === fecha &&
        r.status() === 200
      );
    });
    await page.getByRole('button', { name: 'Otro…' }).click();
    await page.getByLabel('Desde', { exact: true }).fill(fecha);
    await page.getByLabel('Hasta', { exact: true }).fill(fecha);
    await page.getByRole('button', { name: 'Aplicar' }).click();
    await generado;

    // Los numeros grandes de arriba.
    const grande = (etiqueta: string) =>
      page.locator('.grande').filter({
        // La etiqueta trae espacios alrededor: se compara la palabra sola.
        has: page.locator('.grande__etiqueta', { hasText: new RegExp(`^\\s*${etiqueta}\\s*$`) }),
      });
    await expect(grande('Turnos').locator('.grande__valor')).toHaveText('2');
    await expect(grande('Reservados').locator('.grande__valor')).toHaveText('1');

    // Los cancelados, en la pestaña "Por estado": van en la leyenda de la barra apilada (lo que
    // ya esta en la barra no se repite como numero chico).
    await page.getByRole('tab', { name: 'Por estado' }).click();
    const panel = page.getByRole('tabpanel');
    const leyenda = (etiqueta: string) =>
      panel.locator('.apilada__leyenda li').filter({ hasText: new RegExp(`^\\s*${etiqueta}:`) });
    await expect(leyenda('Cancelados').locator('b')).toHaveText('1');
    // Cada numero dice de donde sale: la fuente y el criterio de fecha, del servidor.
    await panel.getByText('¿De dónde sale cada número?').click();
    const origen = panel.locator('dt', { hasText: /^Cancelados$/ }).first();
    await expect(origen).toBeVisible();
    await expect(origen.locator('xpath=following-sibling::dd[1]')).toHaveText(/\S/);

    // El detalle dia por dia, con el estado en palabras.
    await page.getByRole('tab', { name: 'Detalle' }).click();
    const detalle = page.getByRole('region', { name: /^Detalle de / });
    await expect(detalle.getByRole('row').filter({ hasText: /cancelado/i })).toContainText('1');
    await expect(detalle.getByRole('row').filter({ hasText: /reservado/i })).toContainText('1');

    // --- CSV con los mismos filtros ---------------------------------------------------------
    const descarga = page.waitForEvent('download');
    const pedido = page.waitForResponse((r) =>
      new URL(r.url()).pathname.endsWith('/reportes/TURNOS/export'),
    );
    await page.getByRole('button', { name: 'Descargar CSV' }).click();
    const respuesta = await pedido;
    expect(respuesta.status()).toBe(200);
    expect(respuesta.request().headers()['accept']).toContain('text/csv');
    const consulta = new URL(respuesta.url()).searchParams;
    expect(consulta.get('desde')).toBe(fecha);
    expect(consulta.get('hasta')).toBe(fecha);

    const archivo = await descarga;
    // El nombre lo decide el servidor en Content-Disposition (ReporteController).
    expect(archivo.suggestedFilename()).toBe(`reporte-turnos-${fecha}_${fecha}.csv`);
    const filas = leerCsv(nodeFs.readFileSync((await archivo.path())!, 'utf8'));
    expect(filas).toContainEqual(['Reporte', 'TURNOS']);
    expect(filas).toContainEqual(['Desde', fecha]);
    expect(filas).toContainEqual(['Hasta', fecha]);
    const valorDe = (etiqueta: string) => filas.find((f) => f[0] === etiqueta)?.[1];
    expect(valorDe('Turnos')).toBe('2');
    expect(valorDe('Reservados')).toBe('1');
    expect(valorDe('Cancelados')).toBe('1');
    expect(filas).toContainEqual([fecha, 'CANCELADO', '1']);
  });
});
