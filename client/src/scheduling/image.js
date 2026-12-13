// Draws a posted month as a picture, for downloading or printing. Runs entirely in the browser.
import { DAYS, JOBS, SHIFT_IDS, assignedTo, customTimes, datesIn, formatMonth, formatTimes, weekday } from './rules'
import { SHIFT_STYLE, needCount, needLabels, openNeeds, rosterOf, shiftOn, shortHour } from './posted'

const INK = '#1F2937'
const MUTED = '#4B5563'
const LINE = '#D1D5DB'
const BRAND = '#387A74'
const ALERT = '#B91C1C'
const MARGIN = 40
const WIDTH = 1760

function painter(canvas, height) {
  const scale = 2 // Sharp enough to print
  canvas.width = WIDTH * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')
  ctx.scale(scale, scale)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, WIDTH, height)
  ctx.textBaseline = 'middle'
  const box = (x, y, w, h, fill, stroke) => {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, 5)
    if (fill) { ctx.fillStyle = fill; ctx.fill() }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke() }
  }
  const text = (value, x, y, { size = 15, color = INK, bold = false, align = 'left', max } = {}) => {
    ctx.font = `${bold ? '700 ' : ''}${size}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(value, x, y, max)
  }
  return { box, text }
}

function drawHeading({ text }, month, postedAt, height) {
  text(formatMonth(month), MARGIN, 52, { size: 32, bold: true, color: '#2D4A47' })
  text('Humane Care Residential Homes staff schedule', MARGIN, 82, { size: 16, color: MUTED })
  if (postedAt) {
    const posted = postedAt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    text(`Posted ${posted}`, WIDTH - MARGIN, 60, { size: 17, bold: true, align: 'right' })
  }
  text('Overnight shifts are listed on the day they start, even for someone who comes in after midnight.', MARGIN, height - 28, { size: 14, color: MUTED })
  text('For staff only. Check the website for the latest version.', WIDTH - MARGIN, height - 28, { size: 14, color: MUTED, align: 'right' })
}

function drawByPerson(canvas, { month, published, postedAt, staffId }) {
  const dates = datesIn(month)
  const people = rosterOf(published)
  const rowHeight = 34
  const top = 176
  const height = top + (people.length + 2) * rowHeight + 64
  const paint = painter(canvas, height)
  const { box, text } = paint
  drawHeading(paint, month, postedAt, height)

  let x = MARGIN
  for (const style of Object.values(SHIFT_STYLE)) {
    box(x, 102, 26, 24, style.background)
    text(style.letter, x + 13, 115, { bold: true, color: style.color, align: 'center' })
    text(`${style.name}, ${style.time}`, x + 34, 115, { size: 15 })
    x += 210
  }

  const nameWidth = 200
  const cell = (WIDTH - 2 * MARGIN - nameWidth) / dates.length
  const left = (i) => MARGIN + nameWidth + i * cell
  dates.forEach((date, i) => {
    const weekend = [0, 6].includes(weekday(date))
    if (weekend) box(left(i), top - 38, cell, height - top - 26, '#F3F4F6')
    text(DAYS[weekday(date)][0], left(i) + cell / 2, top - 26, { size: 13, color: MUTED, align: 'center' })
    text(String(Number(date.slice(8))), left(i) + cell / 2, top - 10, { size: 15, bold: true, align: 'center' })
  })

  people.forEach((person, row) => {
    const y = top + row * rowHeight + rowHeight / 2
    const mine = person.id === staffId
    box(MARGIN, y - rowHeight / 2, WIDTH - 2 * MARGIN, 1, LINE)
    text(`${person.short} (${JOBS[person.job]})`, MARGIN + 4, y, { bold: mine, color: mine ? BRAND : INK, max: nameWidth - 10 })
    dates.forEach((date, i) => {
      shiftOn(published.assignments, date, person.id).forEach((s) => {
        box(left(i) + 3, y - 13, cell - 6, 26, SHIFT_STYLE[s].background)
        const own = customTimes(published.assignments, date, s, person.id)
        const style = { bold: true, color: SHIFT_STYLE[s].color, align: 'center', max: cell - 8 }
        if (own) {
          // Letter on the left, start and end on the right
          const small = { ...style, size: 10, max: cell - 23 }
          text(SHIFT_STYLE[s].letter, left(i) + 12, y + 1, style)
          text(shortHour(own.from), left(i) + (cell + 15) / 2, y - 5, small)
          text(shortHour(own.to), left(i) + (cell + 15) / 2, y + 7, small)
        } else text(SHIFT_STYLE[s].letter, left(i) + cell / 2, y + 1, style)
      })
    })
  })
  Object.keys(JOBS).forEach((job, row) => {
    const y = top + (people.length + row) * rowHeight + rowHeight / 2
    box(MARGIN, y - rowHeight / 2, WIDTH - 2 * MARGIN, 1, LINE)
    text(`${JOBS[job]} needed`, MARGIN + 4, y, { bold: true, color: ALERT })
    dates.forEach((date, i) => {
      const n = needCount(published, date, job)
      if (n) text(String(n), left(i) + cell / 2, y, { bold: true, color: ALERT, align: 'center' })
    })
  })
}

function drawByDay(canvas, { month, published, postedAt, staffId }) {
  const dates = datesIn(month)
  const names = Object.fromEntries(rosterOf(published).map((p) => [p.id, p]))
  const offset = weekday(dates[0])
  const weeks = Math.ceil((offset + dates.length) / 7)
  const line = 21
  const linesFor = (date) => {
    const needs = openNeeds(published, date)
    return SHIFT_IDS.map((s) => {
      const ids = assignedTo(published.assignments, date, s)
      const open = needLabels(needs[s])
      return { shift: s, ids, open, rows: Math.max(1, ids.length + open.length) }
    })
  }
  const rowsIn = (date) => linesFor(date).reduce((sum, l) => sum + l.rows, 0)
  const heights = Array.from({ length: weeks }, (_, w) =>
    52 + line * Math.max(...dates.filter((_, i) => Math.floor((i + offset) / 7) === w).map(rowsIn)))
  const top = 136
  const height = top + heights.reduce((a, b) => a + b + 6, 0) + 58
  const paint = painter(canvas, height)
  const { box, text } = paint
  drawHeading(paint, month, postedAt, height)
  const width = (WIDTH - 2 * MARGIN - 36) / 7
  DAYS.forEach((d, i) => text(d, MARGIN + i * (width + 6) + width / 2, top - 14, { bold: true, color: MUTED, align: 'center' }))

  dates.forEach((date, i) => {
    const week = Math.floor((i + offset) / 7)
    const x = MARGIN + ((i + offset) % 7) * (width + 6)
    let y = top + heights.slice(0, week).reduce((a, b) => a + b + 6, 0)
    box(x, y, width, heights[week], '#FFFFFF', LINE)
    text(String(Number(date.slice(8))), x + 10, y + 18, { size: 18, bold: true })
    y += 34
    for (const { shift, ids, open, rows } of linesFor(date)) {
      box(x + 8, y, width - 16, 1, '#E5E7EB')
      text(SHIFT_STYLE[shift].time, x + 10, y + 14, { size: 12, color: MUTED })
      ids.forEach((id, n) => {
        const mine = id === staffId
        const cy = y + 14 + n * line
        if (mine) box(x + 70, cy - 10, width - 78, 20, BRAND)
        const own = customTimes(published.assignments, date, shift, id)
        text(`${names[id] ? `${names[id].short} (${JOBS[names[id].job]})` : 'Unknown'}${own ? `, ${formatTimes(own)}` : ''}`, x + 75, cy, {
          bold: mine, color: mine ? '#FFFFFF' : INK, max: width - 84,
        })
      })
      open.forEach((label, n) => text(label, x + 75, y + 14 + (ids.length + n) * line, { bold: true, color: ALERT, max: width - 84 }))
      y += rows * line + 4
    }
  })
}

const drawSchedule = (options) => {
  const canvas = document.createElement('canvas')
  ;(options.view === 'day' ? drawByDay : drawByPerson)(canvas, options)
  return canvas
}

export function downloadSchedule(options) {
  return new Promise((resolve, reject) => {
    drawSchedule(options).toBlob((blob) => {
      if (!blob) return reject(new Error('Could not create the image'))
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `schedule-${options.month}-by-${options.view}.png`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
      resolve()
    }, 'image/png')
  })
}

/** Prints the same picture on one landscape page; "Save as PDF" is in the browser's print window. */
export function printSchedule(options) {
  const frame = document.createElement('iframe')
  frame.title = 'Schedule to print'
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
  document.body.append(frame)
  const doc = frame.contentDocument
  doc.title = `Schedule ${formatMonth(options.month)}`
  const style = doc.createElement('style')
  style.textContent = '@page{size:landscape;margin:8mm}body{margin:0}img{width:100%;max-height:96vh;object-fit:contain;object-position:top}'
  doc.head.append(style)
  const image = doc.createElement('img')
  image.onload = () => {
    frame.contentWindow.addEventListener('afterprint', () => frame.remove())
    frame.contentWindow.focus()
    frame.contentWindow.print()
  }
  image.src = drawSchedule(options).toDataURL('image/png')
  doc.body.append(image)
}
