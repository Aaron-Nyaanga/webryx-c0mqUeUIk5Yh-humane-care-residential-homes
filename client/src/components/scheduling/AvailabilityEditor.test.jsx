import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addMonths, currentMonth, datesIn, formatDate, formatMonth } from '../../scheduling/rules'
import AvailabilityEditor from './AvailabilityEditor'

const { records, set, commit } = vi.hoisted(() => ({ records: {}, set: vi.fn(), commit: vi.fn() }))
vi.mock('../../firebase/config', () => ({ db: {}, appDoc: (name, id) => `${name}/${id}` }))
vi.mock('../../scheduling/data', () => ({ useRecord: (name) => records[name] }))
vi.mock('firebase/firestore', () => ({
  serverTimestamp: () => 'now', setDoc: set, writeBatch: () => ({ set, commit }),
}))

const month = addMonths(currentMonth(), 1)
const dates = datesIn(month)
const cell = (date) => screen.getByRole('button', { name: new RegExp(`^${formatDate(date)}:`) })
const tap = async (shift, ...list) => {
  await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${shift} ?\\d`) }))
  for (const date of list) await userEvent.click(cell(date))
}
const saved = (name) => set.mock.calls.find(([path]) => path.startsWith(`${name}/`))?.[1]
const load = (values) => Object.assign(records, { staff: { employment: 'part' }, availability: null, monthAvailability: null, published: null }, values)

describe('AvailabilityEditor', () => {
  beforeEach(() => { set.mockReset(); commit.mockReset() })

  it('saves the dates a part-timer picks, with guaranteed shifts left for them to choose', async () => {
    load({ staff: { employment: 'part', guaranteed: { [new Date(`${dates[9]}T00:00Z`).getUTCDay()]: ['s3'] } } })
    render(<AvailabilityEditor staffId="p" />)
    expect(cell(dates[9])).toHaveAccessibleName(/nothing picked/)
    await tap('Day', dates[0], dates[7], dates[9], dates[10])
    await userEvent.click(cell(dates[10])) // A second tap removes it
    // Day and evening overlap, so the later choice replaces the earlier one
    await tap('Short Evening', dates[7], dates[9])
    await tap('Overnight', dates[9])
    expect(cell(dates[9])).toHaveAccessibleName(/Short Evening and Overnight/)
    await userEvent.click(screen.getByRole('button', { name: `Save ${formatMonth(month)}` }))
    expect(commit).toHaveBeenCalledOnce()
    expect(saved('availability')).toMatchObject({ weekly: {}, varies: true })
    expect(saved('monthAvailability')).toMatchObject({ month, staffId: 'p', offDates: [], dates: { [dates[0]]: ['s1'], [dates[7]]: ['s2'], [dates[9]]: ['s2', 's3'] } })
  })

  it('starts everyone on different days, full-timers included', () => {
    load({ staff: { employment: 'full', guaranteed: { 3: ['s2'] } } })
    render(<AvailabilityEditor staffId="p" />)
    const options = screen.getAllByRole('radio')
    expect(options[0]).toBe(screen.getByRole('radio', { name: 'Different days each week' }))
    expect(options[0]).toBeChecked()
  })

  it('keeps the usual week for people who have one, and lets them switch', async () => {
    load({ availability: { weekly: { 1: ['s1'] } } })
    render(<AvailabilityEditor staffId="p" />)
    expect(screen.getByText('1. Usual week')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'Different days each week' }))
    await userEvent.click(screen.getByRole('button', { name: `Save ${formatMonth(month)}` }))
    expect(saved('availability')).toMatchObject({ weekly: { 1: ['s1'] }, varies: true })
  })

  it('lets someone with a usual week swap a guaranteed shift, and stops overlapping shifts', async () => {
    // Saved before guaranteed shifts could be changed, so they start checked
    load({ staff: { employment: 'full', guaranteed: { 3: ['s2'] } }, availability: { weekly: { 1: ['s1', 's2'], 3: ['s3'] } } })
    render(<AvailabilityEditor staffId="p" />)
    const box = (name) => screen.getByRole('checkbox', { name: new RegExp(`^Usual week: ${name} \\d`) })
    expect(box('Wednesday Short Evening')).toBeChecked()
    await userEvent.click(box('Wednesday Day'))
    expect(box('Wednesday Short Evening')).not.toBeChecked()
    const button = screen.getByRole('button', { name: 'Save usual week' })
    expect(button).toBeDisabled()
    expect(screen.getByText(/Choose one of them for Monday/)).toBeInTheDocument()
    await userEvent.click(box('Monday Short Evening'))
    await userEvent.click(button)
    expect(saved('availability')).toMatchObject({ varies: false, weekly: { 1: ['s1'], 3: ['s1', 's3'] } })
  })

  it('offers the shorter shifts and drops overlaps, including across midnight', async () => {
    load()
    render(<AvailabilityEditor staffId="p" />)
    await tap('Short Day', dates[0])
    await tap('Evening', dates[0])
    expect(cell(dates[0])).toHaveAccessibleName(/: Short Day and Evening$/)
    await tap('Day', dates[0]) // 9am-9pm covers both
    expect(cell(dates[0])).toHaveAccessibleName(/: Day$/)
    // A night runs until 9am, so it can't go with the next morning's 12am-9am
    await tap('Overnight', dates[3])
    await tap('Early Morning', dates[4])
    expect(cell(dates[3])).toHaveAccessibleName(/nothing picked/)
    await tap('Overnight', dates[3])
    expect(cell(dates[4])).toHaveAccessibleName(/nothing picked/)
  })

  it('locks staff, but not managers, once the month is posted', () => {
    load({ availability: { weekly: {}, varies: true }, published: {} })
    const { unmount } = render(<AvailabilityEditor staffId="p" />)
    expect(cell(dates[0])).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
    unmount()
    render(<AvailabilityEditor staffId="p" isManager />)
    expect(cell(dates[0])).toBeEnabled()
  })
})
