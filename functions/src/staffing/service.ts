import {
  approveShiftRequest, declineShiftRequest, keepOnShift, recordCallOut, undoCallOut,
} from './actions'
import { systemClock, type Clock } from './clock'
import { ActionError } from './errors'
import { assignToShift, removeFromShift, swapShifts } from './fill'
import { createMailProvider, notifyOpenShift, notifyStaff, type MailProvider } from './notify'
import {
  getAvailability, getSchedule, listAudit, listCallOuts, listShiftRequests, listStaff, suggestCoverage,
} from './queries'
import type { Store } from './store'

export interface ToolSuccess {
  ok: true
  data: unknown
}
export interface ToolFailure {
  ok: false
  message: string
}
export type ToolResult = ToolSuccess | ToolFailure

export interface StaffingService {
  listStaff(args: Record<string, unknown>): Promise<ToolResult>
  getSchedule(args: Record<string, unknown>): Promise<ToolResult>
  listShiftRequests(args: Record<string, unknown>): Promise<ToolResult>
  listCallOuts(args: Record<string, unknown>): Promise<ToolResult>
  getAvailability(args: Record<string, unknown>): Promise<ToolResult>
  suggestCoverage(args: Record<string, unknown>): Promise<ToolResult>
  listAudit(args: Record<string, unknown>): Promise<ToolResult>
  approveShiftRequest(args: Record<string, unknown>): Promise<ToolResult>
  declineShiftRequest(args: Record<string, unknown>): Promise<ToolResult>
  recordCallOut(args: Record<string, unknown>): Promise<ToolResult>
  keepOnShift(args: Record<string, unknown>): Promise<ToolResult>
  undoCallOut(args: Record<string, unknown>): Promise<ToolResult>
  assignToShift(args: Record<string, unknown>): Promise<ToolResult>
  removeFromShift(args: Record<string, unknown>): Promise<ToolResult>
  swapShifts(args: Record<string, unknown>): Promise<ToolResult>
  notifyOpenShift(args: Record<string, unknown>): Promise<ToolResult>
  notifyStaff(args: Record<string, unknown>): Promise<ToolResult>
}

function wrap(fn: (args: Record<string, unknown>) => Promise<unknown>) {
  return async (args: Record<string, unknown>): Promise<ToolResult> => {
    try {
      return { ok: true, data: await fn(args ?? {}) }
    } catch (err) {
      if (err instanceof ActionError) return { ok: false, message: err.message }
      throw err
    }
  }
}

export function createStaffingService(store: Store, clock: Clock = systemClock(), mail: MailProvider = createMailProvider()): StaffingService {
  return {
    listStaff: wrap((args) => listStaff(store, args)),
    getSchedule: wrap((args) => getSchedule(store, args, clock)),
    listShiftRequests: wrap((args) => listShiftRequests(store, args, clock)),
    listCallOuts: wrap((args) => listCallOuts(store, args, clock)),
    getAvailability: wrap((args) => getAvailability(store, args, clock)),
    suggestCoverage: wrap((args) => suggestCoverage(store, args, clock)),
    listAudit: wrap((args) => listAudit(store, args)),
    approveShiftRequest: wrap((args) => approveShiftRequest(store, args)),
    declineShiftRequest: wrap((args) => declineShiftRequest(store, args)),
    recordCallOut: wrap((args) => recordCallOut(store, args, clock)),
    keepOnShift: wrap((args) => keepOnShift(store, args)),
    undoCallOut: wrap((args) => undoCallOut(store, args)),
    assignToShift: wrap((args) => assignToShift(store, args)),
    removeFromShift: wrap((args) => removeFromShift(store, args)),
    swapShifts: wrap((args) => swapShifts(store, args)),
    notifyOpenShift: wrap((args) => notifyOpenShift(store, args, clock, mail)),
    notifyStaff: wrap((args) => notifyStaff(store, args, mail)),
  }
}

export function unconfiguredStaffingService(message: string): StaffingService {
  const fail = async (): Promise<ToolResult> => ({ ok: false, message })
  return {
    listStaff: fail,
    getSchedule: fail,
    listShiftRequests: fail,
    listCallOuts: fail,
    getAvailability: fail,
    suggestCoverage: fail,
    listAudit: fail,
    approveShiftRequest: fail,
    declineShiftRequest: fail,
    recordCallOut: fail,
    keepOnShift: fail,
    undoCallOut: fail,
    assignToShift: fail,
    removeFromShift: fail,
    swapShifts: fail,
    notifyOpenShift: fail,
    notifyStaff: fail,
  }
}
