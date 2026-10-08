// screens/route-plan.ts — delivery route planning: city geocoding, nearest-neighbour
// stop order, OSRM road distance/time, and Google Maps hand-off links.

import * as React from 'react'
import { t } from '../../i18n.ts'
import { fold } from '../format.ts'
import { mzApp } from '../runtime.ts'

export type LatLng = [number, number]

// Businesses only store a city, so stops are placed from this table plus a
// small stable offset per business (no two bars in the same city on one pixel).
const CITY: Record<string, LatLng> = {
  barcelona: [41.3874, 2.1686], sitges: [41.2371, 1.8059], badalona: [41.4500, 2.2474],
  terrassa: [41.5632, 2.0089], girona: [41.9794, 2.8214], mataró: [41.5381, 2.4447], mataro: [41.5381, 2.4447],
  sabadell: [41.5463, 2.1086], hospitalet: [41.3597, 2.0997], tarragona: [41.1189, 1.2445],
  madrid: [40.4168, -3.7038], 'alcalá de henares': [40.4818, -3.3635], getafe: [40.3057, -3.7329],
  valencia: [39.4699, -0.3763], gandia: [38.9670, -0.1814], sagunto: [39.6800, -0.2781], xàtiva: [38.9897, -0.5181],
  sevilla: [37.3891, -5.9845], bilbao: [43.2630, -2.9350], zaragoza: [41.6488, -0.8891], málaga: [36.7213, -4.4214],
  // Kosovo (Albanian names, plus the spellings people type without ë/ç).
  prishtinë: [42.6629, 21.1655], prishtina: [42.6629, 21.1655], prishtine: [42.6629, 21.1655], pristina: [42.6629, 21.1655],
  prizren: [42.2139, 20.7397], pejë: [42.6591, 20.2883], peja: [42.6591, 20.2883], peje: [42.6591, 20.2883],
  gjakovë: [42.3803, 20.4308], gjakova: [42.3803, 20.4308], gjakove: [42.3803, 20.4308],
  ferizaj: [42.3702, 21.1553], gjilan: [42.4635, 21.4694], mitrovicë: [42.8914, 20.8660], mitrovica: [42.8914, 20.8660],
  vushtrri: [42.8231, 20.9675], podujevë: [42.9106, 21.1931], podujeva: [42.9106, 21.1931],
  'fushë kosovë': [42.6381, 21.0961], 'fushe kosove': [42.6381, 21.0961], lipjan: [42.5217, 21.1258],
  suharekë: [42.3586, 20.8250], suhareka: [42.3586, 20.8250], rahovec: [42.3994, 20.6547], drenas: [42.6253, 20.8939],
  malishevë: [42.4822, 20.7458], kamenicë: [42.5781, 21.5803], dragash: [42.0626, 20.6531], istog: [42.7808, 20.4875],
  klinë: [42.6219, 20.5778], deçan: [42.5402, 20.2879], decan: [42.5402, 20.2879], skënderaj: [42.7381, 20.7897],
  obiliq: [42.6869, 21.0703], shtime: [42.4331, 21.0397], kaçanik: [42.2319, 21.2592], viti: [42.3214, 21.3581],
}
const geoCache = new Map<string, LatLng | null>()

function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }
function jitter(seed: string, [lat, lng]: LatLng): LatLng {
  const h = hash(seed);
  return [lat + ((h & 0xff) / 255 - 0.5) * 0.03, lng + (((h >> 8) & 0xff) / 255 - 0.5) * 0.04];
}

