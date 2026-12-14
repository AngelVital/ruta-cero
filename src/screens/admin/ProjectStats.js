import { collectionPoints } from '../../data/collectionPoints.js';
import { computeProjectStats } from '../../domain/projectStats.js';
import { escapeHtml, icon } from '../../utils/html.js';
import { formatMaterialLabel, formatScheduledDate } from './format.js';

const kgFormatter = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 });
const decimalFormatter = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 1 });
const moneyFormatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 });
const centsFormatter = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const percentFormatter = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 0 });
const monthFormatter = new Intl.DateTimeFormat('es-MX', { month: 'short', year: 'numeric' });
const pointNames = Object.fromEntries(collectionPoints.map((point) => [point.id, point.name]));

const kg = (value) => `${kgFormatter.format(value)} kg`;
/** 1 → "1 visita", 3 → "3 visitas". */
const count = (value, singular, plural) => `${kgFormatter.format(value)} ${value === 1 ? singular : plural}`;
const percent = (value) => (value === null ? '—' : percentFormatter.format(value));
const optional = (value, format) => (value === null || !Number.isFinite(value) ? '—' : format(value));
const monthLabel = (key) => {
  const [year, month] = key.split('-').map(Number);
  return monthFormatter.format(new Date(year, month - 1, 1, 12));
};

/** 205 → "3 h 25 min". */
export function formatDuration(minutes) {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  return hours ? `${hours} h ${String(rounded % 60).padStart(2, '0')} min` : `${rounded} min`;
}

const pointName = (id) => pointNames[id] || id;

/** Bar sized against the largest value of its column; the number sits in the next cell. */
const bar = (value, max) => `<span class="project-bar" aria-hidden="true"><i style="width:${max > 0 ? Math.max(2, (value / max) * 100) : 0}%"></i></span>`;

const table = (headers, rows, empty) => (rows.length
  ? `<div class="project-table-wrap"><table class="project-table">
      <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>`
  : `<p class="project-empty">${escapeHtml(empty)}</p>`);

