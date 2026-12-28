/** Focus a cell in a line-entry grid: inputs carry data-r (row) and data-f (field). Runs after React has rendered. */
/** Asks a paged entry grid to turn to the page holding this line. */
export const SHOW_ROW = 'portside:show-row'
export const showRow = (row: number) => { window.dispatchEvent(new CustomEvent<number>(SHOW_ROW, { detail: row })) }

export function focusCell(row: number, field: string) {
  showRow(row) // a line on another page is hidden and cannot take focus
  setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>(`[data-r="${row}"][data-f="${field}"]`)
    el?.focus()
    el?.select?.()
  }, 30)
}

/** Enter in a grid cell moves to `next` instead of submitting. */
export function enterTo(next: () => void) {
  return (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); next() } }
}
