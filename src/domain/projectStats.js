import { getOperationalDate } from '../services/routeConfiguration.js';
import { notVisitedReport } from './report.js';

/** First day with collection data; earlier records (tests, simulations) are left out of the totals. */
export const PROJECT_START = '2026-01-01';

const dayOf = (value) => getOperationalDate(new Date(value));
const monthOf = (dateKey) => dateKey.slice(0, 7);
const number = (value) => Number(value) || 0;

/** { key: { ...fields } } → list sorted by key, oldest first. */
const sortedEntries = (map) => Object.keys(map).sort().map((key) => ({ key, ...map[key] }));

/**
 * Historical figures for the admin cards, from PROJECT_START to `today` (operational dates):
 * kg collected, kg per material, collection points, operating days, route runs and their
 * duration, fuel and kg per liter. `schedules` are route_schedules rows; a run counts as due
 * once its day has passed or it was completed, so today's pending runs do not lower the rate.
 */
export function computeProjectStats({ reports = [], schedules = [], fuelLoads = [], today = getOperationalDate(), start = PROJECT_START }) {
  const inPeriod = (date) => date >= start && date <= today;
  const thisMonth = monthOf(today);

  const visits = reports
    .filter((report) => report.fill_level !== notVisitedReport.fillLevel)
    .map((report) => ({ report, date: dayOf(report.created_at) }))
    .filter(({ date }) => inPeriod(date));

  const months = {};
  const month = (key) => (months[key] ||= { kg: 0, visits: 0, days: new Set(), liters: 0, amount: 0, loads: 0 });
  const materials = {};
  const points = {};
  let totalKg = 0;

  visits.forEach(({ report, date }) => {
    const kg = number(report.collected_kg);
    totalKg += kg;
    const entry = month(monthOf(date));
    entry.kg += kg;
    entry.visits += 1;
    entry.days.add(date);
    (Array.isArray(report.materials) ? report.materials : []).forEach((material) => {
      materials[material] = (materials[material] || 0) + number(report.material_weights?.[material]);
    });
    const point = points[report.container_id] ||= { kg: 0, visits: 0, full: 0, lastVisit: '' };
    point.kg += kg;
    point.visits += 1;
    if (report.fill_level === 'full') point.full += 1;
    if (date > point.lastVisit) point.lastVisit = date;
  });

  const fuel = fuelLoads
    .map((load) => ({ load, date: dayOf(load.created_at) }))
    .filter(({ date }) => inPeriod(date));
  let liters = 0;
  let amount = 0;
  let loadsWithoutAmount = 0;
  fuel.forEach(({ load, date }) => {
    const entry = month(monthOf(date));
    entry.liters += number(load.liters);
    entry.loads += 1;
    liters += number(load.liters);
    if (load.amount === null || load.amount === undefined || load.amount === '') {
      loadsWithoutAmount += 1;
    } else {
      entry.amount += number(load.amount);
      amount += number(load.amount);
    }
  });

  const runs = schedules.filter((schedule) => inPeriod(schedule.scheduled_for));
  const byRoute = {};
  let dueRuns = 0;
  let completedRuns = 0;
  const durations = [];
  runs.forEach((run) => {
    const route = byRoute[run.route_id] ||= { due: 0, completed: 0, minutes: [] };
    const completed = run.status === 'completed';
    if (!completed && run.scheduled_for >= today) return;
    route.due += 1;
    dueRuns += 1;
    if (!completed) return;
    route.completed += 1;
    completedRuns += 1;
    const minutes = (new Date(run.completed_at) - new Date(run.started_at)) / 60000;
    // Runs missing a start time, or closed before they started (clock errors), are not timed.
    if (run.started_at && run.completed_at && minutes > 0) {
      route.minutes.push(minutes);
      durations.push(minutes);
    }
  });
  const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
  const missedRuns = runs
    .filter((run) => run.status !== 'completed' && run.scheduled_for < today)
    .sort((a, b) => b.scheduled_for.localeCompare(a.scheduled_for) || a.route_id.localeCompare(b.route_id));

  const operatingDays = new Set(visits.map(({ date }) => date)).size;
  const materialList = Object.entries(materials)
    .map(([material, kg]) => ({ material, kg, share: totalKg ? kg / totalKg : 0 }))
    .sort((a, b) => b.kg - a.kg);
  const pointList = Object.entries(points)
    .map(([id, point]) => ({ id, ...point, fullShare: point.visits ? point.full / point.visits : 0 }))
    .sort((a, b) => b.kg - a.kg || a.id.localeCompare(b.id));

  return {
    start,
    today,
    totalKg,
    kgThisMonth: months[thisMonth]?.kg || 0,
    visits: visits.length,
    operatingDays,
    kgPerDay: operatingDays ? totalKg / operatingDays : 0,
    materials: materialList,
    points: pointList,
    months: sortedEntries(months).map(({ key, days, ...entry }) => ({ month: key, days: days.size, ...entry })),
    routes: {
      due: dueRuns,
      completed: completedRuns,
      rate: dueRuns ? completedRuns / dueRuns : null,
      missed: missedRuns,
      byRoute: sortedEntries(byRoute).map(({ key, minutes, ...route }) => ({
        routeId: key,
        ...route,
        rate: route.due ? route.completed / route.due : null,
        averageMinutes: average(minutes),
        shortestMinutes: minutes.length ? Math.min(...minutes) : null,
        longestMinutes: minutes.length ? Math.max(...minutes) : null
      }))
    },
    duration: { averageMinutes: average(durations), measured: durations.length },
    fuel: {
      liters,
      amount,
      loads: fuel.length,
      loadsWithoutAmount,
      kgPerLiter: liters ? totalKg / liters : null,
      costPerKg: totalKg && amount ? amount / totalKg : null
    }
  };
}