const metrics = (items) => `<div class="admin-report-dialog-metrics project-metrics">${items
  .map(([label, value]) => `<div><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>`;

const note = (text) => `<p class="project-note">${icon('info')}<span>${escapeHtml(text)}</span></p>`;

/** Card definitions: label, icon, color class, card content and the dialog with the detail. */
const cards = [
  {
    id: 'kg',
    label: 'KG RECOLECTADOS',
    icon: 'scale',
    tone: 'kpi-coverage',
    value: (s) => `${escapeHtml(kgFormatter.format(s.totalKg))}<small>kg</small>`,
    foot: (s) => `+${kg(s.kgThisMonth)} este mes`,
    title: 'Kilos recolectados por mes',
    detail: (s) => {
      const max = Math.max(0, ...s.months.map((month) => month.kg));
      return `${metrics([['Total del proyecto', kg(s.totalKg)], ['Este mes', kg(s.kgThisMonth)], ['Visitas a contenedores', kgFormatter.format(s.visits)]])}
        ${table(['Mes', 'Kg', '', 'Visitas'], [...s.months].reverse().filter((month) => month.visits)
          .map((month) => [escapeHtml(monthLabel(month.month)), escapeHtml(kg(month.kg)), bar(month.kg, max), escapeHtml(kgFormatter.format(month.visits))]),
        'Aún no hay recolecciones registradas.')}`;
    }
  },
  {
    id: 'materials',
    label: 'KG POR MATERIAL',
    icon: 'recycling',
    tone: 'kpi-routes',
    value: (s) => (s.materials.length
      ? `${escapeHtml(formatMaterialLabel(s.materials[0].material))}<small>${escapeHtml(percent(s.materials[0].share))}</small>`
      : 'Sin datos'),
    foot: (s) => (s.materials.length
      ? `${kg(s.materials[0].kg)} · ${s.materials.length} ${s.materials.length === 1 ? 'material' : 'materiales'} en total`
      : 'Sin materiales registrados'),
    title: 'Kilos por material',
    detail: (s) => {
      const max = Math.max(0, ...s.materials.map((material) => material.kg));
      return `${metrics([['Total del proyecto', kg(s.totalKg)], ['Materiales distintos', String(s.materials.length)]])}
        ${table(['Material', 'Kg', '', 'Del total'], s.materials
          .map((material) => [escapeHtml(formatMaterialLabel(material.material)), escapeHtml(kg(material.kg)), bar(material.kg, max), escapeHtml(percent(material.share))]),
        'Aún no hay materiales registrados.')}`;
    }
  },
  {
    id: 'points',
    label: 'PUNTO CON MÁS KG',
    icon: 'location_on',
    tone: 'kpi-delay',
    value: (s) => escapeHtml(s.points.length ? pointName(s.points[0].id) : 'Sin datos'),
    foot: (s) => (s.points.length ? `${kg(s.points[0].kg)} · ${count(s.points[0].visits, 'visita', 'visitas')}` : 'Sin visitas registradas'),
    title: 'Puntos de recolección',
    detail: (s) => {
      const max = Math.max(0, ...s.points.map((point) => point.kg));
      return `${table(['Punto', 'Kg', '', 'Visitas', 'Llegó lleno', 'Última visita'], s.points.map((point) => [
        `<strong>${escapeHtml(pointName(point.id))}</strong> <small>${escapeHtml(point.id)}</small>`,
        escapeHtml(kg(point.kg)),
        bar(point.kg, max),
        escapeHtml(kgFormatter.format(point.visits)),
        `<span class="${point.fullShare >= 0.5 ? 'project-alert' : ''}">${escapeHtml(percent(point.fullShare))}</span>`,
        escapeHtml(formatScheduledDate(point.lastVisit))
      ]), 'Aún no hay visitas registradas.')}
      ${note('"Llegó lleno" es el porcentaje de visitas en que el contenedor estaba lleno. Si es alto (resaltado desde 50%), conviene visitarlo más seguido.')}`;
    }
  },
  {
    id: 'days',
    label: 'DÍAS DE OPERACIÓN',
    icon: 'event_available',
    tone: 'kpi-sync',
    value: (s) => escapeHtml(kgFormatter.format(s.operatingDays)),
    foot: (s) => `${kg(s.kgPerDay)} por día en promedio`,
    title: 'Días de operación por mes',
    detail: (s) => {
      const max = Math.max(0, ...s.months.map((month) => month.days));
      return `${metrics([['Días con recolección', kgFormatter.format(s.operatingDays)], ['Promedio por día', kg(s.kgPerDay)], ['Desde', formatScheduledDate(s.start)]])}
        ${table(['Mes', 'Días', '', 'Kg', 'Kg por día'], [...s.months].reverse().filter((month) => month.days).map((month) => [
          escapeHtml(monthLabel(month.month)), escapeHtml(String(month.days)), bar(month.days, max), escapeHtml(kg(month.kg)), escapeHtml(kg(month.kg / month.days))
        ]), 'Aún no hay días con recolección.')}
        ${note('Un día de operación es un día con al menos un contenedor atendido.')}`;
    }
  },
  {
    id: 'routes',
    label: 'RUTAS COMPLETADAS',
    icon: 'task_alt',
    tone: 'kpi-coverage',
    value: (s) => escapeHtml(percent(s.routes.rate)),
    foot: (s) => `${kgFormatter.format(s.routes.completed)} de ${count(s.routes.due, 'recorrido programado', 'recorridos programados')}`,
    title: 'Cumplimiento de rutas',
    detail: (s, zones) => `${metrics([['Cumplimiento', percent(s.routes.rate)], ['Completados', kgFormatter.format(s.routes.completed)], ['Sin completar', kgFormatter.format(s.routes.missed.length)]])}
      ${table(['Ruta', 'Zona', 'Programados', 'Completados', 'Cumplimiento'], s.routes.byRoute.filter((route) => route.due).map((route) => [
        `<strong>${escapeHtml(route.routeId)}</strong>`, escapeHtml(zones.get(route.routeId) || '—'), escapeHtml(String(route.due)), escapeHtml(String(route.completed)), escapeHtml(percent(route.rate))
      ]), 'Aún no hay recorridos programados en días pasados.')}
      ${s.routes.missed.length ? `<h3 class="project-subheading">${icon('event_busy')} Recorridos sin completar${s.routes.missed.length > 10 ? ' (los 10 más recientes)' : ''}</h3>
        ${table(['Fecha', 'Ruta', 'Estado'], s.routes.missed.slice(0, 10).map((run) => [
          escapeHtml(formatScheduledDate(run.scheduled_for)), escapeHtml(run.route_id), escapeHtml(run.status === 'active' ? 'Iniciado, sin cerrar' : 'No iniciado')
        ]), '')}` : ''}
      ${note('Cuenta los recorridos de días pasados y los completados hoy; los de hoy que siguen pendientes no bajan el porcentaje.')}`
  },
  {
    id: 'duration',
    label: 'DURACIÓN PROMEDIO',
    icon: 'timer',
    tone: 'kpi-routes',
    value: (s) => escapeHtml(formatDuration(s.duration.averageMinutes)),
    foot: (s) => count(s.duration.measured, 'recorrido medido', 'recorridos medidos'),
    title: 'Duración de los recorridos',
    detail: (s, zones) => `${metrics([['Promedio general', formatDuration(s.duration.averageMinutes)], ['Recorridos medidos', kgFormatter.format(s.duration.measured)]])}
      ${table(['Ruta', 'Zona', 'Promedio', 'Más corto', 'Más largo'], s.routes.byRoute.filter((route) => route.averageMinutes !== null).map((route) => [
        `<strong>${escapeHtml(route.routeId)}</strong>`, escapeHtml(zones.get(route.routeId) || '—'),
        escapeHtml(formatDuration(route.averageMinutes)), escapeHtml(formatDuration(route.shortestMinutes)), escapeHtml(formatDuration(route.longestMinutes))
      ]), 'Aún no hay recorridos completados con hora de inicio y de cierre.')}
      ${note('Tiempo desde que el equipo inicia la ruta hasta que la cierra en la estación.')}`
  },
  {
    id: 'fuel',
    label: 'GASTO EN COMBUSTIBLE',
    icon: 'local_gas_station',
    tone: 'kpi-delay',
    value: (s) => escapeHtml(moneyFormatter.format(s.fuel.amount)),
    foot: (s) => `${decimalFormatter.format(s.fuel.liters)} L en ${count(s.fuel.loads, 'carga', 'cargas')}`,
    title: 'Combustible por mes',
    detail: (s) => {
      const max = Math.max(0, ...s.months.map((month) => month.amount));
      return `${metrics([['Gasto total', centsFormatter.format(s.fuel.amount)], ['Litros cargados', `${decimalFormatter.format(s.fuel.liters)} L`], ['Cargas', kgFormatter.format(s.fuel.loads)]])}
        ${table(['Mes', 'Importe', '', 'Litros', 'Precio por litro'], [...s.months].reverse().filter((month) => month.loads).map((month) => [
          escapeHtml(monthLabel(month.month)), escapeHtml(centsFormatter.format(month.amount)), bar(month.amount, max),
          escapeHtml(`${decimalFormatter.format(month.liters)} L`), escapeHtml(month.amount && month.liters ? centsFormatter.format(month.amount / month.liters) : '—')
        ]), 'Aún no hay cargas de combustible registradas.')}
        ${s.fuel.loadsWithoutAmount ? note(`${s.fuel.loadsWithoutAmount} ${s.fuel.loadsWithoutAmount === 1 ? 'carga anterior no tiene' : 'cargas anteriores no tienen'} importe registrado; su costo no está en el gasto total.`) : ''}`;
    }
  },
  {
    id: 'efficiency',
    label: 'KG POR LITRO',
    icon: 'eco',
    tone: 'kpi-sync',
    value: (s) => (s.fuel.kgPerLiter === null ? '—' : `${escapeHtml(decimalFormatter.format(s.fuel.kgPerLiter))}<small>kg/L</small>`),
    foot: (s) => (s.fuel.costPerKg === null ? 'Sin cargas de combustible' : `${centsFormatter.format(s.fuel.costPerKg)} de combustible por kg`),
    title: 'Eficiencia de combustible',
    detail: (s) => `${metrics([['Kg por litro', optional(s.fuel.kgPerLiter, (value) => `${decimalFormatter.format(value)} kg/L`)], ['Costo de combustible por kg', optional(s.fuel.costPerKg, (value) => centsFormatter.format(value))]])}
      ${table(['Mes', 'Kg', 'Litros', 'Kg por litro', 'Costo por kg'], [...s.months].reverse().filter((month) => month.visits || month.loads).map((month) => [
        escapeHtml(monthLabel(month.month)), escapeHtml(kg(month.kg)), escapeHtml(`${decimalFormatter.format(month.liters)} L`),
        escapeHtml(month.liters ? decimalFormatter.format(month.kg / month.liters) : '—'),
        escapeHtml(month.kg && month.amount ? centsFormatter.format(month.amount / month.kg) : '—')
      ]), 'Aún no hay datos.')}
      ${note('Más kilos por litro significa rutas más eficientes. Una carga de combustible cuenta en el mes en que se hizo, aunque se use días después.')}`
  }
];

const renderCard = (card, stats) => `
  <button type="button" class="admin-kpi admin-project-kpi ${card.tone}" data-project-kpi="${card.id}" aria-haspopup="dialog" title="Ver detalle">
    <span class="admin-kpi-top"><span>${escapeHtml(card.label)}</span>${icon(card.icon)}</span>
    <span class="admin-kpi-value">${card.value(stats)}</span>
    <span class="admin-kpi-foot"><span class="kpi-positive-dot"></span> <span>${escapeHtml(card.foot(stats))}</span></span>
  </button>`;

export function renderProjectStatsDialogShell() {
  return `
    <dialog class="admin-report-dialog project-dialog" id="admin-project-dialog" aria-labelledby="admin-project-title">
      <header class="admin-report-dialog-header">
        <div><div class="admin-section-kicker">HISTÓRICO DEL PROYECTO</div><h2 id="admin-project-title"></h2></div>
        <button class="admin-report-dialog-close" type="button" aria-label="Cerrar detalles">${icon('close')}</button>
      </header>
      <div class="admin-report-dialog-content" id="admin-project-content"></div>
    </dialog>
  `;
}

const getStats = (ctx) => computeProjectStats({ reports: ctx.reports, schedules: ctx.schedules, fuelLoads: ctx.fuelLoads });

/** Re-renders the 8 historical cards from the panel's current data. */
export function updateProjectStats(ctx) {
  const grid = ctx.container.querySelector('#admin-project-kpis');
  if (!grid) return;
  const stats = getStats(ctx);
  grid.innerHTML = cards.map((card) => renderCard(card, stats)).join('');
}

/** A click on a card opens its detail, computed with the data loaded at that moment. */
export function attachProjectStats(ctx) {
  const { container } = ctx;
  const dialog = container.querySelector('#admin-project-dialog');
  container.querySelector('#admin-project-kpis')?.addEventListener('click', (event) => {
    const card = cards.find(({ id }) => id === event.target.closest('[data-project-kpi]')?.dataset.projectKpi);
    if (!card || !dialog) return;
    const zones = new Map(ctx.routes.map((route) => [route.id, route.zone]));
    container.querySelector('#admin-project-title').textContent = card.title;
    container.querySelector('#admin-project-content').innerHTML = card.detail(getStats(ctx), zones);
    dialog.showModal();
  });
  dialog?.querySelector('.admin-report-dialog-close')?.addEventListener('click', () => dialog.close());
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
}
