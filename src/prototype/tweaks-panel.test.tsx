// @vitest-environment jsdom
// tweaks-panel.test.tsx — the design tweaks panel: it opens and closes when the
// host asks, tells the host when dismissed, and every control (slider, switch,
// segments, select, text, number, colours, button) reports its new value, in the
// type it was given; on a slide deck it adds the thumbnail-rail switch. The app
// itself only uses the switch, segments and colours.
import * as React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TweaksPanel, TweakSection, TweakSlider, TweakToggle, TweakRadio, TweakSelect, TweakText, TweakNumber, TweakColor, TweakButton } from './tweaks-panel.tsx'
import { useTweaks } from './use-tweaks.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const host = (type: string) => act(() => { window.dispatchEvent(new MessageEvent('message', { data: { type } })) })

const DEFAULTS = { size: 16, dark: false, density: 'regular', font: 'Inter', title: 'Magazin', gap: 4, accent: '#B8541C', palette: ['#111111', '#eeeeee'], swatch: '#123456', mode: 'b' }
/** What the panel's owner holds after each edit. */
const seen = { current: DEFAULTS }
function Demo({ onReset }: { onReset: () => void }) {
  const [t, setTweak] = useTweaks(DEFAULTS)
  React.useEffect(() => { seen.current = t })
  return (
    <TweaksPanel>
      <TweakSection label="Type" />
      <TweakSlider label="Size" value={t.size} min={10} max={32} unit="px" onChange={(v) => setTweak('size', v)} />
      <TweakToggle label="Dark mode" value={t.dark} onChange={(v) => setTweak('dark', v)} />
      <TweakRadio label="Density" value={t.density} options={['compact', 'regular', 'comfy']} onChange={(v) => setTweak('density', v)} />
      <TweakRadio label="Mode" value={t.mode} options={[{ value: 'a', label: 'A very long option name' }, { value: 'b', label: 'Another long name' }, { value: 'c', label: 'A third long name' }]} onChange={(v) => setTweak('mode', v)} />
      <TweakSelect label="Font" value={t.font} options={['Inter', { value: 'Mono', label: 'Monospace' }]} onChange={(v) => setTweak('font', v)} />
      <TweakText label="Title" value={t.title} placeholder="Name" onChange={(v) => setTweak('title', v)} />
      <TweakNumber label="Gap" value={t.gap} min={0} max={10} unit="px" onChange={(v) => setTweak('gap', v)} />
      <TweakColor label="Accent" value={t.accent} options={['#B8541C', '#2E5BB8']} onChange={(v) => setTweak('accent', v)} />
      <TweakColor label="Palette" value={t.palette} options={[['#111111', '#eeeeee'], ['#475569', '#0f172a', '#f1f5f9']]} onChange={(v) => setTweak('palette', v)} />
      <TweakColor label="Swatch" value={t.swatch} options={[]} onChange={(v) => setTweak('swatch', v)} />
      <TweakButton label="Reset" onClick={onReset} />
      <TweakButton label="Later" secondary onClick={() => setTweak({ dark: true, size: 20 })} />
    </TweaksPanel>
  )
}

