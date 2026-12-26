import { expect, test } from '@playwright/test';
import { silentWav } from '../fixtures/wav';

test('imports and previews local timer sounds, remembers settings, and does not replay on resume', async ({ page, context, browserName }) => {
  await page.addInitScript(() => {
    const play = HTMLMediaElement.prototype.play;
    document.documentElement?.setAttribute('data-test-audio-attempts', '0');
    HTMLMediaElement.prototype.play = function () {
      const root = document.documentElement;
      root.setAttribute('data-test-audio-attempts', String(Number(root.getAttribute('data-test-audio-attempts')) + 1));
      root.setAttribute('data-test-audio-volume', String(this.volume));
      return play.call(this).then(() => { root.setAttribute('data-test-audio-playing', 'true'); }).catch(error => {
        root.setAttribute('data-test-audio-error', error.name);
        throw error;
      });
    };
  });
  await page.goto('/');
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const mute = page.getByRole('checkbox', { name: 'Silenciar todos os sons' });
  await expect(mute).toBeChecked();
  const group = page.getByRole('group', { name: 'Início do foco', exact: true });
  const chooser = group.getByLabel('Importar áudio · Início do foco', { exact: true });
  await chooser.setInputFiles({ name: 'long.wav', mimeType: 'audio/wav', buffer: silentWav(50_000) });
  await expect(page.getByRole('alert')).toContainText('Não foi possível importar este áudio');
  await chooser.setInputFiles({ name: 'cue.wav', mimeType: 'audio/wav', buffer: silentWav() });
  await expect(group.getByText('cue.wav', { exact: true })).toBeVisible();
  const preview = group.getByRole('button', { name: 'Ouvir prévia' });
  await expect(preview).toBeDisabled();
  const enable = group.getByRole('checkbox', { name: 'Ativar neste evento' });
  await expect(enable).not.toBeChecked();
  await enable.press('Space');
  await expect(enable).toBeChecked();
  await mute.press('Space');
  await expect(mute).not.toBeChecked();
  const volume = page.getByRole('combobox', { name: 'Volume', exact: true });
  await volume.selectOption('60');
  await expect(volume).toHaveValue('60');
  const progress = page.getByRole('combobox', { name: 'Sons de progresso', exact: true });
  const focusOnly = page.getByRole('checkbox', { name: 'Tocar progresso apenas no foco', exact: true });
  await progress.selectOption('2');
  await focusOnly.click();
  await expect(focusOnly).toBeChecked();
  const source = group.getByRole('combobox', { name: 'Som do evento' });
  await source.selectOption('glass');
  await expect(source).toHaveValue('glass');
  await expect(enable).toBeChecked();
  await source.selectOption('custom');
  await expect(group.getByText('cue.wav', { exact: true })).toBeVisible();
  await preview.click();
  const root = page.locator('html');
  await expect(root).toHaveAttribute('data-test-audio-attempts', '1');
  await expect(root).toHaveAttribute('data-test-audio-volume', '0.6');
  if (browserName === 'webkit' && process.platform === 'win32') {
    await expect.poll(async () => (await root.getAttribute('data-test-audio-playing')) === 'true' ||
      (await root.getAttribute('data-test-audio-error')) === 'NotSupportedError').toBe(true);
    if (await root.getAttribute('data-test-audio-error') === 'NotSupportedError') {
      await expect(page.getByRole('alert')).toContainText('Não foi possível tocar a prévia');
    }
  } else {
    await expect(root).toHaveAttribute('data-test-audio-playing', 'true');
  }

  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('timer')).toHaveText('25:00');
  await page.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await expect(enable).toBeChecked();
  await expect(volume).toHaveValue('60');
  await expect(progress).toHaveValue('2');
  await expect(focusOnly).toBeChecked();
  const offlinePresets = await page.evaluate(async () => {
    return Promise.all(['glass', 'ceramic', 'frost', 'felt'].map(async name => {
      const response = await fetch('/sounds/' + name + '.wav');
      const wave = await response.arrayBuffer();
      return response.ok && wave.byteLength > 44 && new DataView(wave).getUint32(0) === 0x52494646;
    }));
  });
  expect(offlinePresets).toEqual([true, true, true, true]);
  await page.getByRole('button', { name: 'Foco', exact: true }).click();
  await page.getByRole('button', { name: 'Iniciar foco' }).click();
  await expect(root).toHaveAttribute('data-test-audio-attempts', '1');
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pausar', exact: true })).toBeVisible();
  await expect(root).toHaveAttribute('data-test-audio-attempts', '1');
});
