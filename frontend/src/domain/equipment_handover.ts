import type { EntryRow } from '@/data/types'
import {
  guardConfirmHandover,
  guardSettleHandover,
  applyHandoverConfirm,
  applyHandoverSettle,
} from '@/services/equipment-handover'

export const MODULE = 'equipment_handover'
export const ENTITY = '设备交接回执'
export const NAME = '设备交接'
export const OPERATION_TERM = "确认交接"
export const FIELDS = ["登记编号", "设备编号", "原任务编号", "原班次", "接管任务编号", "接班次", "原班占用凭据", "接收负责人", "交接状态", "交接说明", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["登记编号", "设备编号", "原任务编号", "接管任务编号", "原班占用凭据"]
export const STATUS_ORDER = ["待交接", "已交割", "已结清", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"确认交接": "已交割", "结清交接": "已结清", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function guardAction(rows: EntryRow[], index: number, action: string) {
  if (action === '确认交接') return guardConfirmHandover(rows[index])
  if (action === '结清交接') return guardSettleHandover(rows[index])
  if (action === '撤回记录' && rows[index].status !== '待交接') {
    return { ok: false, message: '只有尚未落定的交接才能撤回' }
  }
  return null
}

export function afterAction(row: EntryRow, action: string) {
  if (action === '确认交接') applyHandoverConfirm(row)
  if (action === '结清交接') applyHandoverSettle(row)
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
