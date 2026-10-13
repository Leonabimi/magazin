// @vitest-environment jsdom
// leaflet-map.test.tsx — the delivery map shows shop names as text: Leaflet
// would put a string tooltip into the page as HTML, and names are typed by people.
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { PlannedRoute } from './route-plan.ts'

// jsdom draws no SVG; Leaflet only checks that the method exists before using its SVG renderer.
vi.hoisted(() => { (SVGSVGElement.prototype as unknown as { createSVGRect: () => object }).createSVGRect = () => ({}) })
const { RouteMap } = await import('./leaflet-map.tsx')

afterEach(cleanup)

test('a shop name with markup in it shows as text in the tooltip', async () => {
  const name = '<img src=x onerror="window.__xss=1">Bar <b>Liria</b>'
  const route = {
    depot: [42.66, 21.17], path: [[42.66, 21.17], [42.65, 21.16]], km: 2, minutes: 5, road: true,
    stops: [{ id: 's1', name, city: 'Prishtinë', seed: 's1', at: [42.65, 21.16] }],
  } as PlannedRoute
  const { container } = render(<RouteMap route={route} />)
  const pins = container.querySelectorAll('.rm-pin')
  expect([...pins].map((p) => p.textContent)).toEqual(['', '1'])
  fireEvent.mouseOver(pins[1].parentElement!)
  const tip = container.querySelector('.leaflet-tooltip')!
  expect(tip.textContent).toBe(`1. ${name}`)
  expect(tip.querySelector('img, b')).toBeNull()
  expect((window as { __xss?: number }).__xss).toBeUndefined()
})
