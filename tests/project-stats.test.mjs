import test from 'node:test';
import assert from 'node:assert/strict';
import { computeProjectStats } from '../src/domain/projectStats.js';
import { formatDuration } from '../src/screens/admin/ProjectStats.js';

// Noon in La Paz (UTC-7), so the operational date is the same day.
const at = (day, hour = 19) => `${day}T${String(hour).padStart(2, '0')}:00:00Z`;

const reports = [
  { container_id: 'CONT-01', fill_level: 'full', collected_kg: 10, materials: ['plastico', 'carton'], material_weights: { plastico: 6, carton: 4 }, created_at: at('2026-11-10') },
  { container_id: 'CONT-01', fill_level: 'medium', collected_kg: 5, materials: ['plastico'], material_weights: { plastico: 5 }, created_at: at('2026-12-02') },
  { container_id: 'CONT-02', fill_level: 'low', collected_kg: 3, materials: ['papel'], material_weights: { papel: 3 }, created_at: at('2026-12-02') },
  // Not counted: a skipped container and a record from before the project started.
  { container_id: 'CONT-03', fill_level: 'not_visited', collected_kg: 0, materials: [], created_at: at('2026-12-03') },
  { container_id: 'CONT-03', fill_level: 'full', collected_kg: 99, materials: ['papel'], material_weights: { papel: 99 }, created_at: at('2025-12-20') }
];

const schedules = [
  { route_id: 'R-01', scheduled_for: '2026-12-01', status: 'completed', started_at: at('2026-12-01', 15), completed_at: at('2026-12-01', 18) },
  { route_id: 'R-01', scheduled_for: '2026-12-02', status: 'completed', started_at: at('2026-12-02', 15), completed_at: at('2026-12-02', 16) },
  { route_id: 'R-02', scheduled_for: '2026-12-03', status: 'scheduled' },
  // Today and still pending: not due yet, so it does not lower the rate.
  { route_id: 'R-02', scheduled_for: '2026-12-14', status: 'active', started_at: at('2026-12-14', 15) }
];

const fuelLoads = [
  { liters: 4, amount: 100, created_at: at('2026-11-10') },
  { liters: 2, amount: null, created_at: at('2026-12-02') }
];

test('los indicadores históricos suman desde el inicio del proyecto', () => {
  const stats = computeProjectStats({ reports, schedules, fuelLoads, today: '2026-12-14' });

  assert.equal(stats.totalKg, 18);
  assert.equal(stats.kgThisMonth, 8);
  assert.equal(stats.visits, 3);
  assert.equal(stats.operatingDays, 2);
  assert.equal(stats.kgPerDay, 9);
  assert.deepEqual(stats.materials.map(({ material, kg }) => [material, kg]), [['plastico', 11], ['carton', 4], ['papel', 3]]);

  assert.equal(stats.points[0].id, 'CONT-01');
  assert.equal(stats.points[0].fullShare, 0.5);
  assert.equal(stats.points[0].lastVisit, '2026-12-02');

  assert.deepEqual(stats.months.map(({ month, kg, days }) => [month, kg, days]), [['2026-11', 10, 1], ['2026-12', 8, 1]]);
});

test('el cumplimiento cuenta recorridos pasados y la duración solo los completados', () => {
  const { routes, duration } = computeProjectStats({ reports, schedules, fuelLoads, today: '2026-12-14' });
  assert.equal(routes.due, 3);
  assert.equal(routes.completed, 2);
  assert.equal(routes.missed.length, 1);
  assert.equal(routes.missed[0].route_id, 'R-02');
  assert.equal(duration.averageMinutes, 120);
  assert.equal(routes.byRoute.find((route) => route.routeId === 'R-01').longestMinutes, 180);
});

test('el combustible separa las cargas sin importe', () => {
  const { fuel } = computeProjectStats({ reports, schedules, fuelLoads, today: '2026-12-14' });
  assert.equal(fuel.liters, 6);
  assert.equal(fuel.amount, 100);
  assert.equal(fuel.loadsWithoutAmount, 1);
  assert.equal(fuel.kgPerLiter, 3);
});

test('sin datos no hay divisiones entre cero', () => {
  const stats = computeProjectStats({ today: '2026-12-14' });
  assert.equal(stats.routes.rate, null);
  assert.equal(stats.fuel.kgPerLiter, null);
  assert.equal(stats.kgPerDay, 0);
  assert.equal(formatDuration(stats.duration.averageMinutes), '—');
  assert.equal(formatDuration(205), '3 h 25 min');
  assert.equal(formatDuration(45), '45 min');
});
