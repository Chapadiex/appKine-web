import { expect, test } from '@playwright/test';

import {
  PERSONA_ID,
  SESION_ID,
  instalarApiDeLaEvolucion,
} from './support/evolucion-carga-simulada';

/**
 * E2E de la carga de los datos de la evolución del paciente (contrato 0.239.0), sin backend.
 *
 * <p>El recorrido de un profesional: abre un caso con su zona y lado, le carga una meta y dos
 * actividades del paciente, y en la sesión registra cuánto puede hacer cada actividad de 0 a 10.
 * Cada paso se vuelve a leer de la API simulada, así que lo que se ve es lo que se guardó.
 */
test.describe('Evolución del paciente: carga de los datos', () => {
  test('abre un caso con zona, carga una meta y dos actividades, y las registra en la sesión', async ({
    page,
  }) => {
    const noSimulados: string[] = [];
    const api = await instalarApiDeLaEvolucion(page, noSimulados);

    // --- 1. Abrir el caso con zona y lado ---------------------------------------------
    await page.goto(`/historia-clinica/personas/${PERSONA_ID}`);
    await page.getByRole('button', { name: 'Abrir un caso' }).click();
    const panel = page.locator('dialog.panel-lateral');
    await panel
      .getByLabel('Actividad que motiva el caso')
      .selectOption({ label: 'Kinesiologia individual' });
    await panel.getByLabel('Diagnostico presuntivo').fill('Esguince de rodilla');
    await panel.getByRole('button', { name: 'Abrir el caso' }).click();
    // Sin zona no sale: es obligatoria en un caso nuevo.
    await expect(panel.getByText('Elegí la zona del caso.')).toBeVisible();
    expect(api.altasDeCaso).toEqual([]);

    await panel.getByLabel('Zona').selectOption({ label: 'Rodilla' });
    await panel.getByLabel('Lado').selectOption({ label: 'Derecha' });
    await panel.getByRole('button', { name: 'Abrir el caso' }).click();

    await expect(page).toHaveURL(new RegExp(`/historia-clinica/personas/${PERSONA_ID}/casos/9$`));
    expect(api.altasDeCaso[0]).toMatchObject({ zona: 'RODILLA', lateralidad: 'DERECHA' });
    await expect(page.getByTestId('caso-zona')).toHaveText(/Rodilla · Derecha/);

    // --- 2. Una meta -------------------------------------------------------------------
    const seccion = page.getByRole('region', { name: 'Metas y actividades' });
    await seccion.getByRole('button', { name: 'Agregar meta' }).click();
    await seccion.getByLabel('Medida').selectOption({ label: 'Flexión de rodilla (grados)' });
    // El lado sale del caso.
    await expect(seccion.getByLabel('Lado')).toHaveValue('DERECHA');
    await seccion.getByLabel(/Valor buscado/).fill('120');
    await seccion.getByLabel(/Para cuándo/).fill('2027-02-01');
    await seccion.getByRole('button', { name: 'Guardar la meta' }).click();
    await expect(seccion.getByRole('list', { name: 'Metas del caso' })).toContainText(
      'Derecha · Meta: 120 grados · Para el 01/02/2027',
    );

    // --- 3. Dos actividades ------------------------------------------------------------
    for (const nombre of ['Subir escaleras', 'Correr']) {
      await seccion.getByLabel('Nueva actividad').fill(nombre);
      await seccion.getByRole('button', { name: 'Agregar', exact: true }).click();
      await expect(seccion.getByRole('list', { name: 'Actividades del paciente' })).toContainText(
        nombre,
      );
    }
    await expect(seccion).toContainText('2 de 3');

    // --- 4. En la sesión: cuánto puede hacer cada actividad ----------------------------
    await page.goto(`/atencion/sesiones/${SESION_ID}`);
    const bloque = page.getByRole('region', { name: 'Actividades del paciente' });
    await expect(bloque.getByRole('group', { name: /^Subir escaleras/ })).toBeVisible();
    await bloque
      .getByRole('group', { name: /^Subir escaleras/ })
      .getByRole('button', { name: '4 de 10' })
      .click();
    await expect(bloque).toContainText('Guardado');
    await bloque
      .getByRole('group', { name: /^Correr/ })
      .getByRole('button', { name: '2 de 10' })
      .click();
    await expect(bloque).toContainText('Guardado');

    // Cada toque manda la lista completa (el PUT es un reemplazo).
    expect(api.valoresRecibidos.at(-1)).toEqual({
      valores: [
        { actividadId: expect.any(Number), valor: 4 },
        { actividadId: expect.any(Number), valor: 2 },
      ],
    });

    // Al volver a entrar, lo registrado está elegido.
    await page.reload();
    await expect(
      page
        .getByRole('region', { name: 'Actividades del paciente' })
        .getByRole('group', { name: /^Correr/ })
        .getByRole('button', { name: '2 de 10' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });
});
