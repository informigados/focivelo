import { test, expect, chromium, type Browser, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { silentWav } from '../fixtures/wav';

test.describe.configure({ mode: 'serial' });
test.skip(process.platform !== 'win32', 'The native WebView2 E2E runner requires Windows.');

let directory: string;
let app: ChildProcess | undefined;
let browser: Browser | undefined;
let main: Page;
const exec = promisify(execFile);

type NativeWindowAction = 'visible' | 'close' | 'fullscreen' | 'widget-top-right' | 'widget-pinned' | 'widget-position';

async function nativeWindow(action: 'widget-position'): Promise<string>;
async function nativeWindow(action: Exclude<NativeWindowAction, 'widget-position'>): Promise<boolean>;
async function nativeWindow(action: NativeWindowAction): Promise<boolean | string> {
  const pid = app?.pid;
  if (!pid) throw new Error('Test application process is missing');
  const result = await exec('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class FociveloTestWindow {
  private delegate bool EnumWindow(IntPtr h, IntPtr data);
  [DllImport("user32.dll")]
  private static extern bool EnumWindows(EnumWindow entry, IntPtr data);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetWindowText(IntPtr h, StringBuilder text, int size);
  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr h, out uint processId);
  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")]
  public static extern bool PostMessage(IntPtr h, uint message, IntPtr w, IntPtr l);
  [StructLayout(LayoutKind.Sequential)]
  private struct Rect { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  private struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }
  [DllImport("user32.dll")]
  private static extern bool GetWindowRect(IntPtr h, out Rect rect);
  [DllImport("user32.dll")]
  private static extern IntPtr MonitorFromWindow(IntPtr h, uint flags);
  [DllImport("user32.dll")]
  private static extern bool GetMonitorInfo(IntPtr h, ref MonitorInfo monitor);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongW")]
  private static extern int GetWindowLong(IntPtr h, int index);
  public static string Position(IntPtr h) {
    Rect rect;
    if (!GetWindowRect(h, out rect)) throw new InvalidOperationException();
    return rect.Left + " " + rect.Top;
  }
  public static bool IsTopmost(IntPtr h) { return (GetWindowLong(h, -20) & 8) != 0; }
  public static bool CoversMonitor(IntPtr h) {
    Rect rect;
    var monitor = new MonitorInfo();
    monitor.Size = Marshal.SizeOf(typeof(MonitorInfo));
    if (!GetWindowRect(h, out rect) || !GetMonitorInfo(MonitorFromWindow(h, 2), ref monitor)) return false;
    return Math.Abs(rect.Left - monitor.Monitor.Left) <= 8 && Math.Abs(rect.Top - monitor.Monitor.Top) <= 8
      && Math.Abs(rect.Right - monitor.Monitor.Right) <= 8 && Math.Abs(rect.Bottom - monitor.Monitor.Bottom) <= 8;
  }
  public static bool IsNearTopRight(IntPtr h) {
    Rect rect;
    var monitor = new MonitorInfo();
    monitor.Size = Marshal.SizeOf(typeof(MonitorInfo));
    if (!GetWindowRect(h, out rect) || !GetMonitorInfo(MonitorFromWindow(h, 2), ref monitor)) return false;
    int top = rect.Top - monitor.Work.Top;
    int right = monitor.Work.Right - rect.Right;
    return top >= 0 && right >= 0 && top <= 48 && right <= 48;
  }
  public static IntPtr Find(uint processId, bool widget) {
    IntPtr result = IntPtr.Zero;
    EnumWindows(delegate (IntPtr h, IntPtr data) {
      uint owner;
      GetWindowThreadProcessId(h, out owner);
      if (owner != processId) return true;
      var title = new StringBuilder(256);
      GetWindowText(h, title, title.Capacity);
      if (widget ? !title.ToString().EndsWith("Mini timer") : title.ToString() != "Focivelo") return true;
      result = h;
      return false;
    }, IntPtr.Zero);
    return result;
  }
}
'@
$hwnd = [FociveloTestWindow]::Find(${pid}, ${action.startsWith('widget-') ? '$true' : '$false'})
if ($hwnd -eq [IntPtr]::Zero) { throw 'Window was not found in the test process' }
${{
  'close': 'if (![FociveloTestWindow]::PostMessage($hwnd, 16, [IntPtr]::Zero, [IntPtr]::Zero)) { exit 1 }',
  'visible': '[FociveloTestWindow]::IsWindowVisible($hwnd)',
  'fullscreen': '[FociveloTestWindow]::CoversMonitor($hwnd)',
  'widget-top-right': '[FociveloTestWindow]::IsNearTopRight($hwnd)',
  'widget-pinned': '[FociveloTestWindow]::IsTopmost($hwnd)',
  'widget-position': '[FociveloTestWindow]::Position($hwnd)',
}[action]}`,
  ], { windowsHide: true });
  return action === 'widget-position' ? result.stdout.trim() : result.stdout.trim() === 'True';
}

async function dragWidget(page: Page, origin: string) {
  const handle = await page.locator('.mini-readout').boundingBox();
  if (!handle) throw new Error('Widget drag handle is missing');
  const dpr = await page.evaluate(() => devicePixelRatio);
  const [left, top] = origin.split(' ').map(Number);
  const x = Math.round(left! + (handle.x + handle.width / 2) * dpr);
  const y = Math.round(top! + (handle.y + handle.height / 2) * dpr);
  await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FociveloDragTest {
  [StructLayout(LayoutKind.Sequential)]
  public struct Point { public int X, Y; }
  [DllImport("user32.dll")]
  public static extern bool SetProcessDpiAwarenessContext(IntPtr dpi);
  [DllImport("user32.dll")]
  public static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")]
  public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extra);
}
'@
$null = [FociveloDragTest]::SetProcessDpiAwarenessContext([IntPtr](-4))
$cursor = New-Object FociveloDragTest+Point
$null = [FociveloDragTest]::GetCursorPos([ref]$cursor)
try {
  $null = [FociveloDragTest]::SetCursorPos(${x}, ${y})
  Start-Sleep -Milliseconds 100
  [FociveloDragTest]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 250
  foreach ($offset in 1..6) {
    $null = [FociveloDragTest]::SetCursorPos((${x} - 12 * $offset), (${y} + 5 * $offset))
    Start-Sleep -Milliseconds 60
  }
} finally {
  [FociveloDragTest]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
  $null = [FociveloDragTest]::SetCursorPos($cursor.X, $cursor.Y)
}
`], { windowsHide: true });
}

