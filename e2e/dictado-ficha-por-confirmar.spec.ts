import { Page, expect, test } from '@playwright/test';

import { ApiDeLaFicha, PERSONA_ID, instalarApiDeLaFicha } from './support/dictado-ficha-simulada';

/**
 * E2E del dictado de la ficha con datos «por confirmar» (F3 del plan, 09/12/2026), sin backend.
 *
 * <p>Se dicta con el micrófono falso de Chromium; lo que «transcribe» el servidor y lo que contesta el
 * modelo lo fija cada test. Se recorre la pantalla de verdad: grabar, entender con las dos vías,
 * ver el chip y el panel «Por confirmar», resolver y mirar la ficha.
 */
test.use({
  permissions: ['microphone'],
  launchOptions: {
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
});

async function dictar(page: Page, api: ApiDeLaFicha, texto: string): Promise<void> {
  api.texto = texto;
  await page.getByRole('button', { name: 'Dictar la ficha' }).click();
  // El dictado más corto que un segundo no se manda: se graba un poco más.
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Terminar el dictado y cargar' }).click();
}

async function abrir(page: Page): Promise<ApiDeLaFicha> {
  const api = await instalarApiDeLaFicha(page);
  await page.goto(`/pacientes/${PERSONA_ID}/datos-declarados`);
  await expect(page.getByRole('button', { name: 'Dictar la ficha' })).toBeVisible();
  return api;
}

test.describe('Dictado de la ficha: datos por confirmar', () => {
  test('lo que solo ven las reglas queda por confirmar, no se carga y se acepta con un toque', async ({
    page,
  }) => {
    const api = await abrir(page);
    // El modelo entiende el peso y no ve la hipertensión; las reglas sí.
    api.items = [{ campo: 'PESO', valor: '70', cita: 'peso 70' }];
    await dictar(page, api, 'Peso 70, tiene hipertensión');

    await expect(page.locator('.barra__titulo')).toHaveText('Se cargó 1 dato');
    await expect(page.locator('.barra__chip--pendiente')).toHaveText(/1 por confirmar/);
    const panel = page.getByRole('group', { name: /Por confirmar/ });
    await expect(panel).toContainText('Condición');
    await expect(panel).toContainText('Hipertensión');
    expect(api.pedidosDeFicha).toEqual(['Peso 70, tiene hipertensión']);

    // El peso ya está; la condición espera y su campo lleva la marca.
    await expect(page.locator('#ficha-peso')).toHaveValue('70');
    const hipertension = page.getByRole('checkbox', { name: /Hipertensión/ });
    await expect(hipertension).not.toBeChecked();
    await expect(page.locator('.ficha__marca')).toHaveText(/Por confirmar/);
    expect(api.antecedentes).toEqual([]);

    await page.getByRole('button', { name: /Aceptar Condición: Hipertensión/ }).click();

    await expect(hipertension).toBeChecked();
    await expect(page.locator('.ficha__marca')).toHaveCount(0);
    await expect(page.locator('.barra__chip--pendiente')).toHaveCount(0);
    await expect(page.getByRole('group', { name: /Por confirmar/ })).toHaveCount(0);
    expect(api.antecedentes.map((a) => a.codigo)).toEqual(['HIPERTENSION']);
  });

  test('se acepta una duda y «Deshacer» revierte todo el dictado, lo cargado, lo resuelto y lo pendiente', async ({
    page,
  }) => {
    const api = await abrir(page);
    // El modelo entiende el peso y la medicación; las reglas suman «Anticoagulado» por el sintrom.
    api.items = [
      { campo: 'PESO', valor: '70', cita: 'peso 70' },
      { campo: 'ANTECEDENTE', tipo: 'MEDICACION', valor: 'sintrom', cita: 'toma sintrom' },
    ];
    await dictar(page, api, 'Peso 70, toma sintrom, tiene hipertensión');

    const panel = page.getByRole('group', { name: /Por confirmar/ });
    await expect(panel).toContainText('Anticoagulado');
    await expect(page.locator('#ficha-peso')).toHaveValue('70');
    await expect(page.getByRole('checkbox', { name: /Anticoagulado/ })).not.toBeChecked();
    expect(api.antecedentes.map((a) => a.descripcion)).toEqual(['sintrom']);

    await page.getByRole('button', { name: /Aceptar Condición: Anticoagulado/ }).click();

    await expect(page.getByRole('checkbox', { name: /Anticoagulado/ })).toBeChecked();
    await expect(page.locator('.barra__chip--pendiente')).toHaveCount(1);
    await expect(page.getByRole('group', { name: /Por confirmar/ })).toContainText('Hipertensión');

    await page.getByRole('button', { name: /Deshacer/ }).click();

    await expect(page.locator('#ficha-peso')).toHaveValue('');
    await expect(page.getByRole('checkbox', { name: /Anticoagulado/ })).not.toBeChecked();
    await expect(page.getByRole('group', { name: /Por confirmar/ })).toHaveCount(0);
    await expect(page.locator('.ficha__marca')).toHaveCount(0);
    expect(api.antecedentes).toEqual([]);
  });

  test('«Listo» con datos sin resolver los descarta y avisa', async ({ page }) => {
    const api = await abrir(page);
    api.items = [{ campo: 'PESO', valor: '70', cita: 'peso 70' }];
    await dictar(page, api, 'Peso 70, tiene hipertensión');
    await expect(page.locator('.barra__chip--pendiente')).toBeVisible();

    await page.getByRole('button', { name: 'Listo' }).click();

    await expect(page.getByText('Quedó 1 dato sin cargar')).toBeVisible();
    await expect(page.getByRole('group', { name: /Por confirmar/ })).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: /Hipertensión/ })).not.toBeChecked();
    expect(api.antecedentes).toEqual([]);
  });

  test('una condición negada se desmarca sin preguntar y «Deshacer» la vuelve a marcar', async ({
    page,
  }) => {
    const api = await instalarApiDeLaFicha(page);
    api.agregarAntecedente({ tipo: 'MEDICO', descripcion: 'Hipertensión', codigo: 'HIPERTENSION' });
    await page.goto(`/pacientes/${PERSONA_ID}/datos-declarados`);
    const hipertension = page.getByRole('checkbox', { name: /Hipertensión/ });
    await expect(hipertension).toBeChecked();

    // El modelo devuelve la negación como un ítem NEGADO de la condición, no como observación.
    api.items = [
      { campo: 'PESO', valor: '70', cita: 'peso 70' },
      {
        campo: 'CONDICION',
        valor: 'HIPERTENSION',
        origen: 'NEGADO',
        cita: 'no es hipertenso',
      },
    ];
    await dictar(page, api, 'Peso 70, no es hipertenso');

    await expect(page.locator('.barra__titulo')).toHaveText('Se cargó 1 dato y se quitó 1 dato');
    await expect(page.locator('.barra__chip--quitado')).toContainText('Hipertensión');
    await expect(hipertension).not.toBeChecked();
    await expect(page.locator('.barra__chip--pendiente')).toHaveCount(0);
    expect(api.antecedentes).toEqual([]);

    await page.getByRole('button', { name: /Deshacer/ }).click();

    await expect(hipertension).toBeChecked();
    await expect(page.locator('#ficha-peso')).toHaveValue('');
    expect(api.antecedentes.map((a) => a.codigo)).toEqual(['HIPERTENSION']);
  });

  test('las veces por semana del modelo van a su campo y «qué hace» queda sin la frecuencia', async ({
    page,
  }) => {
    const api = await abrir(page);
    api.items = [
      {
        campo: 'DETALLE_ACTIVIDAD',
        valor: 'sale a caminar',
        vecesPorSemana: 3,
        cita: 'sale a caminar tres veces por semana',
      },
    ];
    await dictar(page, api, 'Sale a caminar tres veces por semana');

    await expect(page.locator('#ficha-detalle')).toHaveValue('Sale a caminar');
    await expect(page.locator('#ficha-veces')).toHaveValue('3');
    // Las reglas leen lo mismo con la frecuencia adentro: no queda nada por confirmar.
    await expect(page.locator('.barra__chip--pendiente')).toHaveCount(0);
    await expect
      .poll(() => api.fichasGuardadas.at(-1)?.['detalle'])
      .toBe('Sale a caminar · 3 veces por semana');
  });

  test('si el modelo no responde se carga con las reglas y la barra lo dice sin alarmar', async ({
    page,
  }) => {
    const api = await abrir(page);
    api.items = null;
    await dictar(page, api, 'Peso 70, tiene hipertensión');

    await expect(page.locator('#ficha-peso')).toHaveValue('70');
    await expect(page.getByRole('checkbox', { name: /Hipertensión/ })).toBeChecked();
    await expect(page.locator('.barra__aviso')).toHaveText(
      'Esta vez se leyó sin la IA, solo con las reglas. Revisá que no falte nada.',
    );
    await expect(page.locator('.barra__chip--pendiente')).toHaveCount(0);
  });
});