describe('the tweaks panel', () => {
  test('hidden until the host activates it; closing tells the host', () => {
    const toHost = vi.spyOn(window.parent, 'postMessage')
    render(<Demo onReset={() => {}} />)
    expect(toHost).toHaveBeenCalledWith({ type: '__edit_mode_available' }, '*')
    expect(screen.queryByText('Tweaks')).toBeNull()
    host('__activate_edit_mode')
    expect(screen.getByText('Tweaks')).toBeTruthy()
    host('__deactivate_edit_mode')
    expect(screen.queryByText('Tweaks')).toBeNull()
    host('__activate_edit_mode')
    fireEvent.click(screen.getByRole('button', { name: 'Close tweaks' }))
    expect(screen.queryByText('Tweaks')).toBeNull()
    expect(toHost).toHaveBeenCalledWith({ type: '__edit_mode_dismissed' }, '*')
  })

  test('every control reports its value, and each edit goes to the host', () => {
    const toHost = vi.spyOn(window.parent, 'postMessage')
    const peers = vi.fn()
    window.addEventListener('tweakchange', peers)
    const onReset = vi.fn()
    render(<Demo onReset={onReset} />)
    host('__activate_edit_mode')

    fireEvent.change(screen.getByRole('slider', { name: 'Size' }), { target: { value: '24' } })
    expect(seen.current.size).toBe(24)
    expect(screen.getByText('24px')).toBeTruthy()
    expect(toHost).toHaveBeenCalledWith({ type: '__edit_mode_set_keys', edits: { size: 24 } }, '*')
    expect(peers).toHaveBeenCalled()

    const dark = screen.getByRole('switch', { name: 'Dark mode' })
    expect(dark.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(dark)
    expect(seen.current.dark).toBe(true)
    expect(dark.getAttribute('aria-checked')).toBe('true')

    // Short options are segments: a press picks the one under the pointer.
    const density = screen.getByRole('radiogroup', { name: 'Density' })
    vi.spyOn(density, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 304, top: 0, height: 20, right: 304, bottom: 20, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerDown(density, { clientX: 250 })
    expect(seen.current.density).toBe('comfy')
    // Dragging along moves with it; letting go stops.
    fireEvent.pointerMove(window, { clientX: 10 })
    expect(seen.current.density).toBe('compact')
    fireEvent.pointerUp(window)
    fireEvent.pointerMove(window, { clientX: 150 })
    expect(seen.current.density).toBe('compact')
    expect(screen.getByRole('radio', { name: 'compact' }).getAttribute('aria-checked')).toBe('true')

    // Long options become a dropdown and keep their values.
    fireEvent.change(screen.getByRole('combobox', { name: 'Mode' }), { target: { value: 'c' } })
    expect(seen.current.mode).toBe('c')
    fireEvent.change(screen.getByRole('combobox', { name: 'Font' }), { target: { value: 'Mono' } })
    expect(seen.current.font).toBe('Mono')
    fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: 'Dardania' } })
    expect(seen.current.title).toBe('Dardania')

    // Numbers are held between min and max, typed or scrubbed by dragging the label.
    const gap = screen.getByRole('spinbutton', { name: 'Gap' })
    fireEvent.change(gap, { target: { value: '99' } })
    expect(seen.current.gap).toBe(10)
    fireEvent.change(gap, { target: { value: '-3' } })
    expect(seen.current.gap).toBe(0)
    fireEvent.pointerDown(screen.getByText('Gap'), { clientX: 100 })
    fireEvent.pointerMove(window, { clientX: 103 })
    expect(seen.current.gap).toBe(3)
    fireEvent.pointerUp(window)

    // Colours: a single colour or a palette comes back in the shape it was given.
    fireEvent.click(screen.getByRole('radio', { name: '#2E5BB8' }))
    expect(seen.current.accent).toBe('#2E5BB8')
    expect(screen.getByRole('radio', { name: '#2E5BB8' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('radio', { name: '#475569, #0f172a, #f1f5f9' }))
    expect(seen.current.palette).toEqual(['#475569', '#0f172a', '#f1f5f9'])
    // With no options, the native colour input.
    fireEvent.change(screen.getByLabelText('Swatch'), { target: { value: '#abcdef' } })
    expect(seen.current.swatch).toBe('#abcdef')

    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(onReset).toHaveBeenCalled()
    // Several keys at once are one edit, not an "[object Object]" key.
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(seen.current).toMatchObject({ dark: true, size: 20 })
    expect(toHost).toHaveBeenCalledWith({ type: '__edit_mode_set_keys', edits: { dark: true, size: 20 } }, '*')
    window.removeEventListener('tweakchange', peers)
  })

  test('on a slide deck, a "Thumbnail rail" switch appears once the host enables the rail', () => {
    const deck = document.body.appendChild(document.createElement('deck-stage'))
    const toPage = vi.spyOn(window, 'postMessage')
    render(<Demo onReset={() => {}} />)
    host('__activate_edit_mode')
    expect(screen.queryByRole('switch', { name: 'Thumbnail rail' })).toBeNull()
    host('__omelette_rail_enabled')
    const rail = screen.getByRole('switch', { name: 'Thumbnail rail' })
    expect(rail.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(rail)
    expect(toPage).toHaveBeenCalledWith({ type: '__deck_rail_visible', on: false }, '*')
    expect(rail.getAttribute('aria-checked')).toBe('false')
    deck.remove()
  })

  test('the panel can be dragged by its header and stays inside the window', () => {
    render(<Demo onReset={() => {}} />)
    host('__activate_edit_mode')
    const panel = document.querySelector('.twk-panel') as HTMLElement
    // In its corner, 16px from the right and bottom of a 1024 × 768 window.
    const { innerWidth: W, innerHeight: H } = window
    vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue({ left: W - 16, top: H - 16, right: W - 16, bottom: H - 16, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.mouseDown(screen.getByText('Tweaks'), { clientX: 500, clientY: 500 })
    fireEvent.mouseMove(window, { clientX: 300, clientY: 400 })
    expect(panel.style.right).toBe('216px')
    expect(panel.style.bottom).toBe('116px')
    // Far past either edge: held 16px inside.
    fireEvent.mouseMove(window, { clientX: 5000, clientY: 5000 })
    expect(panel.style.right).toBe('16px')
    expect(panel.style.bottom).toBe('16px')
    fireEvent.mouseMove(window, { clientX: -5000, clientY: -5000 })
    expect(panel.style.right).toBe(`${W - 16}px`)
    expect(panel.style.bottom).toBe(`${H - 16}px`)
    // Let go: it stays put.
    fireEvent.mouseUp(window)
    fireEvent.mouseMove(window, { clientX: 500, clientY: 500 })
    expect(panel.style.right).toBe(`${W - 16}px`)
  })
})
