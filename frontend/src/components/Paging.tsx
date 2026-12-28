import { useEffect, useState } from 'react'
import { SHOW_ROW } from '../lib/focus'

/** Records-per-page choices. A phone starts at one record a page, where each record fills the screen. */
const SIZES = { wide: [10, 25, 50, 100], phone: [1, 5, 10, 25] }
const PHONE = '(max-width: 700px)'

function usePhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches)
  useEffect(() => {
    const query = window.matchMedia(PHONE)
    const update = () => setPhone(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return phone
}

const stored = (key: string, sizes: number[]) => {
  const n = Number(localStorage.getItem(key))
  return sizes.includes(n) ? n : sizes[0]
}

/**
 * Splits a list of `total` records into pages. Returns to page one when the list's size or `resetKey` changes.
 * Every table has its own pager: `table` names it, and its chosen page size is kept on this device.
 */
export function usePaging(table: string, total: number, resetKey = '', entry = false) {
  const kind = usePhone() ? 'phone' : 'wide'
  const sizes = SIZES[kind]
  const key = `portside_rows_${kind}_${table}`
  const [chosen, setChosen] = useState(() => ({ key, size: stored(key, sizes) }))
  const size = chosen.key === key ? chosen.size : stored(key, sizes)
  const [page, setPage] = useState(0)
  // An entry grid stays where it is as lines are added, and turns to whichever line is being typed on.
  const resetTotal = entry ? 0 : total
  useEffect(() => { setPage(0) }, [resetTotal, resetKey, size])
  useEffect(() => {
    if (!entry) return
    const show = (e: Event) => setPage(Math.floor((e as CustomEvent<number>).detail / size))
    window.addEventListener(SHOW_ROW, show)
    return () => window.removeEventListener(SHOW_ROW, show)
  }, [entry, size])
  const pages = Math.max(1, Math.ceil(total / size))
  const shown = Math.min(page, pages - 1)
  const first = shown * size
  return {
    total, size, sizes, pages, page: shown, first, setPage,
    goTo: (p: number) => setPage(Math.max(0, Math.min(pages - 1, p))),
    setSize: (n: number) => { localStorage.setItem(key, String(n)); setChosen({ key, size: n }) },
    /** Class for a row on another page: hidden on screen only, so printing still gives the whole list. */
    off: (i: number) => (i < first || i >= first + size ? 'off-page' : ''),
  }
}

export function Pager({ paging, onGo }: { paging: ReturnType<typeof usePaging>; onGo?: (page: number) => void }) {
  const { total, size, sizes, pages, page, first } = paging
  if (!total) return null
  const go = (p: number) => (onGo ?? paging.goTo)(p)
  return (
    <nav className="no-print pager" aria-label="Pages">
      <span className="muted">{size === 1 ? `Record ${first + 1} of ${total}` : `${first + 1}–${Math.min(first + size, total)} of ${total}`}</span>
      <label className="pager-size">
        <span className="muted">Per page</span>
        <select className="select" value={size} onChange={(e) => paging.setSize(Number(e.target.value))}>
          {sizes.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="pager-buttons">
        <button type="button" className="btn btn-secondary btn-sm" disabled={page === 0} onClick={() => go(0)} aria-label="First page">«</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={page === 0} onClick={() => go(page - 1)}>Previous</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={page === pages - 1} onClick={() => go(page + 1)}>Next</button>
        <button type="button" className="btn btn-secondary btn-sm" disabled={page === pages - 1} onClick={() => go(pages - 1)} aria-label="Last page">»</button>
      </div>
    </nav>
  )
}
