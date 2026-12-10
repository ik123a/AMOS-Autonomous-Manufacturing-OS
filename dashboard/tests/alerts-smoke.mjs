import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { preview } from 'vite';

const { chromium, expect } = await import(process.env.PLAYWRIGHT_MODULE || '@playwright/test');
let alertMode = 'normal';
const record = {
  id: 'fixture-alert', device_id: 'synthetic-edge-001', sensor_name: 'fixture sensor',
  anomaly_score: 0.08, severity: 'low', status: 'new', message: 'Synthetic test alert',
  value: 0.08, threshold: 0.05, created_at: '2026-01-01T00:00:00Z',
};
let acknowledgeCount = 0;
function json(res, code, value) {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}
const tsdb = createServer((req, res) => {
  if (req.url === '/health') return json(res, 200, { service: 'synthetic-tsdb', status: 'healthy' });
  if (req.url === '/api/v1/machines') return json(res, 200, { machines: [] });
  return json(res, 404, {});
});
const alerts = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method === 'PUT' && url.pathname === '/api/v1/alerts/fixture-alert/acknowledge') {
    acknowledgeCount += 1;
    record.status = 'acknowledged';
    return json(res, 200, record);
  }
  if (url.pathname !== '/api/v1/alerts') return json(res, 404, {});
  if (alertMode === 'offline') return json(res, 503, {});
  if (alertMode === 'bad-route') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end('<!doctype html><title>Not an API</title>');
  }
  const status = url.searchParams.get('status');
  const matches = (!status || record.status === status) && alertMode !== 'empty';
  return json(res, 200, { alerts: matches ? [record] : [], total: Number(matches) });
});
const listen = (server, port) => new Promise((resolve, reject) =>
  server.once('error', reject).listen(port, resolve));
const close = (server) => new Promise((resolve) => server.close(resolve));
let vite;
let browser;
try {
  await Promise.all([listen(tsdb, 8002), listen(alerts, 8003)]);
  vite = await preview({ preview: { port: 4187, host: '127.0.0.1', strictPort: true } });
  const app = 'http://127.0.0.1:4187';
  const checkHealth = await fetch(app + '/api/v1/health');
  assert.deepEqual(await checkHealth.json(), { service: 'synthetic-tsdb', status: 'healthy' });
  const checkMachine = await fetch(app + '/api/v1/machines');
  assert.deepEqual(await checkMachine.json(), { machines: [] });

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.request().url().startsWith(app + '/') ? route.continue() : route.abort());
  await page.goto(app + '/alerts');
  await expect(page.getByText('Synthetic test alert')).toBeVisible();
  await page.getByRole('button', { name: 'Acknowledge' }).click();
  await expect(page.getByText('Alert acknowledged')).toBeVisible();
  assert.equal(acknowledgeCount, 1);
  await expect(page.getByRole('button', { name: 'Resolve' })).toBeVisible();

  alertMode = 'empty';
  await page.reload();
  await expect(page.getByText('No alerts match the current filters')).toBeVisible();
  await expect(page.getByText('Synthetic test alert')).toHaveCount(0);

  alertMode = 'offline';
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Current alert status is unknown');
  await expect(page.getByText('No alerts match the current filters')).toHaveCount(0);
  alertMode = 'normal';
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByText('Synthetic test alert')).toBeVisible();

  alertMode = 'bad-route';
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Current alert status is unknown');

  alertMode = 'offline';
  await page.goto(app + '/');
  await expect(page.getByText('Alerts are unavailable', { exact: true })).toBeVisible();
  await expect(page.getByText('No active alerts', { exact: true })).toHaveCount(0);
  assert.equal(acknowledgeCount, 1);
  console.log('6/6 proxy and browser scenarios passed');
} finally {
  await browser?.close();
  if (vite) await close(vite.httpServer);
  await Promise.all([close(tsdb), close(alerts)]);
}
