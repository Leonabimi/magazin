// screens/route-map.tsx — the delivery map, loaded on first use: Leaflet is
// the biggest library in the app and only routes need it (leaflet-map.tsx).

import * as React from 'react'
import type { PlannedRoute } from './route-plan.ts'
import { lazyScreen } from '../lazy.ts'
import { Icon } from '../ui.tsx'
import { t } from '../../i18n.ts'

const LeafletMap = lazyScreen<{ route: PlannedRoute | null; height?: number }>(() => import('./leaflet-map.tsx'), 'RouteMap')

export function RouteMap({ route, height = 320 }: { route: PlannedRoute | null; height?: number }) {
  const waiting = <div className="rm-wrap" style={{ height }}><div className="rm-loading"><Icon name="truck" size={16} />{t("Planning route…")}</div></div>;
  return <React.Suspense fallback={waiting}><LeafletMap route={route} height={height} /></React.Suspense>;
}
