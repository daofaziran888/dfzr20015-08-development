import type { EntryRow } from '@/data/types'
import {
  guardReadingDeliver,
  guardReadingReceive,
  syncReadingStatus,
} from '@/services/equipment-handover'

export const MODULE = 'instrument_reading'
export const ENTITY = '仪表读数'
export const NAME = '仪表读数'
export const OPERATION_TERM = "记录读数"
export const FIELDS = ["登记编号", "设备编号", "采集任务编号", "采集人", "读数数值", "采集时间", "接收负责人", "送达状态", "读数说明", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["设备编号", "采集任务编号", "读数数值", "采集时间"]
export const STATUS_ORDER = ["采集中", "在途", "已接收", "已作废"]
export const ACTION_RULES: Record<string, string> = {"送达读数": "在途", "确认接收": "已接收", "作废读数": "已作废"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function guardAction(rows: EntryRow[], index: number, action: string) {
  if (action === '送达读数') return guardReadingDeliver(rows[index])
  if (action === '确认接收') return guardReadingReceive(rows[index])
  return null
}

export function afterAction(row: EntryRow, action: string) {
  if (action === '送达读数') syncReadingStatus(row)
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