async function availablePort() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No loopback port available');
  const port = address.port;
  await new Promise<void>((res, rej) => server.close(err => err ? rej(err) : res()));
  return port;
}

async function verticalGap(page: Page, before: string, after: string) {
  return page.evaluate(({ before, after }) => {
    const above = document.querySelector(before)!.getBoundingClientRect();
    const below = document.querySelector(after)!.getBoundingClientRect();
    return below.top - above.bottom;
  }, { before, after });
}

async function launch() {
  const port = await availablePort();
  const endpoint = `http://127.0.0.1:${port}`;
  const args = `--remote-debugging-port=${port}`;
  let startupOutput = '';
  app = spawn(join(directory, 'focivelo.exe'), [], {
    cwd: directory,
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: args, WEBVIEW2_USER_DATA_FOLDER: join(directory, 'webview') },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  app.stderr?.on('data', chunk => { startupOutput = (startupOutput + String(chunk)).slice(-4000); });
  let spawnError: Error | undefined;
  app.on('error', error => { spawnError = error; });
  try {
    await expect.poll(async () => {
      if (spawnError) throw spawnError;
      if (app?.exitCode != null || app?.signalCode != null) throw new Error('Focivelo exited during startup');
      return fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(2000) }).then(r => r.ok).catch(() => false);
    }, { timeout: 25_000, message: 'The WebView2 debugger should become reachable on loopback' }).toBe(true);
  } catch (cause) {
    throw new Error(`WebView2 startup failed (exit: ${app.exitCode}, signal: ${app.signalCode}).\n${startupOutput}`, { cause });
  }
  browser = await chromium.connectOverCDP(endpoint);
  await expect.poll(() => browser?.contexts()[0]?.pages().length).toBeGreaterThan(0);
  main = browser.contexts()[0]!.pages()[0]!;
  await expect(main.locator('h1')).toBeVisible();
}

async function stop() {
  const process = app;
  if (process && process.exitCode === null && !process.killed) {
    const closed = once(process, 'exit');
    process.kill();
    await closed;
  }
  await browser?.close().catch(() => {});
  app = undefined;
}

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'focivelo-e2e-'));
  await copyFile(resolve(process.env.FOCIVELO_TEST_EXE ?? 'target/debug/focivelo.exe'), join(directory, 'focivelo.exe'));
  await writeFile(join(directory, 'portable.flag'), '');
  await launch();
});

