import { getFillLevelLabel } from '../../components/CapacityMeter.js';
import { collectionPoints } from '../../data/collectionPoints.js';
import { getIncidentTypeLabel, getSeverityLabel } from '../../domain/fieldEvents.js';
import { getActiveIncidents } from '../../domain/report.js';
import { filterReportsByMaterial, getKgByDay, summarizeReports } from '../../domain/route.js';
import { getOperationalDate } from '../../services/routeConfiguration.js';
import { escapeHtml, icon } from '../../utils/html.js';
import { countResults } from './FieldEvents.js';
import { formatIncidentLabel, formatMaterialLabel, formatMonthTitle, formatReportDate, formatReportWeight, formatScheduledDate, parseDateKey, toDateKey } from './format.js';

const issuedFormatter = new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Mazatlan' });
const percentFormatter = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 1 });
const moneyFormatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const litersFormatter = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const formatLiters = (value) => `${litersFormatter.format(Number(value) || 0)} L`;
const pointNames = Object.fromEntries(collectionPoints.map((point) => [point.id, point.name]));

/** Records whose operational day falls in [start, end], oldest first. */
const inPeriod = (records, start, end) => records
  .filter((record) => {
    const day = getOperationalDate(new Date(record.created_at));
    return day >= start && day <= end;
  })
  .sort((a, b) => a.created_at.localeCompare(b.created_at));

const formatRange = (start, end) => (start === end
  ? formatScheduledDate(start)
  : `${formatScheduledDate(start)} – ${formatScheduledDate(end)}`);

const docHeader = () => `
      <header class="summary-doc-header">
        <div class="summary-doc-brand" role="img" aria-label="Ruta Cero">
          <img class="summary-doc-logo-light" src="/logo.svg" alt="">
          <img class="summary-doc-logo-dark" src="/logo-light.svg" alt="">
        </div>
        <div class="summary-doc-issued"><span>Fecha de emisión</span><strong>${escapeHtml(issuedFormatter.format(new Date()))}</strong></div>
      </header>`;

