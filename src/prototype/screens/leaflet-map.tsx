// screens/leaflet-map.tsx — the delivery map: OpenStreetMap tiles via Leaflet.
// Planning lives in route-plan.ts; screens use the lazy RouteMap in route-map.tsx.

import * as React from 'react'
import type { PlannedRoute } from './route-plan.ts'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { Icon } from '../ui.tsx'
import { t } from '../../i18n.ts'

// Leaflet puts a string tooltip or icon into the page as HTML, and shop names
// are typed by people, so labels go in as elements holding plain text.
function textEl(tag: 'div' | 'span', text: string, className = ''): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

// A tap on a stop shows its shop: on touch screens it is a 40px target, as the CSS draws it.
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
function pinIcon(label: string, kind: 'stop' | 'depot') {
  const size = coarse() ? 40 : 30;
  return L.divIcon({
    className: '',
    html: textEl('div', label, `rm-pin rm-pin-${kind}`),
    iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  });
}

export function RouteMap({ route, height = 320 }: { route: PlannedRoute | null; height?: number }) {
  const el = React.useRef<HTMLDivElement>(null);
  const map = React.useRef<L.Map | null>(null);
  const layer = React.useRef<L.LayerGroup | null>(null);

  React.useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
    L.control.zoom({ zoomInTitle: t("Zoom in"), zoomOutTitle: t("Zoom out") }).addTo(map.current);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    map.current.setView([42.66, 21.17], 9); // Prishtinë until the route is planned
    // Stop a zoom still animating before removing, or Leaflet reads a removed pane.
    return () => { map.current?.stop(); map.current?.remove(); map.current = null; };
  }, []);

  React.useEffect(() => {
    const m = map.current, g = layer.current;
    if (!m || !g || !route) return;
    g.clearLayers();
    L.polyline(route.path, { color: '#ffffff', weight: 8, opacity: .9 }).addTo(g);
    L.polyline(route.path, { color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#2F5BF0', weight: 4.5, opacity: .95, dashArray: route.road ? undefined : '6 8' }).addTo(g);
    L.marker(route.depot, { icon: pinIcon('', 'depot') }).bindTooltip(textEl('span', t('Warehouse'))).addTo(g);
    route.stops.forEach((s, i) => L.marker(s.at, { icon: pinIcon(String(i + 1), 'stop') }).bindTooltip(textEl('span', `${i + 1}. ${s.name}`)).addTo(g));
    m.fitBounds(L.latLngBounds([route.depot, ...route.stops.map(s => s.at)]).pad(0.25), { maxZoom: 13, animate: false });
    const timer = setTimeout(() => { if (map.current === m) m.invalidateSize(); }, 50);
    return () => clearTimeout(timer);
  }, [route]);

  return (
    <div className="rm-wrap" style={{ height }}>
      <div ref={el} className="rm-map" />
      {!route && <div className="rm-loading"><Icon name="truck" size={16} />{t("Planning route…")}</div>}
    </div>
  );
}