test.afterAll(async () => {
  await stop();
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 });
});

test('uses SQLite through UI and keeps main and widget in sync', async ({}, info) => {
  await expect(main.getByRole('timer')).toHaveText('25:00');
  await expect(main.locator('meta[name="author"]')).toHaveAttribute('content', 'INformigados');
  await main.getByRole('textbox', { name: 'Adicionar tarefa' }).fill('Revisar capítulo');
  await main.getByRole('textbox', { name: 'Adicionar tarefa' }).press('Enter');
  await expect(main.getByRole('checkbox', { name: 'Revisar capítulo' })).toBeVisible();
  await main.getByRole('button', { name: 'Focar', exact: true }).click();
  await expect(main.locator('.dial-task')).toHaveText('Revisar capítulo');
  await main.getByRole('combobox', { name: 'Método' }).selectOption('light');
  await expect(main.getByRole('timer')).toHaveText('12:00');
  const opened = main.context().waitForEvent('page');
  await main.getByRole('button', { name: 'Abrir mini timer' }).click();
  const mini = await opened;
  await expect(mini.getByRole('timer')).toHaveText('12:00');
  await main.screenshot({ path: info.outputPath('desktop-light.png') });
  await expect(mini.getByRole('button', { name: 'Iniciar foco' })).toBeVisible();
  await mini.getByRole('button', { name: 'Iniciar foco' }).click();
  await expect(main.getByRole('button', { name: 'Pausar', exact: true })).toBeEnabled();
  await expect(mini.getByRole('timer')).not.toHaveText('12:00');
  await main.getByRole('button', { name: 'Pausar', exact: true }).click();
  await expect(mini.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  const paused = await main.getByRole('timer').innerText();
  await expect(mini.getByRole('timer')).toHaveText(paused);
  await stop();
  await launch();
  await expect(main.getByRole('timer')).toHaveText(paused);
  await expect(main.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  await expect(main.locator('.dial-task')).toHaveText('Revisar capítulo');
  await main.getByRole('button', { name: 'Encerrar etapa' }).click();
  await main.getByRole('button', { name: 'Cancelar' }).click();
  await expect(main.getByRole('timer')).toHaveText(paused);
  await main.getByRole('button', { name: 'Encerrar etapa' }).click();
  await main.getByRole('button', { name: 'Confirmar' }).click();
  await expect(main.getByRole('button', { name: 'Iniciar pausa' })).toBeVisible();
  await main.getByRole('button', { name: 'Meu ritmo', exact: true }).click();
  await expect(main.getByText('Etapa encerrada')).toBeVisible();
  await expect(main.getByRole('checkbox', { name: 'Ativar sugestões de ritmo' })).not.toBeChecked();
  await main.getByRole('checkbox', { name: 'Ativar sugestões de ritmo' }).click();
  await expect(main.getByText('Ainda aprendendo seu ritmo')).toBeVisible();
});

test('resizes the native widget, synchronizes pinning and restores keyboard focus', async ({}, info) => {
  await main.getByRole('button', { name: 'Widgets', exact: true }).click();
  const circular = main.getByRole('radio', { name: 'Circular' });
  await circular.click();
  await expect(circular).toBeChecked();
  const size = main.getByRole('combobox', { name: 'Tamanho da janela' });
  await size.selectOption('large');
  await expect(size).toHaveValue('large');
  await main.getByRole('combobox', { name: 'Posição na tela' }).selectOption('top_right');
  await expect(main.getByRole('combobox', { name: 'Posição na tela' })).toHaveValue('top_right');
  const opener = main.locator('.widget-settings').getByRole('button', { name: 'Abrir mini timer' });
  const opened = main.context().waitForEvent('page');
  await opener.click();
  const mini = await opened;
  await expect(mini.locator('.mini-circular .dial-progress')).toBeVisible();
  await expect.poll(() => verticalGap(mini, '.mini-face', '.mini-actions')).toBeGreaterThanOrEqual(11.5);
  await expect.poll(() => nativeWindow('widget-top-right')).toBe(true);
  await expect.poll(() => nativeWindow('widget-pinned')).toBe(true);
  await main.getByRole('combobox', { name: 'Posição na tela' }).selectOption('centered');
  await expect.poll(() => nativeWindow('widget-top-right')).toBe(false);
  await main.getByRole('combobox', { name: 'Posição na tela' }).selectOption('top_right');
  await expect.poll(() => nativeWindow('widget-top-right')).toBe(true);
  const tall = await mini.evaluate(() => window.innerHeight);
  await mini.screenshot({ path: info.outputPath('widget-circular.png') });
  const pin = mini.getByRole('button', { name: 'Fixar em primeiro plano' });
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await pin.click();
  await expect(main.getByRole('checkbox', { name: 'Fixar em primeiro plano' })).not.toBeChecked();
  await expect.poll(() => nativeWindow('widget-pinned')).toBe(false);

  const bar = main.getByRole('radio', { name: 'Barra' });
  await bar.click();
  await expect(bar).toBeChecked();
  await size.selectOption('small');
  await expect(size).toHaveValue('small');
  await expect(mini.locator('.mini-bar .mini-progress')).toBeVisible();
  await expect.poll(() => verticalGap(mini, '.mini-actions', '.mini-progress')).toBeGreaterThanOrEqual(11.5);
  await expect.poll(() => mini.evaluate(() => window.innerHeight)).toBeLessThan(tall);
  await expect.poll(() => nativeWindow('widget-top-right')).toBe(true);
  await expect(mini.getByRole('button', { name: 'Iniciar pausa' })).toBeVisible();
  await mini.screenshot({ path: info.outputPath('widget-bar.png') });
  const closed = mini.waitForEvent('close');
  await mini.keyboard.press('Escape');
  await closed;
  await expect(opener).toBeFocused();

  await stop();
  await launch();
  await main.getByRole('button', { name: 'Widgets', exact: true }).click();
  await expect(main.getByRole('radio', { name: 'Barra' })).toBeChecked();
  await expect(main.getByRole('checkbox', { name: 'Fixar em primeiro plano' })).not.toBeChecked();

  await main.getByRole('button', { name: 'Ajustes', exact: true }).click();
  const textSize = main.getByRole('combobox', { name: 'Tamanho do texto' });
  await textSize.selectOption('extra_large');
  await expect(main.locator('html')).toHaveCSS('font-size', '20px');
  await main.getByRole('button', { name: 'Widgets', exact: true }).click();
  const horizontal = main.getByRole('radio', { name: 'Horizontal' });
  await horizontal.click();
  await expect(horizontal).toBeChecked();
  const reopenButton = main.locator('.widget-settings').getByRole('button', { name: 'Abrir mini timer' });
  const reopened = main.context().waitForEvent('page');
  await reopenButton.click();
  const largerText = await reopened;
  await expect(largerText.locator('html')).toHaveCSS('font-size', '20px');
  await expect(largerText.locator('.mini-horizontal')).toBeVisible();
  const horizontalGeometry = await largerText.locator('.mini-horizontal').evaluate(panel => {
    const face = panel.querySelector('.mini-face')!.getBoundingClientRect();
    const close = panel.querySelector('.mini-tools')!.getBoundingClientRect();
    const start = panel.querySelector('.mini-toggle')!.getBoundingClientRect();
    const status = panel.querySelector('.mini-status')!.getBoundingClientRect();
    return { sameHeader: close.top >= face.top && close.bottom <= face.bottom,
      usesRightEdge: Math.abs(close.right - status.right) < 1, labeledAction: start.top >= face.bottom };
  });
  expect(horizontalGeometry).toEqual({ sameHeader: true, usesRightEdge: true, labeledAction: true });
  await expect.poll(() => verticalGap(largerText, '.mini-toggle', '.mini-progress')).toBeGreaterThanOrEqual(11.5);
  expect(await largerText.evaluate(() => ({
    vertical: document.documentElement.scrollHeight <= innerHeight,
    horizontal: document.documentElement.scrollWidth <= innerWidth,
  }))).toEqual({ vertical: true, horizontal: true });
  const closedByButton = largerText.waitForEvent('close');
  await largerText.getByRole('button', { name: 'Fechar mini timer' }).click();
  await closedByButton;
  await expect(reopenButton).toBeFocused();
  await main.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await textSize.selectOption('normal');
  await expect(main.locator('html')).toHaveCSS('font-size', '16px');
});

test('stores locale and theme, exports data, and keeps the layout accessible and responsive', async ({}, info) => {
  await main.getByRole('button', { name: 'Ajustes', exact: true }).click();
  await expect(main.getByRole('checkbox', { name: 'Abrir o Focivelo ao entrar no Windows' })).toHaveCount(0);
  await main.locator('input[accept="image/jpeg,image/png,image/webp"]').setInputFiles({
    name: 'desktop.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQKU8DAAHEAQL4lItEAAAAAElFTkSuQmCC', 'base64'),
  });
  await expect(main.locator('.workspace-background')).toHaveJSProperty('naturalWidth', 1);
  await main.getByRole('button', { name: 'Remover imagem de fundo' }).click();
  await expect(main.locator('html')).toHaveAttribute('data-backdrop', 'plain');
  await main.getByRole('combobox', { name: 'Aparência' }).selectOption('dark');
  await expect(main.locator('html')).toHaveAttribute('data-theme', 'dark');
  await main.getByRole('combobox', { name: 'Idioma' }).selectOption('pt-PT');
  await expect(main.getByRole('heading', { name: 'Definições', exact: true })).toBeVisible();
  await main.getByRole('combobox', { name: 'Idioma' }).selectOption('es');
  await expect(main.locator('html')).toHaveAttribute('lang', 'es');
  await expect(main.getByRole('heading', { name: 'Ajustes', exact: true })).toBeVisible();
  await main.getByRole('combobox', { name: 'Idioma' }).selectOption('en');
  await expect(main.locator('html')).toHaveAttribute('lang', 'en');
  await expect(main.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  await expect(main.getByRole('checkbox', { name: 'Notifications when a stage ends' })).not.toBeChecked();
  await main.getByRole('checkbox', { name: 'Notifications when a stage ends' }).click();
  await expect(main.getByRole('checkbox', { name: 'Notifications when a stage ends' })).toBeChecked();
  const downloading = main.waitForEvent('download');
  await main.getByRole('button', { name: 'Download JSON' }).click();
  const file = await downloading;
  expect(file.suggestedFilename()).toBe('focivelo.json');
  const stream = await file.createReadStream();
  const buffers: Uint8Array[] = [];
  for await (const bytes of stream!) buffers.push(bytes);
  const payload = JSON.parse(Buffer.concat(buffers).toString());
  expect(payload.schema_version).toBe(5);
  expect(payload.data.sessions).toHaveLength(1);
  expect(payload.data.tasks[0].title).toBe('Revisar capítulo');

  const upload = { name: 'focivelo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(payload)) };
  const backupInput = main.getByLabel('Restore JSON backup', { exact: true });
  await backupInput.setInputFiles(upload);
  await main.getByRole('button', { name: 'Cancel', exact: true }).click();
  await backupInput.setInputFiles({
    ...upload, buffer: Buffer.from('{"schema_version":1,"data":{}}'),
  });
  await main.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(main.getByRole('alert')).toContainText('not a valid Focivelo backup');
  await backupInput.setInputFiles(upload);
  await main.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(main.getByText('Backup restored.')).toBeVisible();

  await main.getByRole('button', { name: 'Tasks', exact: true }).click();
  await main.getByRole('button', { name: 'Edit Revisar capítulo' }).click();
  await main.getByLabel('Project', { exact: true }).fill('Course');
  await main.getByLabel('Estimate (min)', { exact: true }).fill('25');
  await main.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(main.locator('.task-meta')).toContainText('Course');
  await main.getByRole('button', { name: 'My rhythm', exact: true }).click();
  await main.getByRole('spinbutton', { name: 'Focus days' }).fill('3');
  await main.getByRole('button', { name: 'Save goals' }).click();
  await expect(main.getByRole('progressbar', { name: 'Focus days' })).toHaveAttribute('max', '3');

  await main.getByRole('button', { name: 'Statistics', exact: true }).first().click();
  const comparison = main.getByRole('checkbox', { name: 'Compare with the previous period' });
  await comparison.check();
  await expect(main.getByRole('table', { name: 'Compare with the previous period' })).toBeVisible();
  await expect(main.getByRole('button', { name: 'Download period CSV' }).locator('svg')).toHaveAttribute('aria-hidden', 'true');

  await main.getByRole('button', { name: 'Focus', exact: true }).first().click();
  await main.screenshot({ path: info.outputPath('desktop-dark.png') });
  let results = await new AxeBuilder({ page: main }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(n => n.target) }))).toEqual([]);
  await main.setViewportSize({ width: 320, height: 740 });
  await expect(main.getByRole('timer')).toBeVisible();
  expect(await main.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await main.screenshot({ path: info.outputPath('compact.png') });
  results = await new AxeBuilder({ page: main }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(n => n.target) }))).toEqual([]);
  await stop();
  await launch();
  await expect(main.locator('html')).toHaveAttribute('lang', 'en');
  await expect(main.locator('html')).toHaveAttribute('data-theme', 'dark');
  await main.getByRole('button', { name: 'My rhythm', exact: true }).click();
  await expect(main.getByRole('progressbar', { name: 'Focus days' })).toHaveAttribute('max', '3');
});

