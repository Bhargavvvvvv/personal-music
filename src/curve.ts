// Tangent-relative inset r - (r^4 - x^4)^(1/4) is O(x^4), so the first
// three derivatives vanish at the straight join. Integrate the edges at
// subpixel resolution on older WebKit versions without corner-shape.
const masks = new Map<string, string>()
function fit(el: HTMLElement) {
  const dpr = Math.min(3, Math.max(2, devicePixelRatio))
  const w = Math.round(el.offsetWidth * dpr),
    h = Math.round(el.offsetHeight * dpr)
  const r = Math.floor(Math.min(w, h) * Number(el.dataset.curve))
  if (!r) return
  const key = [w, h, r].join(':')
  if (el.dataset.shape === key) return
  el.dataset.shape = key
  let mask = masks.get(key)
  if (!mask) {
    const c = document.createElement('canvas'),
      out = c.getContext('2d')!
    c.width = w
    c.height = h
    out.fillRect(0, 0, w, h)
    const corner = document.createElement('canvas'),
      ctx = corner.getContext('2d')!
    corner.width = corner.height = r
    const pixels = ctx.createImageData(r, r)
    for (let y = 0; y < r; y++) {
      const edges = Array.from(
        { length: 8 },
        (_, j) => r * (1 - (1 - (1 - (y + (j + 0.5) / 8) / r) ** 4) ** 0.25),
      )
      for (let x = 0; x < r; x++) {
        let alpha = x >= edges[0] ? 8 : 0
        if (!alpha && x + 1 > edges[7])
          for (const x0 of edges) alpha += Math.min(1, Math.max(0, x + 1 - x0))
        pixels.data[(y * r + x) * 4 + 3] = Math.round((255 * alpha) / 8)
      }
    }
    ctx.putImageData(pixels, 0, 0)
    for (const u of [1, -1])
      for (const v of [1, -1]) {
        out.setTransform(u, 0, 0, v, u === 1 ? 0 : w, v === 1 ? 0 : h)
        out.clearRect(0, 0, r, r)
        out.drawImage(corner, 0, 0)
      }
    mask = 'url(' + c.toDataURL() + ')'
    if (masks.size > 36) masks.delete(masks.keys().next().value!)
    masks.set(key, mask)
  }
  el.style.maskImage = mask
}
const observer = new ResizeObserver((entries) =>
  entries.forEach((entry) => fit(entry.target as HTMLElement)),
)
export function curve(el: HTMLElement | null) {
  if (!el) return
  if (CSS.supports('corner-shape', 'superellipse(2)')) {
    el.style.borderRadius = Number(el.dataset.curve) * 100 + '%'
    el.style.setProperty('corner-shape', 'superellipse(2)')
    return
  }
  fit(el)
  observer.observe(el)
  return () => observer.unobserve(el)
}