async function cityCoords(city: string): Promise<LatLng | null> {
  const k = (city || '').trim().toLowerCase();
  const known = Object.keys(CITY).find(c => fold(c) === fold(k));
  if (known) return CITY[known];
  if (CITY[k]) return CITY[k];
  if (geoCache.has(k)) return geoCache.get(k) ?? null;
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`);
    const j = await r.json();
    const v: LatLng | null = j[0] ? [Number(j[0].lat), Number(j[0].lon)] : null;
    geoCache.set(k, v); return v;
  } catch { geoCache.set(k, null); return null; }
}

function km(a: LatLng, b: LatLng) {
  const R = 6371, dLat = (b[0] - a[0]) * Math.PI / 180, dLng = (b[1] - a[1]) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * Math.PI / 180) * Math.cos(b[0] * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export interface RouteStop { id: string; name: string; city: string; seed: string; address?: string; ids?: string[] }

/** One stop per shop: orders for the same business are delivered together (ids lists them). */
export function groupStops<S extends RouteStop>(stops: S[]): S[] {
  const by = new Map<string, S>();
  for (const s of stops) {
    const g = by.get(s.seed);
    if (g) g.ids!.push(s.id); else by.set(s.seed, { ...s, ids: [s.id] });
  }
  return [...by.values()];
}

/** A delivery stop for an order, with the shop's street address when the business has one. */
export function orderStop(o: { id: string; clientId?: string; client: { name: string; city: string } }, businesses?: { id: string; name: string; address?: string }[]): RouteStop {
  const b = businesses?.find(x => x.id === o.clientId || x.name === o.client.name);
  return { id: o.id, name: o.client.name, city: o.client.city, seed: o.clientId || o.client.name, address: b?.address?.trim() || undefined };
}
export interface PlannedRoute {
  depot: LatLng; stops: (RouteStop & { at: LatLng })[];
  path: LatLng[]; km: number; minutes: number; road: boolean;
}

// The company's address (Settings), as signed-in data; routes start and end there.
const companyAddress = (): string => String(mzApp.current?.user?.companyAddress || '').trim();

// Depot = the town in the company's address, else the address itself (looked up
// on the map), else the town most of this workspace's clients are in.
export function depotCity(cities: string[]) {
  const addr = companyAddress();
  if (addr) {
    const f = fold(addr);
    const town = Object.keys(CITY).filter(k => f.includes(fold(k))).sort((a, b) => b.length - a.length)[0];
    return town ? town.charAt(0).toUpperCase() + town.slice(1) : addr;
  }
  const n = new Map<string, number>();
  cities.forEach(c => n.set(c, (n.get(c) || 0) + 1));
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Prishtinë';
}

const STOP_MINUTES = 8;

/** Nearest-neighbour order from the depot, then real road distance/time from OSRM. */
export async function planRoute(stops: RouteStop[], depotName: string): Promise<PlannedRoute | null> {
  const depot = await cityCoords(depotName);
  if (!depot) return null;
  const located = (await Promise.all(groupStops(stops).map(async s => {
    const c = await cityCoords(s.city);
    return c ? { ...s, at: jitter(s.seed, c) } : null;
  }))).filter(Boolean) as (RouteStop & { at: LatLng })[];

  const ordered: typeof located = [];
  let here = depot; const left = [...located];
  while (left.length) {
    left.sort((a, b) => km(here, a.at) - km(here, b.at));
    const next = left.shift()!; ordered.push(next); here = next.at;
  }

  const pts = [depot, ...ordered.map(s => s.at), depot];
  let path: LatLng[] = pts, dist = 0, road = false;
  for (let i = 1; i < pts.length; i++) dist += km(pts[i - 1], pts[i]) * 1.3;
  let mins = dist / 45 * 60;
  if (ordered.length) {
    try {
      const coords = pts.map(([la, ln]) => `${ln},${la}`).join(';');
      const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`);
      const j = await r.json();
      if (j.code === 'Ok') {
        path = j.routes[0].geometry.coordinates.map(([ln, la]: [number, number]) => [la, ln]);
        dist = j.routes[0].distance / 1000; mins = j.routes[0].duration / 60; road = true;
      }
    } catch { /* offline: keep straight-line estimate */ }
  }
  return { depot, stops: ordered, path, km: dist, minutes: mins + ordered.length * STOP_MINUTES, road };
}

export function usePlannedRoute(stops: RouteStop[], depotName: string) {
  const key = depotName + '|' + stops.map(s => s.id).join(',');
  const [state, setState] = React.useState<{ key: string; route: PlannedRoute | null }>({ key: '', route: null });
  React.useEffect(() => {
    let alive = true;
    planRoute(stops, depotName).then(route => { if (alive) setState({ key, route }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state.route : null;
}

export function fmtDuration(min: number) {
  if (min < 1) return t("<1 min");
  const m = Math.round(min); return m < 60 ? t("{m} min", { m }) : t("{h} h {m} min", { h: Math.floor(m / 60), m: m % 60 });
}

// The map pins a stop near its city (positions are approximate), so navigation
// goes to the street address when the business has one.
const p = ([la, ln]: LatLng) => `${la.toFixed(5)},${ln.toFixed(5)}`;
const target = (s: { at: LatLng; address?: string; city?: string }) =>
  s.address ? (s.city && !s.address.toLowerCase().includes(s.city.toLowerCase()) ? `${s.address}, ${s.city}` : s.address) : p(s.at);

/** Google Maps turn-by-turn link for the whole route: from where the driver is, through the stops, back to the warehouse. */
export function googleMapsUrl(route: PlannedRoute) {
  const way = route.stops.map(target).join('|');
  const home = companyAddress() || p(route.depot);
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(home)}&waypoints=${encodeURIComponent(way)}&travelmode=driving`;
}
export function googleMapsStopUrl(stop: { at: LatLng; address?: string; city?: string }) {
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target(stop))}&travelmode=driving`;
}