test('previews an imported MP3 and a bundled timer sound in the native WebView', async () => {
  await main.getByRole('button', { name: 'Settings', exact: true }).click();
  const group = main.getByRole('group', { name: 'Focus starts', exact: true });
  await group.getByLabel('Import audio · Focus starts', { exact: true }).setInputFiles(resolve('tests/fixtures/silence.mp3'));
  await expect(group.getByText('silence.mp3', { exact: true })).toBeVisible();
  const mute = main.getByRole('checkbox', { name: 'Mute all sounds' });
  await expect(mute).toBeChecked();
  await mute.press('Space');
  await expect(mute).not.toBeChecked();
  await main.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const source = this.src;
      return play.call(this).then(() => { document.documentElement.dataset.testPlaying = source; });
    };
  });
  await group.getByRole('button', { name: 'Play preview' }).click();
  await expect(main.locator('html')).toHaveAttribute('data-test-playing', /^blob:/);
  const source = group.getByRole('combobox', { name: 'Event sound' });
  await source.selectOption('wood');
  await expect(group.getByText('silence.mp3', { exact: true })).toHaveCount(0);
  await group.getByRole('button', { name: 'Play preview' }).click();
  await expect(main.locator('html')).toHaveAttribute('data-test-playing', /\/sounds\/wood\.wav$/);
  await source.selectOption('custom');
  await expect(group.getByText('silence.mp3', { exact: true })).toBeVisible();
  await mute.press('Space');
  await expect(mute).toBeChecked();
  await group.getByRole('button', { name: 'Remove sound' }).press('Enter');
  await expect(group.getByRole('button', { name: 'Import audio' })).toBeFocused();
});

