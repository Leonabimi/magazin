// use-scroll-top.ts — a new screen starts at its top. Without this, going
// from the cart to My orders (or any tab to another) kept the old scroll
// position and landed half-way down the new list.
import * as React from 'react'

export function useScrollTopOn(key: unknown) {
  React.useEffect(() => {
    window.scrollTo(0, 0)
    for (const el of document.querySelectorAll('.main, .port-main')) el.scrollTop = 0
  }, [key])
}