export function renderSummary(reports, start, end, { incidents = [], fuelLoads = [], fleetNames = new Map() } = {}) {
  const summary = summarizeReports(reports, start, end);
  const periodIncidents = inPeriod(incidents, start, end);
  const periodFuel = inPeriod(fuelLoads, start, end);
  const fuelLiters = periodFuel.reduce((sum, load) => sum + (Number(load.liters) || 0), 0);
  const fuelAmount = periodFuel.reduce((sum, load) => sum + (Number(load.amount) || 0), 0);
  const incidentRows = periodIncidents.map((incident) => `
      <tr><td>${escapeHtml(formatReportDate(incident.created_at))}</td><td>${escapeHtml(fleetNames.get(incident.unit_id) || '—')}</td><td>${escapeHtml(incident.route_id || '—')}</td><td>${escapeHtml(getIncidentTypeLabel(incident.incident_type))}</td><td>${escapeHtml(getSeverityLabel(incident.severity))}</td><td>${escapeHtml(incident.description || '—')}</td></tr>
    `).join('') || '<tr><td colspan="6">Sin incidencias en este periodo.</td></tr>';
  const fuelRows = periodFuel.map((load) => `
      <tr><td>${escapeHtml(formatReportDate(load.created_at))}</td><td>${escapeHtml(fleetNames.get(load.unit_id) || '—')}</td><td>${escapeHtml(load.route_id || '—')}</td><td class="num">${escapeHtml(formatLiters(load.liters))}</td><td class="num">${load.amount === null || load.amount === undefined ? '—' : escapeHtml(moneyFormatter.format(Number(load.amount)))}</td></tr>
    `).join('') || '<tr><td colspan="5">Sin cargas de combustible en este periodo.</td></tr>';
  const range = formatRange(start, end);
  const materials = Object.entries(summary.materials).sort(([, a], [, b]) => b - a);
  const materialKg = materials.reduce((sum, [, kg]) => sum + kg, 0);
  const materialRows = materials.map(([material, kg]) => `
      <tr><td>${swatch(material)}${escapeHtml(formatMaterialLabel(material))}</td><td class="num">${escapeHtml(formatReportWeight(kg))}</td><td class="num">${percentFormatter.format(kg / materialKg)}</td></tr>
    `).join('') || '<tr><td colspan="3">Sin materiales registrados en este periodo.</td></tr>';
  const containerRows = Object.entries(summary.byContainer)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, { reports: count, kg }]) => `
      <tr><td>${escapeHtml(id)}</td><td>${escapeHtml(pointNames[id] || '—')}</td><td class="num">${count}</td><td class="num">${escapeHtml(formatReportWeight(kg))}</td></tr>
    `).join('') || '<tr><td colspan="4">Sin contenedores atendidos en este periodo.</td></tr>';
  // One row per day with reports (days without collection are left out), material columns in the charts' fixed order.
  const dateMaterials = materials.map(([name]) => [name]).sort(byMaterialSlot).map(([name]) => name);
  const reportsByDay = {};
  summary.reports.forEach((report) => {
    const day = getOperationalDate(new Date(report.created_at));
    reportsByDay[day] = (reportsByDay[day] || 0) + 1;
  });
  const dateRows = getKgByDay(summary.reports, summary.start, summary.end)
    .filter(([day]) => reportsByDay[day])
    .map(([day, kg, kgs]) => `
      <tr><td>${escapeHtml(formatScheduledDate(day))}</td><td class="num">${reportsByDay[day]}</td>${dateMaterials.map((name) => `<td class="num">${escapeHtml(formatReportWeight(kgs[name] || 0))}</td>`).join('')}<td class="num">${escapeHtml(formatReportWeight(kg))}</td></tr>
    `).join('') || `<tr><td colspan="${dateMaterials.length + 3}">Sin recolección en este periodo.</td></tr>`;

  return `
    <article class="summary-doc">
      ${docHeader()}

      <h1 class="summary-doc-title">Resumen de recolección</h1>
      <p class="summary-doc-period" data-summary-title>${escapeHtml(range)}</p>
      <p class="summary-doc-range">Periodo: ${escapeHtml(range)}</p>

      <section>
        <h2>1. Indicadores generales</h2>
        <table class="summary-doc-table">
          <tbody>
            <tr><th scope="row">Material recolectado</th><td class="num">${escapeHtml(formatReportWeight(summary.totalKg))}</td></tr>
            <tr><th scope="row">Reportes registrados</th><td class="num">${summary.reports.length}</td></tr>
            <tr><th scope="row">Contenedores atendidos</th><td class="num">${summary.containers}</td></tr>
            <tr><th scope="row">Rutas con actividad</th><td class="num">${summary.routes}</td></tr>
            <tr><th scope="row">Días con recolección</th><td class="num">${summary.days}</td></tr>
            <tr><th scope="row">Incidencias</th><td class="num">${periodIncidents.length}</td></tr>
            <tr><th scope="row">Combustible cargado</th><td class="num">${escapeHtml(formatLiters(fuelLiters))} · ${escapeHtml(moneyFormatter.format(fuelAmount))}</td></tr>
          </tbody>
        </table>
      </section>

      <section>
        <h2>2. Peso por material</h2>
        <div class="summary-doc-chart">
        ${materialKg ? `
          <div class="board-donut">
            ${renderDonutSvg(materials.filter(([, kg]) => kg > 0), materialKg, '', false, true)}
            <div class="board-donut-center"><span>Total</span><strong>${escapeHtml(formatReportWeight(materialKg))}</strong></div>
          </div>` : ''}
        <table class="summary-doc-table">
          <thead><tr><th scope="col">Material</th><th scope="col" class="num">Peso</th><th scope="col" class="num">% del total</th></tr></thead>
          <tbody>${materialRows}</tbody>
          <tfoot><tr><th scope="row">Total</th><td class="num">${escapeHtml(formatReportWeight(materialKg))}</td><td class="num">${materialKg ? percentFormatter.format(1) : '—'}</td></tr></tfoot>
        </table>
        </div>
      </section>

      <section>
        <h2>3. Recolección por fecha</h2>
        <table class="summary-doc-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col" class="num">Reportes</th>${dateMaterials.map((name) => `<th scope="col" class="num">${escapeHtml(formatMaterialLabel(name))}</th>`).join('')}<th scope="col" class="num">Total</th></tr></thead>
          <tbody>${dateRows}</tbody>
          <tfoot><tr><th scope="row">Total</th><td class="num">${summary.reports.length}</td>${dateMaterials.map((name) => `<td class="num">${escapeHtml(formatReportWeight(summary.materials[name]))}</td>`).join('')}<td class="num">${escapeHtml(formatReportWeight(summary.totalKg))}</td></tr></tfoot>
        </table>
      </section>

      <section>
        <h2>4. Recolección por contenedor</h2>
        <table class="summary-doc-table">
          <thead><tr><th scope="col">Contenedor</th><th scope="col">Punto</th><th scope="col" class="num">Reportes</th><th scope="col" class="num">Peso</th></tr></thead>
          <tbody>${containerRows}</tbody>
          <tfoot><tr><th scope="row" colspan="2">Total</th><td class="num">${summary.reports.length}</td><td class="num">${escapeHtml(formatReportWeight(summary.totalKg))}</td></tr></tfoot>
        </table>
      </section>

      <section>
        <h2>5. Incidencias</h2>
        <table class="summary-doc-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Unidad</th><th scope="col">Ruta</th><th scope="col">Tipo</th><th scope="col">Gravedad</th><th scope="col">Descripción</th></tr></thead>
          <tbody>${incidentRows}</tbody>
        </table>
      </section>

      <section>
        <h2>6. Cargas de combustible</h2>
        <table class="summary-doc-table">
          <thead><tr><th scope="col">Fecha</th><th scope="col">Unidad</th><th scope="col">Ruta</th><th scope="col" class="num">Litros</th><th scope="col" class="num">Costo</th></tr></thead>
          <tbody>${fuelRows}</tbody>
          <tfoot><tr><th scope="row" colspan="3">Total</th><td class="num">${escapeHtml(formatLiters(fuelLiters))}</td><td class="num">${escapeHtml(moneyFormatter.format(fuelAmount))}</td></tr></tfoot>
        </table>
      </section>

      <footer class="summary-doc-signatures">
        <div><span></span>Elaboró</div>
        <div><span></span>Revisó</div>
      </footer>
      <p class="summary-doc-note">Datos obtenidos de los reportes de contenedores, incidencias y cargas de combustible registrados por el equipo de campo.</p>
    </article>
  `;
}