test('shows the bundled author portraits and published destinations in About', async () => {
  const navigation = main.getByRole('navigation', { name: 'Navigation', exact: true });
  await navigation.getByRole('button', { name: 'More', exact: true }).press('Enter');
  await expect(main.locator('.compact-navigation')).toBeHidden();
  await main.getByRole('navigation', { name: 'More', exact: true }).getByRole('link', { name: 'Updates' }).press('Enter');
  await expect(main.getByRole('heading', { name: 'Updates', exact: true })).toBeFocused();
  await expect(main.getByRole('button', { name: 'Check for updates' })).toBeEnabled();
  await expect(main.getByRole('link', { name: 'View releases on GitHub' })).toHaveAttribute('href', 'https://github.com/informigados/focivelo/releases/latest');
  const portableInstall = await main.evaluate(async () => {
    const { __TAURI_INTERNALS__: api } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, args: object) => Promise<unknown> };
    };
    return api.invoke('install_update', { version: '99.0.0' }).catch(error => error);
  });
  expect(portableInstall).toBe('update_unavailable');
  await main.getByRole('link', { name: 'About Focivelo' }).press('Enter');
  const about = main.locator('.about-panel');
  await expect(main.getByRole('contentinfo').getByRole('link', { name: 'INformigados' })).toHaveAttribute('href', 'https://informigados.com.br/');
  await expect(about.getByRole('heading', { name: 'About Focivelo' })).toBeFocused();
  await expect(about.getByRole('link', { name: 'GitHub repository' })).toHaveAttribute('href', 'https://github.com/informigados/focivelo');
  for (const name of ['INformigados', 'Alex Brito']) {
    const portrait = about.getByRole('link', { name: new RegExp(name) }).locator('img');
    await portrait.scrollIntoViewIfNeeded();
    await expect.poll(() => portrait.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
});

