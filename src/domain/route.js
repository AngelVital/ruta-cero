import { getOperationalDate, getRouteForDate } from '../services/routeConfiguration.js';
import { formatClockTime } from '../utils/format.js';
import { notVisitedReport } from './report.js';

export function getReportsForDate(reports, date) {
  return reports.filter((report) => getOperationalDate(new Date(report.created_at)) === date);
}

export function filterRoutes(routes, searchValue, statusValue) {
  const query = searchValue.trim().toLocaleLowerCase('es-MX');
  return routes.filter((route) => {
    const matchesStatus = statusValue === 'all' || route.status === statusValue;
    const searchableText = `${route.id} ${route.zone} ${route.pointIds.join(' ')}`.toLocaleLowerCase('es-MX');
    return matchesStatus && searchableText.includes(query);
  });
}

export function applyReportProgress(routes, reports, today = getOperationalDate()) {
  return routes.map((route) => {
    const isScheduledToday = route.scheduledDates?.includes(today);
    const routeReports = reports.filter((report) => (
      report.route_id === route.id
      && route.pointIds.includes(report.container_id)
      && isScheduledToday
      && getOperationalDate(new Date(report.created_at)) === today
    ));
    const visitedPoints = new Set(routeReports.map((report) => report.container_id));
    const stopsDone = isScheduledToday
      ? Math.min(route.pointIds.length, Math.max(route.statusDate === today ? route.stopsDone || 0 : 0, visitedPoints.size))
      : 0;
    const latestReport = routeReports.reduce((latest, report) => (
      !latest || report.created_at > latest.created_at ? report : latest
    ), null);
    const status = !isScheduledToday
      ? 'unscheduled'
      : route.statusDate === today && route.status === 'completed'
        ? 'completed'
        : (route.statusDate === today && route.status === 'active') || stopsDone > 0
          ? 'active'
          : 'scheduled';
    return getRouteForDate({
      ...route,
      stopsDone,
      stopsTotal: route.pointIds.length,
      lastUpdate: latestReport
        ? formatClockTime(latestReport.created_at)
        // Like stopsDone, a stored update time only counts when it belongs to today.
        : isScheduledToday && route.statusDate === today ? route.lastUpdate || '--:--' : '--:--',
      status,
      statusDate: today
    }, today);
  });
}

/** Routes scheduled on `date`, each once, with how many times it runs that day (a route may repeat). */
export function getDayRoutes(routes, date) {
  return routes
    .map((route) => ({ route, runs: route.scheduledDates?.filter((scheduledDate) => scheduledDate === date).length || 0 }))
    .filter(({ runs }) => runs > 0);
}

/** "R-01 ×2, R-03" for a list from getDayRoutes. */
export const formatDayRouteIds = (dayRoutes) => dayRoutes
  .map(({ route, runs }) => `${route.id}${runs > 1 ? ` ×${runs}` : ''}`)
  .join(', ');

/** Today's figures for the admin KPIs: today's routes, their attended points and today's reports. */
export function getTodaySummary(routes, reports, today = getOperationalDate()) {
  const dayRoutes = getDayRoutes(routes, today);
  const todaysReports = getReportsForDate(reports, today);
  let totalPoints = 0;
  let completedPoints = 0;
  dayRoutes.forEach(({ route }) => {
    const visitedPointIds = new Set([
      ...(route.completedPointIds || []),
      ...todaysReports
        .filter((report) => report.route_id === route.id && route.pointIds.includes(report.container_id))
        .map((report) => report.container_id)
    ]);
    totalPoints += route.pointIds.length;
    completedPoints += Math.min(route.pointIds.length, Math.max(route.stopsDone || 0, visitedPointIds.size));
  });

  return {
    dayRoutes,
    scheduledCount: dayRoutes.length,
    todaysReports,
    totalPoints,
    completedPoints
  };
}

/**
 * Creates or edits a route. Changing an existing route's points resets its daily progress,
 * because the previous progress no longer matches the new definition.
 */
