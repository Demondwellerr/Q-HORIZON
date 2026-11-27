import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'

test('open the simulator from the landing page and inspect a state', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: /q\s*-\s*horizon/i })).toBeVisible()
  await page.getByRole('link', { name: 'Launch Simulation' }).click()
  await expect(page).toHaveURL(/\/lab$/)
  await page.getByRole('button', { name: 'Quantum State', exact: true }).click()
  await page.getByRole('button', { name: 'Run simulation' }).click()
  await expect(page.getByRole('heading', { name: 'State inspection' })).toBeVisible()
})

test('recover a phase-sensitive state through ideal teleportation', async ({ page }) => {
  await page.goto('/lab')
  await page.getByRole('button', { name: 'Teleportation', exact: true }).click()
  await page.getByRole('combobox', { name: 'Input state', exact: true }).selectOption('plus-i')
  const responsePromise = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/lab/teleport' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Run simulation' }).click()
  const response = await responsePromise
  expect(response.ok()).toBeTruthy()
  expect((await response.json()).fidelity).toBeCloseTo(1, 8)
  await expect(page.getByText('Recovery fidelity', { exact: true })).toBeVisible()
})

test('plot a radiation sweep and export the measured data', async ({ page, request }) => {
  await page.goto('/experiments')
  await page.getByRole('combobox', { name: 'Study', exact: true }).selectOption('radiation')
  await page.getByLabel('Black hole qubits').fill('1')
  await page.getByLabel('Parameter values').fill('1, 2')
  await page.getByRole('combobox', { name: 'Scrambling architecture', exact: true }).selectOption('identity')
  await page.getByLabel('Circuit depth').fill('0')
  await page.getByLabel('Seed', { exact: true }).fill('58')
  await page.getByLabel('Repetitions', { exact: true }).fill('1')
  await page.getByLabel('Shots per repetition').fill('32')

  const responsePromise = page.waitForResponse(response =>
    new URL(response.url()).pathname === '/api/experiments' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: 'Run experiment' }).click()
  const created = await responsePromise
  expect(created.ok(), await created.text()).toBeTruthy()
  const { id } = await created.json()
  expect(id).toMatch(/^[0-9a-f-]{36}$/)
  await expect(page.getByRole('heading', { name: 'Sweep results' })).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('figure .main-svg').first()).toBeVisible()

  const events = await request.get(`/api/experiments/${id}/events`)
  expect(events.headers()['content-type']).toContain('text/event-stream')
  expect(await events.text()).toMatch(/"status"\s*:\s*"complete"/)

  const json = await request.get(`/api/experiments/${id}/export?format=json`)
  expect(json.ok()).toBeTruthy()
  expect(json.headers()['content-disposition']).toContain('.json')
  const result = await json.json()
  expect(result.points.map((point: { value: number }) => point.value)).toEqual([1, 2])
  expect(result.points[0].mean.fidelity).toBeCloseTo(0.5, 8)
  expect(result.points[1].mean.fidelity).toBeCloseTo(1, 8)
  expect(result.points[1].mean.success_probability).toBeCloseTo(0.25, 8)
  expect(result.success_count + result.failure_count).toBe(64)
  expect(result.versions.qiskit).toEqual(expect.any(String))

  const csv = await request.get(`/api/experiments/${id}/export?format=csv`)
  expect(csv.ok()).toBeTruthy()
  expect(csv.headers()['content-disposition']).toContain('.csv')
  expect((await csv.text()).trim().split(/\r?\n/)).toHaveLength(3)
})

test('persist signed-in experiments privately', async ({ page, request }) => {
  const email = `researcher-${randomUUID()}@example.test`
  const password = randomUUID()
  expect((await page.request.post('/api/auth/register', { data: { email, password } })).ok()).toBeTruthy()
  const session = await page.request.get('/api/auth/me')
  expect(session.ok()).toBeTruthy()
  expect((await session.json()).email).toBe(email)
  expect((await page.context().cookies()).some(cookie => cookie.httpOnly)).toBeTruthy()

  const created = await page.request.post('/api/experiments', {
    data: { kind: 'depth', values: [0], repetitions: 1, shots: 8 },
  })
  expect(created.ok()).toBeTruthy()
  const { id } = await created.json()
  const history = await page.request.get('/api/experiments')
  expect(history.ok()).toBeTruthy()
  expect((await history.json()).experiments).toContainEqual(expect.objectContaining({ id }))
  expect([401, 403, 404]).toContain((await request.get(`/api/experiments/${id}`)).status())

  expect((await page.request.post('/api/auth/logout')).ok()).toBeTruthy()
  expect((await page.request.get('/api/auth/me')).status()).toBe(401)
  expect((await page.request.post('/api/auth/login', { data: { email, password } })).ok()).toBeTruthy()
  expect((await page.request.get(`/api/experiments/${id}`)).ok()).toBeTruthy()
})