test('enters native full screen and returns keyboard focus in two steps', async () => {
  await main.getByRole('navigation', { name: 'Navigation', exact: true }).getByRole('button', { name: 'Focus' }).click();
  const timer = main.getByRole('timer');
  const time = await timer.innerText();
  const focusMode = main.getByRole('button', { name: 'Focus mode', exact: true });
  await focusMode.press('Enter');
  await main.getByRole('button', { name: 'Enter full screen' }).press('Enter');
  await expect(main.getByRole('button', { name: 'Exit full screen' })).toBeFocused();
  await expect.poll(() => nativeWindow('fullscreen')).toBe(true);
  await expect(timer).toHaveText(time);
  await main.keyboard.press('Escape');
  await expect(main.getByRole('button', { name: 'Enter full screen' })).toBeFocused();
  await expect.poll(() => nativeWindow('fullscreen')).toBe(false);
  await main.keyboard.press('Escape');
  await expect(focusMode).toBeFocused();
  await expect(timer).toHaveText(time);
});

test('closing to the tray keeps the timer running and reopening restores the native window', async () => {
  await main.getByRole('button', { name: 'Focus', exact: true }).first().click();
  await main.getByRole('button', { name: 'Start break' }).click();
  await expect(main.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();

  expect(await nativeWindow('visible')).toBe(true);
  await nativeWindow('close');
  await expect.poll(() => nativeWindow('visible')).toBe(false);
  const second = spawn(join(directory, 'focivelo.exe'), [], { cwd: directory, stdio: 'ignore' });
  const [code] = await once(second, 'exit');
  expect(code).toBe(0);
  await expect.poll(() => nativeWindow('visible')).toBe(true);
  await expect(main.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await main.getByRole('button', { name: 'Reset stage' }).click();
  await main.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(main.getByRole('button', { name: 'Start break' })).toBeVisible();
});

test('a native break started from the widget completes and plays the selected cue once', async () => {
  test.setTimeout(95_000);
  await main.getByRole('button', { name: 'Settings', exact: true }).click();
  const endCue = main.getByRole('group', { name: 'Break ends', exact: true });
  await endCue.getByLabel('Import audio · Break ends', { exact: true }).setInputFiles({
    name: 'break-end.wav', mimeType: 'audio/wav', buffer: silentWav(),
  });
  await expect(endCue.getByText('break-end.wav', { exact: true })).toBeVisible();
  const enable = endCue.getByRole('checkbox', { name: 'Enable for this event' });
  await enable.press('Space');
  await expect(enable).toBeChecked();
  const mute = main.getByRole('checkbox', { name: 'Mute all sounds' });
  await mute.press('Space');
  await expect(mute).not.toBeChecked();
  const trackPlayback = async (page: Page) => page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      const root = document.documentElement;
      root.dataset.testCues = String(Number(root.dataset.testCues ?? 0) + 1);
      return play.call(this);
    };
  });
  await trackPlayback(main);
  await main.getByRole('spinbutton', { name: 'Short break', exact: true }).fill('1');
  await main.getByRole('button', { name: 'Use custom mode' }).click();
  await main.getByRole('button', { name: 'Focus', exact: true }).first().click();
  await expect(main.getByRole('combobox', { name: 'Method' })).toHaveValue('custom');
  await main.getByRole('button', { name: 'Short break', exact: true }).click();
  await expect(main.getByRole('timer')).toHaveText('01:00');
  const opening = main.context().waitForEvent('page');
  await main.getByRole('button', { name: 'Open mini timer' }).click();
  const mini = await opening;
  await trackPlayback(mini);
  await mini.getByRole('button', { name: 'Start break' }).press('Enter');
  await expect(main.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await expect(mini.getByRole('button', { name: 'Start focus' })).toBeEnabled({ timeout: 70_000 });
  await expect(mini.getByRole('status')).toContainText('Stage completed');
  await expect(main.locator('html')).toHaveAttribute('data-test-cues', '1');
  await expect(mini.locator('html')).not.toHaveAttribute('data-test-cues', '1');
  await main.getByRole('navigation', { name: 'Navigation', exact: true })
    .getByRole('button', { name: 'Focus', exact: true }).press('Enter');
  await expect(main.getByRole('status')).toContainText('Stage completed');
  await expect(main.getByRole('timer')).toHaveText('25:00');
});