// 'sv-SE' formats as "YYYY-MM-DD HH:mm:ss", which Power BI and Excel parse as a datetime.
const csvDateTimeFormatter = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'America/Mazatlan' });
const csvCell = (value) => {
  // A leading = + - @ makes spreadsheets run the text as a formula.
  const text = typeof value === 'string' ? value.replace(/^[=+\-@]/, "'$&") : String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** Flat table for Power BI and similar tools: one row per material of each report in the period, kg in plain numbers. */
export function buildSummaryCsv(reports, start, end) {
  const header = ['reporte_id', 'fecha', 'fecha_hora', 'contenedor', 'punto', 'ruta', 'unidad', 'operador', 'auxiliar', 'nivel_llenado', 'material', 'kg', 'incidencias', 'comentarios'];
  const rows = summarizeReports(reports, start, end).reports.flatMap((report) => {
    const base = [
      report.id,
      getOperationalDate(new Date(report.created_at)),
      csvDateTimeFormatter.format(new Date(report.created_at)),
      report.container_id,
      pointNames[report.container_id] || '',
      report.route_id,
      report.unit_id,
      report.driver_id,
      report.assistant_id,
      report.fill_level
    ];
    const tail = [getActiveIncidents(report.incidents).map(formatIncidentLabel).join('; '), report.incident_comments];
    const materials = Array.isArray(report.materials) ? report.materials : [];
    // A report without materials keeps one row so report counts and its kg still add up.
    return materials.length
      ? materials.map((material) => [...base, formatMaterialLabel(material), Number(report.material_weights?.[material]) || 0, ...tail])
      : [[...base, '', Number(report.collected_kg) || 0, ...tail]];
  });
  // The BOM makes Excel read the file as UTF-8 (accents).
  return `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

// Columns of each section's report: `get` gives the raw value (also the CSV cell), `format` its text in the document,
// `sum` adds a total row, `csv` overrides the CSV cell.
const nameOf = (id, names) => (id ? names.get(id) || id : null);
const dateColumn = { label: 'Fecha', get: (record) => record.created_at, format: formatReportDate, csv: (value) => csvDateTimeFormatter.format(new Date(value)) };
const routeColumn = { label: 'Ruta', get: (record) => record.route_id };
const crewColumns = [
  { label: 'Unidad', get: (record, names) => nameOf(record.unit_id, names) },
  { label: 'Operador', get: (record, names) => nameOf(record.driver_id, names) },
  { label: 'Auxiliar', get: (record, names) => nameOf(record.assistant_id, names) }
];
const optionalNumber = (value) => (value === null || value === undefined ? null : Number(value));

/** One report per panel section; `records` names the ctx list it reads. */
export const sectionReports = {
  reports: {
    title: 'Reportes de contenedores',
    records: 'reports',
    columns: [
      dateColumn,
      { label: 'Contenedor', get: (report) => report.container_id },
      { label: 'Punto', get: (report) => pointNames[report.container_id] },
      routeColumn,
      { label: 'Llenado', get: (report) => getFillLevelLabel(report.fill_level) },
      { label: 'Recolectado', get: (report) => Number(report.collected_kg) || 0, format: formatReportWeight, sum: true },
      { label: 'Materiales', get: (report) => (Array.isArray(report.materials) ? report.materials : []).map(formatMaterialLabel).join(', ') },
      { label: 'Incidencias', get: (report) => getActiveIncidents(report.incidents).map(formatIncidentLabel).join('; ') }
    ]
  },
  incidents: {
    title: 'Incidencias',
    records: 'incidents',
    columns: [
      dateColumn, ...crewColumns, routeColumn,
      { label: 'Contenedor', get: (incident) => incident.stop_id },
      { label: 'Tipo', get: (incident) => getIncidentTypeLabel(incident.incident_type) },
      { label: 'Gravedad', get: (incident) => getSeverityLabel(incident.severity) },
      { label: 'Descripción', get: (incident) => incident.description }
    ]
  },
  fuel: {
    title: 'Cargas de combustible',
    records: 'fuelLoads',
    columns: [
      dateColumn, ...crewColumns, routeColumn,
      { label: 'Litros', get: (load) => Number(load.liters) || 0, format: formatLiters, sum: true },
      { label: 'Importe', get: (load) => optionalNumber(load.amount), format: (value) => moneyFormatter.format(value), sum: true }
    ]
  },
  inspections: {
    title: 'Inspecciones 360°',
    records: 'inspections',
    columns: [
      dateColumn, ...crewColumns, routeColumn,
      { label: 'Combustible al salir', get: (inspection) => optionalNumber(inspection.fuel_liters), format: formatLiters },
      { label: 'Regular', get: (inspection) => countResults(inspection.results, 'REGULAR'), sum: true },
      { label: 'Mal', get: (inspection) => countResults(inspection.results, 'MAL'), sum: true }
    ]
  },
  closures: {
    title: 'Cierres de ruta',
    records: 'closures',
    columns: [dateColumn, ...crewColumns, routeColumn]
  }
};

const isEmpty = (value) => value === null || value === undefined || value === '';

/** Printable document with one section's records in [start, end]. */
export function renderSectionReport(section, records, start, end, fleetNames = new Map()) {
  const { title, columns } = sectionReports[section];
  const rows = inPeriod(records, start, end);
  const range = formatRange(start, end);
  const numClass = (column) => (column.sum || column.format === formatLiters ? ' class="num"' : '');
  const cell = (column, value) => `<td${numClass(column)}>${escapeHtml(isEmpty(value) ? '—' : (column.format || String)(value))}</td>`;
  const total = columns.some((column) => column.sum)
    ? `<tfoot><tr><th scope="row">Total</th>${columns.slice(1).map((column) => (column.sum
      ? cell(column, rows.reduce((sum, record) => sum + (Number(column.get(record, fleetNames)) || 0), 0))
      : '<td></td>')).join('')}</tr></tfoot>`
    : '';

  return `
    <article class="summary-doc">
      ${docHeader()}

      <h1 class="summary-doc-title">${escapeHtml(title)}</h1>
      <p class="summary-doc-period" data-summary-title>${escapeHtml(range)}</p>
      <p class="summary-doc-range">Periodo: ${escapeHtml(range)} · ${rows.length} ${rows.length === 1 ? 'registro' : 'registros'}</p>

      <section class="summary-doc-records">
        <table class="summary-doc-table">
          <thead><tr>${columns.map((column) => `<th scope="col"${numClass(column)}>${escapeHtml(column.label)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((record) => `<tr>${columns.map((column) => cell(column, column.get(record, fleetNames))).join('')}</tr>`).join('')
            || `<tr><td colspan="${columns.length}">Sin registros en este periodo.</td></tr>`}</tbody>
          ${total}
        </table>
      </section>

      <footer class="summary-doc-signatures">
        <div><span></span>Elaboró</div>
        <div><span></span>Revisó</div>
      </footer>
    </article>
  `;
}

/** Same rows as renderSectionReport, as CSV with plain values. */
export function buildSectionCsv(section, records, start, end, fleetNames = new Map()) {
  const { columns } = sectionReports[section];
  const rows = inPeriod(records, start, end).map((record) => columns.map((column) => {
    const value = column.get(record, fleetNames);
    return column.csv && !isEmpty(value) ? column.csv(value) : value;
  }));
  return `﻿${[columns.map((column) => column.label), ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

const percentOf = (value, max) => (max ? (value / max) * 100 : 0);

// Color follows the material, never its rank, so filtering or a new period doesn't repaint slices.
const materialOrder = ['plastico', 'carton', 'papel'];
// shortcut: any material outside materialOrder shares slot 4, add it to materialOrder if the field app gains one.
const materialSlot = (name) => (materialOrder.indexOf(name) + 1) || 4;

const byMaterialSlot = ([a], [b]) => materialSlot(a) - materialSlot(b) || a.localeCompare(b);
const stackSegments = (kgs) => Object.entries(kgs).filter(([, value]) => value > 0).sort(byMaterialSlot);
const swatch = (name) => `<i class="board-swatch" style="background: var(--mat-${materialSlot(name)})"></i>`;

/** Color key for the stacked charts; a single material needs none (the chart title names it). */
function renderMaterialLegend(kgByMaterial) {
  const names = Object.keys(kgByMaterial).map((name) => [name]).sort(byMaterialSlot);
  return names.length > 1
    ? `<p class="board-legend">${names.map(([name]) => `<span>${swatch(name)}${escapeHtml(formatMaterialLabel(name))}</span>`).join('')}</p>`
    : '';
}

/** Horizontal bar split by material, its length relative to maxKg. */
function renderMaterialBar(kgs, maxKg) {
  return `<span class="board-track board-stack">${stackSegments(kgs).map(([name, value]) => `<span
    style="width: ${percentOf(value, maxKg)}%; background: var(--mat-${materialSlot(name)})"></span>`).join('')}</span>`;
}

/** Tooltip text: "<label> · <kg>", plus the kg of each material when there is more than one. */
function breakdownTip(label, kg, kgs) {
  const segments = stackSegments(kgs);
  return `${label} · ${formatReportWeight(kg)}${segments.length > 1 ? ` (${segments.map(([name, value]) => `${formatMaterialLabel(name)} ${formatReportWeight(value)}`).join(', ')})` : ''}`;
}

/** One column per day (from getKgByDay), stacked by material, with the date axis below. */
function renderDayChart(days, start, end) {
  const maxDayKg = Math.max(0, ...days.map(([, kg]) => kg));
  const columns = days.map(([day, kg, kgs], index) => {
    const segments = stackSegments(kgs);
    const tip = breakdownTip(formatScheduledDate(day), kg, kgs);
    // Tooltips near the chart's edges grow inward so the dialog doesn't clip them.
    const align = index < days.length / 3 ? 'start' : index >= (days.length * 2) / 3 ? 'end' : 'center';
    // Segments share the column's height in proportion to their kg (flex-grow); the column keeps its height per day.
    return `
    <div class="board-col" tabindex="0" role="img" aria-label="${escapeHtml(tip)}" data-tip="${escapeHtml(tip)}" data-tip-align="${align}">
      <span class="board-col-stack" style="height: ${percentOf(kg, maxDayKg)}%">${segments.map(([name, value]) => `<span style="flex-grow: ${value}; background: var(--mat-${materialSlot(name)})"></span>`).join('')}</span>
    </div>
  `;
  }).join('');
  return `
    <div class="board-columns" style="--days: ${days.length}">${columns}</div>
    <div class="board-axis"><span>${escapeHtml(formatScheduledDate(start))}</span><span>Máximo: ${escapeHtml(formatReportWeight(maxDayKg))}</span><span>${escapeHtml(formatScheduledDate(end))}</span></div>
  `;
}

/** Donut slices as SVG; only the board's copy is interactive (the document's would change the board filter on click). */
function renderDonutSvg(materials, total, selected = '', interactive = false, labels = false) {
  const radius = 48;
  const circumference = 2 * Math.PI * radius;
  const gap = materials.length > 1 ? 1.5 : 0;
  // Percentages sit outside the ring, at each slice's middle angle (clockwise from 12 o'clock); slivers under 4% are left to the table.
  let labelOffset = 0;
  const percentLabels = labels ? materials.map(([, kg]) => {
    const share = kg / total;
    const angle = (labelOffset + share / 2) * 2 * Math.PI - Math.PI / 2;
    labelOffset += share;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    // Text grows away from the ring: left-aligned on the right side, right-aligned on the left.
    const anchor = x > 0.3 ? 'start' : x < -0.3 ? 'end' : 'middle';
    return share < 0.04 ? '' : `<text class="donut-label" text-anchor="${anchor}" x="${(60 + 62 * x).toFixed(1)}" y="${(60 + 64 * y).toFixed(1)}">${percentFormatter.format(share)}</text>`;
  }).join('') : '';
  let offset = 0;
  const slices = materials.map(([name, kg]) => {
    const length = (kg / total) * circumference;
    const attributes = interactive
      ? ` data-board-material="${escapeHtml(name)}" data-donut-tip="${escapeHtml(`${formatMaterialLabel(name)}|${formatReportWeight(kg)} · ${percentFormatter.format(kg / total)}`)}"`
      : '';
    const slice = `<circle class="donut-slice${selected && name !== selected ? ' is-dimmed' : ''}" cx="60" cy="60" r="${radius}"
      style="stroke: var(--mat-${materialSlot(name)})" stroke-dasharray="${Math.max(length - gap, 0.5)} ${circumference}" stroke-dashoffset="${-offset}"${attributes}></circle>`;
    offset += length;
    return slice;
  }).join('');
  // With labels the viewBox grows around the ring to make room for the percentages.
  return `<svg viewBox="${labels ? '-30 -30 180 180' : '0 0 120 120'}" aria-hidden="true"><g transform="rotate(-90 60 60)">${slices}</g>${percentLabels}</svg>`;
}

/** Donut of kg per material; each slice and legend row filters the board, hover shows the slice in the center. */
function renderMaterialDonut(materials, total, selected) {
  const centerTip = `${selected ? formatMaterialLabel(selected) : 'Total'}|${formatReportWeight(selected ? materials.find(([name]) => name === selected)?.[1] || 0 : total)}`;
  const [centerLabel, centerValue] = centerTip.split('|');

  return `
    <div class="board-donut-wrap">
      <div class="board-donut" data-donut-default="${escapeHtml(centerTip)}">
        ${renderDonutSvg(materials, total, selected, true)}
        <div class="board-donut-center"><span>${escapeHtml(centerLabel)}</span><strong>${escapeHtml(centerValue)}</strong></div>
      </div>
      <div class="board-donut-legend">
        ${materials.map(([name, kg]) => `
          <button type="button" class="board-row${name === selected ? ' is-selected' : ''}" data-board-material="${escapeHtml(name)}" aria-pressed="${name === selected}"
            data-donut-tip="${escapeHtml(`${formatMaterialLabel(name)}|${formatReportWeight(kg)} · ${percentFormatter.format(kg / total)}`)}">
            <span class="board-row-label"><i class="board-swatch" style="background: var(--mat-${materialSlot(name)})"></i>${escapeHtml(formatMaterialLabel(name))}</span>
            <span class="board-row-value">${escapeHtml(formatReportWeight(kg))} · ${percentFormatter.format(kg / total)}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

/** Interactive view of the same period: KPI tiles, kg per day and kg per container; a material bar filters the rest. */
export function renderSummaryBoard(reports, start, end, material = '') {
  const all = summarizeReports(reports, start, end);
  const summary = material ? summarizeReports(filterReportsByMaterial(all.reports, material), start, end) : all;
  const range = all.start === all.end
    ? formatScheduledDate(all.start)
    : `${formatScheduledDate(all.start)} – ${formatScheduledDate(all.end)}`;
  const days = getKgByDay(summary.reports, start, end);
  const materials = Object.entries(all.materials).sort(([, a], [, b]) => b - a);
  const materialKg = materials.reduce((sum, [, kg]) => sum + kg, 0);
  const containers = Object.entries(summary.byContainer).sort(([, a], [, b]) => b.kg - a.kg);
  const maxContainerKg = containers[0]?.[1].kg || 0;
  const average = summary.reports.length ? summary.totalKg / summary.reports.length : 0;
  const kpis = [
    ['scale', material ? `${formatMaterialLabel(material)} recolectado` : 'Material recolectado', formatReportWeight(summary.totalKg)],
    ['description', 'Reportes', summary.reports.length],
    ['delete', 'Contenedores', summary.containers],
    ['route', 'Rutas con actividad', summary.routes],
    ['event_available', 'Días con recolección', summary.days],
    ['functions', 'Promedio por reporte', formatReportWeight(average)]
  ];

  const materialRows = materialKg
    ? renderMaterialDonut(materials.filter(([, kg]) => kg > 0), materialKg, material)
    : '<p class="board-empty">Sin materiales registrados en este periodo.</p>';
  const materialLegend = renderMaterialLegend(summary.materials);
  const containerRows = containers.map(([id, { reports: count, kg, materials: kgs }]) => `
    <div class="board-row" tabindex="0" data-tip="${escapeHtml(breakdownTip(id, kg, kgs))}">
      <span class="board-row-label"><strong>${escapeHtml(id)}</strong> ${escapeHtml(pointNames[id] || '')}</span>
      ${renderMaterialBar(kgs, maxContainerKg)}
      <span class="board-row-value">${escapeHtml(formatReportWeight(kg))} · ${count} ${count === 1 ? 'reporte' : 'reportes'}</span>
    </div>
  `).join('') || '<p class="board-empty">Sin contenedores atendidos en este periodo.</p>';

  return `
    <section class="summary-board">
      <header class="summary-board-header">
        <div>
          <h1 class="summary-doc-title">Tablero de recolección</h1>
          <p class="summary-doc-period">${escapeHtml(range)}</p>
        </div>
        ${material ? `<button type="button" class="board-filter-chip" data-board-material="">${escapeHtml(formatMaterialLabel(material))}${icon('close')}<span class="sr-only">Quitar filtro</span></button>` : ''}
      </header>

      ${all.reports.length ? '' : `<p class="board-card board-empty-period">${icon('info')}No hay reportes en este periodo. Elige otro rango de fechas en el calendario.</p>`}

      <div class="board-kpis">
        ${kpis.map(([name, label, value]) => `<div class="board-kpi">${icon(name)}<span>${escapeHtml(label)}</span><strong>${escapeHtml(String(value))}</strong></div>`).join('')}
      </div>

      <div class="board-card board-card-wide">
        <h2>Kilos por día</h2>
        ${materialLegend}
        ${renderDayChart(days, start, end)}
      </div>

      <div class="board-grid">
        <div class="board-card">
          <h2>Peso por material</h2>
          <p class="board-hint">Selecciona un material en la gráfica o la lista para filtrar el tablero.</p>
          ${materialRows}
        </div>
        <div class="board-card">
          <h2>Contenedores</h2>
          ${materialLegend}
          <div class="board-scroll">${containerRows}</div>
        </div>
      </div>
    </section>
  `;
}

/**
 * Hover and focus behavior of the board: the donut's center shows the slice or legend row under the pointer, and the
 * container rows' tooltips are placed. Self-contained (DOM only) because the exported board embeds its source.
 */
function attachBoardHover(content) {
  const showDonutTip = (event) => {
    const donut = content.querySelector('.board-donut');
    if (!donut) return;
    const tip = event.type === 'mouseout' || event.type === 'focusout' ? null : event.target.closest('[data-donut-tip]');
    const [label, value] = (tip?.dataset.donutTip || donut.dataset.donutDefault).split('|');
    donut.querySelector('.board-donut-center span').textContent = label;
    donut.querySelector('.board-donut-center strong').textContent = value;
  };
  ['mouseover', 'mouseout', 'focusin', 'focusout'].forEach((type) => content.addEventListener(type, showDonutTip));
  // Container rows sit in a scrolling list that would clip a normal tooltip, so theirs is fixed to the viewport at the row's top center.
  const placeRowTip = (event) => {
    const row = event.target.closest('.board-scroll [data-tip]');
    if (!row) return;
    const rect = row.getBoundingClientRect();
    row.style.setProperty('--tip-x', `${rect.left + rect.width / 2}px`);
    row.style.setProperty('--tip-y', `${rect.top}px`);
  };
  content.addEventListener('mouseover', placeRowTip);
  content.addEventListener('focusin', placeRowTip);
}

export function downloadFile(content, type, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

/** Swaps each url() of a @font-face for a data URL, so the exported file shows the bundled fonts and icons on its own. */
async function inlineFontUrls(cssText, base) {
  let result = cssText;
  for (const [match, url] of cssText.matchAll(/url\("?([^")]+)"?\)/g)) {
    if (url.startsWith('data:')) continue;
    try {
      const response = await fetch(new URL(url, base));
      if (!response.ok) continue;
      const blob = await response.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      result = result.replace(match, `url("${dataUrl}")`);
    } catch {
      // Keeps the original url(): that font falls back, the rest of the export still works.
    }
  }
  return result;
}

/**
 * Standalone HTML of the board for the period, to send to someone without panel access. Holds only that period's
 * totals: the unfiltered board plus one pre-rendered copy per material, swapped on click, so no report data is embedded.
 */
export function buildBoardExport(reports, start, end, css) {
  const materials = Object.keys(summarizeReports(reports, start, end).materials);
  const variants = ['', ...materials].map((material) => [material, renderSummaryBoard(reports, start, end, material)]);
  const title = `Tablero de recolección ${start === end ? start : `${start} – ${end}`}`;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${css}
.board-export { max-width: 1100px; margin: 0 auto; padding: 24px 16px; }
.board-export-bar { display: flex; justify-content: flex-end; margin-bottom: 12px; }
.board-export-note { margin: 16px 0 0; color: var(--admin-muted); font-size: 12px; }
</style>
</head>
<body>
<div id="admin-root" data-theme="light">
  <main class="board-export">
    <div class="board-export-bar">
      <button type="button" class="admin-button admin-theme-toggle" id="theme-toggle">${icon('dark_mode')}<span>Modo oscuro</span></button>
    </div>
    <div id="board">${variants[0][1]}</div>
    <p class="board-export-note">Ruta Cero · Exportado el ${escapeHtml(issuedFormatter.format(new Date()))} · Es una copia de los datos de ese momento: no se actualiza.</p>
  </main>
</div>
${variants.map(([material, html]) => `<template data-material="${escapeHtml(material)}">${html}</template>`).join('\n')}
<script>
const attachBoardHover = ${attachBoardHover.toString()};
const root = document.getElementById('admin-root');
const themeToggle = document.getElementById('theme-toggle');
// Starts with the system setting; the button switches it for this viewing.
const setTheme = (theme) => {
  root.dataset.theme = theme;
  // The label names the mode the button switches to.
  const label = theme === 'dark' ? 'Modo claro' : 'Modo oscuro';
  themeToggle.title = 'Cambiar a ' + label.toLowerCase();
  themeToggle.querySelector('.material-symbols-outlined').textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
  themeToggle.querySelector('.material-symbols-outlined + span').textContent = label;
};
setTheme(matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
themeToggle.addEventListener('click', () => setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark'));
const board = document.getElementById('board');
const variants = {};
document.querySelectorAll('template[data-material]').forEach((template) => { variants[template.dataset.material] = template.innerHTML; });
let material = '';
board.addEventListener('click', (event) => {
  const button = event.target.closest('[data-board-material]');
  if (!button) return;
  material = button.dataset.boardMaterial === material ? '' : button.dataset.boardMaterial;
  board.innerHTML = variants[material];
});
attachBoardHover(board);
</script>
</body>
</html>
`;
}

/**
 * Month grid for the summary's date range: the first click picks the start, the second the end
 * (clicking the same day twice gives a one-day range). `pending` is the start awaiting its end.
 */
export function renderRangeCalendar(month, start, end, pending = null) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  firstDay.setDate(firstDay.getDate() - mondayOffset);
  const dayCount = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const cellCount = Math.ceil((mondayOffset + dayCount) / 7) * 7;
  const days = Array.from({ length: cellCount }, (_, index) => {
    const date = new Date(firstDay);
    date.setDate(firstDay.getDate() + index);
    const key = toDateKey(date);
    const classes = [
      date.getMonth() !== month.getMonth() && 'is-outside-month',
      pending ? key === pending && 'is-range-edge' : (key === start || key === end) && 'is-range-edge',
      !pending && key > start && key < end && 'is-in-range'
    ].filter(Boolean).join(' ');
    return `<button type="button" class="admin-range-day ${classes}" data-range-date="${key}">${date.getDate()}</button>`;
  }).join('');

  return `
    <div class="admin-calendar-toolbar">
      <button type="button" class="admin-icon-button" data-range-month="-1" aria-label="Mes anterior">${icon('chevron_left')}</button>
      <h3>${escapeHtml(formatMonthTitle(month))}</h3>
      <button type="button" class="admin-icon-button" data-range-month="1" aria-label="Mes siguiente">${icon('chevron_right')}</button>
    </div>
    <div class="admin-calendar-grid admin-calendar-weekdays" aria-hidden="true">${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day) => `<span>${day}</span>`).join('')}</div>
    <div class="admin-calendar-grid">${days}</div>
    <p class="admin-range-hint">${pending
      ? `Inicio: ${escapeHtml(formatScheduledDate(pending))}. Selecciona la fecha final.`
      : 'Selecciona la fecha de inicio y luego la final. Para un solo día, haz clic dos veces en él.'}</p>
  `;
}

export function renderSummaryDialogShell() {
  return `
    <dialog class="admin-report-dialog" id="admin-summary-dialog" aria-labelledby="admin-summary-dialog-title">
      <header class="admin-report-dialog-header">
        <div><div class="admin-section-kicker" id="admin-summary-dialog-kicker">REPORTES DE CONTENEDORES</div><h2 id="admin-summary-dialog-title">Resumen de recolección</h2></div>
        <div class="admin-report-actions">
          <button class="admin-button" type="button" id="admin-summary-board-toggle" aria-pressed="false">${icon('dashboard')}<span>Tablero interactivo</span></button>
          <button class="admin-button" type="button" id="admin-summary-pdf">${icon('picture_as_pdf')}<span>Exportar PDF</span></button>
          <button class="admin-button" type="button" id="admin-summary-csv">${icon('table_view')}<span>Exportar CSV</span></button>
          <button class="admin-button" type="button" id="admin-summary-board-export">${icon('download')}<span>Exportar tablero</span></button>
          <button class="admin-report-dialog-close" type="button" aria-label="Cerrar resumen">${icon('close')}</button>
        </div>
      </header>
      <div class="admin-table-toolbar">
        <div class="admin-range-picker" id="admin-summary-range">
          <button type="button" class="admin-search admin-range-trigger" id="admin-summary-range-trigger" aria-expanded="false">${icon('date_range')}<span id="admin-summary-range-label"></span></button>
          <div class="admin-range-popover" id="admin-summary-range-popover" hidden></div>
        </div>
        <button type="button" class="admin-button" id="admin-summary-all" aria-pressed="false">${icon('select_all')}<span>Todos los registros</span></button>
        <input type="hidden" id="admin-summary-date">
        <input type="hidden" id="admin-summary-end">
      </div>
      <div class="admin-report-dialog-content" id="admin-summary-content"></div>
    </dialog>
  `;
}

/** "Generar resumen": totals for the date range picked on the calendar, from the loaded report history. */
export function attachSummary(ctx) {
  const { container } = ctx;
  const dialog = container.querySelector('#admin-summary-dialog');
  const date = container.querySelector('#admin-summary-date');
  const endDate = container.querySelector('#admin-summary-end');
  if (!dialog) return;
  const content = container.querySelector('#admin-summary-content');
  const boardToggle = container.querySelector('#admin-summary-board-toggle');
  const boardExport = container.querySelector('#admin-summary-board-export');
  const allButton = container.querySelector('#admin-summary-all');
  let showBoard = false;
  let material = '';
  // '' is the full summary; otherwise a key of sectionReports.
  let scope = '';
  let allRecords = false;

  const scopeRecords = () => (scope
    ? ctx[sectionReports[scope].records]
    : [...ctx.reports, ...ctx.incidents, ...ctx.fuelLoads]);

  const getRange = () => {
    if (allRecords) {
      const today = getOperationalDate();
      const first = scopeRecords().reduce((min, record) => {
        const day = getOperationalDate(new Date(record.created_at));
        return day < min ? day : min;
      }, today);
      return [first, today];
    }
    const dateKey = date.value || getOperationalDate();
    // ISO date keys compare as strings; sort so a reversed selection still works.
    return [dateKey, endDate.value || dateKey].sort();
  };

  const rangePicker = container.querySelector('#admin-summary-range');
  const rangeTrigger = container.querySelector('#admin-summary-range-trigger');
  const rangePopover = container.querySelector('#admin-summary-range-popover');
  let rangeMonth = null;
  let pendingStart = null;

  const renderRangePopover = () => {
    const [start, end] = getRange();
    rangePopover.innerHTML = renderRangeCalendar(rangeMonth, start, end, pendingStart);
  };
  const setRangeOpen = (open) => {
    rangePopover.hidden = !open;
    rangeTrigger.setAttribute('aria-expanded', String(open));
    pendingStart = null;
    if (!open) return;
    rangeMonth = parseDateKey(getRange()[0]);
    renderRangePopover();
  };

  rangeTrigger.addEventListener('click', () => setRangeOpen(rangePopover.hidden));
  rangePopover.addEventListener('click', (event) => {
    const monthButton = event.target.closest('[data-range-month]');
    if (monthButton) {
      rangeMonth.setMonth(rangeMonth.getMonth() + Number(monthButton.dataset.rangeMonth));
      renderRangePopover();
      return;
    }
    const dayButton = event.target.closest('[data-range-date]');
    if (!dayButton) return;
    const key = dayButton.dataset.rangeDate;
    if (!pendingStart) {
      pendingStart = key;
      renderRangePopover();
      return;
    }
    [date.value, endDate.value] = [pendingStart, key].sort();
    allRecords = false;
    setRangeOpen(false);
    update();
  });
  // composedPath, since a click inside the popover re-renders it and detaches the clicked node.
  dialog.addEventListener('click', (event) => {
    if (!rangePopover.hidden && !event.composedPath().includes(rangePicker)) setRangeOpen(false);
  });
  dialog.addEventListener('close', () => setRangeOpen(false));

  const update = () => {
    const [start, end] = getRange();
    container.querySelector('#admin-summary-range-label').textContent = formatRange(start, end);
    allButton.setAttribute('aria-pressed', String(allRecords));
    container.querySelector('#admin-summary-dialog-kicker').textContent = scope ? 'REPORTE DE SECCIÓN' : 'REPORTES DE CONTENEDORES';
    container.querySelector('#admin-summary-dialog-title').textContent = scope ? sectionReports[scope].title : 'Resumen de recolección';
    // The board covers only the full summary.
    boardToggle.hidden = Boolean(scope);
    boardExport.hidden = Boolean(scope);
    content.innerHTML = scope
      ? renderSectionReport(scope, scopeRecords(), start, end, ctx.fleetNames)
      : showBoard
        ? renderSummaryBoard(ctx.reports, start, end, material)
        : renderSummary(ctx.reports, start, end, { incidents: ctx.incidents, fuelLoads: ctx.fuelLoads, fleetNames: ctx.fleetNames });
    boardToggle.setAttribute('aria-pressed', String(showBoard));
    boardToggle.innerHTML = showBoard
      ? `${icon('description')}<span>Ver documento</span>`
      : `${icon('dashboard')}<span>Tablero interactivo</span>`;
  };

  boardToggle.addEventListener('click', () => {
    showBoard = !showBoard;
    update();
  });
  content.addEventListener('click', (event) => {
    const button = event.target.closest('[data-board-material]');
    if (!button) return;
    material = button.dataset.boardMaterial === material ? '' : button.dataset.boardMaterial;
    update();
  });
  attachBoardHover(content);

  const open = (section) => {
    scope = section;
    showBoard = false;
    if (!date.value) date.value = getOperationalDate();
    if (!endDate.value) endDate.value = date.value;
    update();
    dialog.showModal();
  };
  container.querySelector('#btn-generate-summary')?.addEventListener('click', () => open(''));
  container.addEventListener('click', (event) => {
    const button = event.target.closest('[data-section-report]');
    if (button) open(button.dataset.sectionReport);
  });
  allButton.addEventListener('click', () => {
    allRecords = !allRecords;
    update();
  });
  date.addEventListener('change', update);
  // The print dialog's "Guardar como PDF" produces the file; print CSS hides everything but the summary.
  container.querySelector('#admin-summary-pdf').addEventListener('click', () => {
    // The PDF is always the document, even when the board is on screen.
    if (showBoard) {
      showBoard = false;
      update();
    }
    const pageTitle = document.title;
    document.title = `${container.querySelector('#admin-summary-dialog-title').textContent} Ruta Cero ${container.querySelector('[data-summary-title]').textContent}`;
    document.body.classList.add('is-printing-summary');
    window.addEventListener('afterprint', () => {
      document.body.classList.remove('is-printing-summary');
      document.title = pageTitle;
    }, { once: true });
    window.print();
  });
  container.querySelector('#admin-summary-csv').addEventListener('click', () => {
    const [start, end] = getRange();
    if (scope) {
      downloadFile(buildSectionCsv(scope, scopeRecords(), start, end, ctx.fleetNames), 'text/csv;charset=utf-8', `ruta-cero-${scope}-${start}_${end}.csv`);
      return;
    }
    downloadFile(buildSummaryCsv(ctx.reports, start, end), 'text/csv;charset=utf-8', `ruta-cero-reportes-${start}_${end}.csv`);
  });
  container.querySelector('#admin-summary-board-export').addEventListener('click', async () => {
    const [start, end] = getRange();
    // The panel's own CSS goes into the file, with the bundled fonts (text and Material Symbols) embedded,
    // since their relative URLs don't resolve once the file is opened elsewhere.
    const css = (await Promise.all([...document.styleSheets].flatMap((sheet) => {
      try {
        return [...sheet.cssRules].map((rule) => (rule instanceof CSSFontFaceRule
          ? inlineFontUrls(rule.cssText, sheet.href || location.href)
          : rule.cssText));
      } catch {
        return [];
      }
    }))).join('\n');
    downloadFile(buildBoardExport(ctx.reports, start, end, css), 'text/html;charset=utf-8', `tablero-ruta-cero-${start}_${end}.html`);
  });
  dialog.querySelector('.admin-report-dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