export function upsertRoute(routes, { routeId, zone, pointIds }) {
  const currentRoute = routes.find((route) => route.id === routeId);
  if (!currentRoute) {
    return [...routes, {
      id: routeId,
      zone,
      pointIds,
      scheduledDates: [],
      stopsDone: 0,
      stopsTotal: pointIds.length,
      lastUpdate: '--:--',
      status: 'scheduled',
      statusLabel: 'Programada',
      syncLabel: 'Sin iniciar'
    }];
  }

  const routeDefinitionChanged = currentRoute.pointIds.length !== pointIds.length
    || currentRoute.pointIds.some((pointId, index) => pointId !== pointIds[index]);
  return routes.map((route) => route.id === routeId
    ? {
      ...route,
      zone,
      pointIds,
      stopsDone: routeDefinitionChanged ? 0 : route.stopsDone,
      lastUpdate: routeDefinitionChanged ? '--:--' : route.lastUpdate,
      status: routeDefinitionChanged ? 'scheduled' : route.status,
      statusLabel: routeDefinitionChanged ? 'Programada' : route.statusLabel,
      stopsTotal: pointIds.length
    }
    : route);
}

/** Visit reports between two 'YYYY-MM-DD' keys (inclusive): total kg, kg per material and per container, routes. */
export function summarizeReports(reports, start, end) {
  const periodReports = reports.filter((report) => {
    if (report.fill_level === notVisitedReport.fillLevel) return false;
    const date = getOperationalDate(new Date(report.created_at));
    return date >= start && date <= end;
  });
  const materials = {};
  const byContainer = {};
  periodReports.forEach((report) => {
    const container = byContainer[report.container_id] ||= { reports: 0, kg: 0, materials: {} };
    container.reports += 1;
    container.kg += Number(report.collected_kg) || 0;
    (Array.isArray(report.materials) ? report.materials : []).forEach((material) => {
      const kg = Number(report.material_weights?.[material]) || 0;
      materials[material] = (materials[material] || 0) + kg;
      container.materials[material] = (container.materials[material] || 0) + kg;
    });
  });
  return {
    start,
    end,
    reports: periodReports,
    totalKg: periodReports.reduce((sum, report) => sum + (Number(report.collected_kg) || 0), 0),
    containers: Object.keys(byContainer).length,
    routes: new Set(periodReports.map((report) => report.route_id).filter(Boolean)).size,
    days: new Set(periodReports.map((report) => getOperationalDate(new Date(report.created_at)))).size,
    materials,
    byContainer
  };
}

/** Same reports narrowed to one material: collected_kg becomes that material's weight, so summarizeReports totals only it. */
export function filterReportsByMaterial(reports, material) {
  return reports
    .filter((report) => Array.isArray(report.materials) && report.materials.includes(material))
    .map((report) => ({ ...report, materials: [material], collected_kg: Number(report.material_weights?.[material]) || 0 }));
}

/** [['YYYY-MM-DD', kg, { material: kg }], ...] for every day from start to end (inclusive), zero on days without reports. */
export function getKgByDay(reports, start, end) {
  const kg = {};
  const materials = {};
  reports.forEach((report) => {
    const date = getOperationalDate(new Date(report.created_at));
    kg[date] = (kg[date] || 0) + (Number(report.collected_kg) || 0);
    const dayMaterials = materials[date] ||= {};
    (Array.isArray(report.materials) ? report.materials : []).forEach((material) => {
      dayMaterials[material] = (dayMaterials[material] || 0) + (Number(report.material_weights?.[material]) || 0);
    });
  });
  const days = [];
  for (const day = new Date(`${start}T12:00:00Z`); day.toISOString().slice(0, 10) <= end; day.setUTCDate(day.getUTCDate() + 1)) {
    const key = day.toISOString().slice(0, 10);
    days.push([key, kg[key] || 0, materials[key] || {}]);
  }
  return days;
}