test('keeps manual focus and the daily goal in SQLite across a restart', async () => {
  const navigate = (name: string) => main.getByRole('navigation', { name: 'Navigation', exact: true })
    .getByRole('button', { name, exact: true }).click();
  await navigate('Statistics');
  await main.locator('summary').getByText('Log manual focus', { exact: true }).click();
  await main.getByRole('spinbutton', { name: 'Focus minutes', exact: true }).fill('18');
  await main.getByRole('button', { name: 'Log manual focus', exact: true }).click();
  await expect(main.getByText('Focus time recorded.')).toBeVisible();
  await navigate('My rhythm');
  await main.getByRole('combobox', { name: 'Goal type', exact: true }).selectOption('minutes');
  await main.getByRole('spinbutton', { name: 'Goal target', exact: true }).fill('30');
  await main.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(main.getByRole('progressbar', { name: 'Daily goal', exact: true })).toHaveAttribute('max', '30');
  await stop();
  await launch();
  await navigate('My rhythm');
  await expect(main.getByRole('progressbar', { name: 'Daily goal', exact: true })).toHaveAttribute('max', '30');
  await expect(main.locator('.history').getByText('18 min · Manual focus')).toBeVisible();
});

test('moves every transparent mini timer layout and restores the position', async () => {
  test.setTimeout(90_000);
  if (await main.locator('html').getAttribute('lang') !== 'en') {
    await main.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await main.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption('en');
  }
  await main.getByRole('button', { name: 'Widgets', exact: true }).click();
  const pinAbove = main.getByRole('checkbox', { name: 'Keep on top', exact: true });
  if (!await pinAbove.isChecked()) await pinAbove.click();
  await expect(pinAbove).toBeChecked();
  await main.getByRole('combobox', { name: 'Screen position', exact: true }).selectOption('automatic');
  await main.getByRole('combobox', { name: 'Mini timer surface', exact: true }).selectOption('floating');
  const openMini = async () => {
    const opening = main.context().waitForEvent('page');
    await main.getByRole('button', { name: 'Open mini timer', exact: true }).last().click();
    const window = await opening;
    await expect(window.getByRole('timer')).toBeVisible({ timeout: 15_000 });
    return window;
  };
  const closeMini = async (window: Page) => {
    const closing = window.waitForEvent('close');
    await window.getByRole('button', { name: 'Close mini timer' }).click();
    await closing;
  };
  for (const layout of ['Horizontal', 'Circular', 'Bar']) {
    const selector = main.getByRole('radio', { name: layout, exact: true });
    await selector.click();
    await expect(selector).toBeChecked();
    const mini = await openMini();
    await mini.bringToFront();
    await expect(mini.locator('.mini')).toHaveAttribute('data-surface', 'floating');
    await expect(mini.locator('.mini')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const from = await nativeWindow('widget-position');
    await dragWidget(mini, from);
    await expect.poll(() => nativeWindow('widget-position')).not.toBe(from);
    const moved = await nativeWindow('widget-position');
    await closeMini(mini);
    await expect.poll(async () => (await readFile(join(directory, 'Focivelo-dados', 'mini-timer-position'), 'utf8')).trim()).toBe(moved);
    const reopened = await openMini();
    expect(await nativeWindow('widget-position')).toBe(moved);
    await closeMini(reopened);
  }
});

test('reorders tasks with HTML drag and drop in WebView2', async () => {
  if (await main.locator('html').getAttribute('lang') !== 'en') {
    await main.getByRole('button', { name: 'Ajustes', exact: true }).click();
    await main.getByRole('combobox', { name: 'Idioma', exact: true }).selectOption('en');
  }
  await main.getByRole('button', { name: 'Tasks', exact: true }).click();
  const add = main.getByRole('textbox', { name: 'Add task', exact: true });
  for (const title of ['Reorder one', 'Reorder two']) {
    await add.fill(title);
    await add.press('Enter');
    await expect(add).toHaveValue('');
  }
  await main.getByRole('combobox', { name: 'Sort tasks', exact: true }).selectOption('manual');
  const list = main.locator('.task-list > li');
  const one = list.filter({ has: main.getByRole('checkbox', { name: 'Reorder one' }) });
  const two = list.filter({ has: main.getByRole('checkbox', { name: 'Reorder two' }) });
  await two.locator('.task-grip').dragTo(one, { targetPosition: { x: 160, y: 5 } });
  await expect.poll(async () => (await list.allTextContents()).filter(text => text.includes('Reorder')).map(text => text.match(/Reorder (one|two)/)?.[0]))
    .toEqual(['Reorder two', 'Reorder one']);
});
