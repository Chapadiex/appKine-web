import { expect, ingresar, navegar, respuestaDe, test } from './support/agenda-real';
import { fechaLocal, sumarDias } from './support/sembrado';

/**
 * E2E de la pantalla que RESUELVE el horario efectivo de un profesional (`/horarios/efectivo`, M05)
 * contra el backend REAL, en vez de editarlo.
 *
 * <p>No escribe nada; lo que se prueba es que la pantalla pinte lo que el servidor resolvio: los
 * dias con atencion son los que el servidor dice, con su zona. La lectura de espacios en servicio
 * por periodo se saco el 04/12/2026.
 */
test.describe('Disponibilidad resuelta contra el backend real', () => {
  test('horario efectivo: los dias con atencion son los que resuelve el servidor', async ({
    page,
    api,
    centro,
  }) => {
    const desde = fechaLocal(centro.timezone, 40);
    const hasta = sumarDias(desde, 7);
    const resuelto = await api.exigir<{
      timezone: string;
      dias: { fecha: string; franjas?: unknown[] }[];
    }>(
      'GET',
      `/api/v1/consultorios/${centro.consultorioId}/profesionales/${centro.profesional.membershipId}/disponibilidad/efectiva?desde=${desde}&hasta=${hasta}`,
    );
    const conAtencion = resuelto.dias.filter((d) => (d.franjas?.length ?? 0) > 0).length;
    expect(resuelto.dias).toHaveLength(7);

    await ingresar(page, centro);
    await navegar(page, '/horarios/efectivo');
    await expect(
      page.getByRole('heading', { name: 'Horario del profesional', level: 1 }),
    ).toBeVisible();
    await page
      .getByLabel('Profesional', { exact: true })
      .selectOption({ value: String(centro.profesional.membershipId) });
    await page.getByLabel('Desde').fill(desde);
    await page.getByLabel('Hasta (exclusivo)').fill(hasta);
    const consulta = respuestaDe(page, 'GET', /\/disponibilidad\/efectiva$/);
    await page.getByRole('button', { name: 'Resolver el horario' }).click();
    expect((await consulta).status()).toBe(200);

    await expect(page.getByText(`${conAtencion} de 7 días con atención.`)).toBeVisible();
    await expect(page.getByText(resuelto.timezone, { exact: true })).toBeVisible();
    await expect(page.locator('tr.dia-efectivo')).toHaveCount(7);
    await expect(page.locator('tr.dia-efectivo:not(.dia-efectivo--vacio)')).toHaveCount(
      conAtencion,
    );
  });
});
