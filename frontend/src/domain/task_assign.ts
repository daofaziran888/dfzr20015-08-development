import type { EntryRow } from '@/data/types'
import { applyTaskClaim, guardClaimTask } from '@/services/equipment-handover'

export const MODULE = 'task_assign'
export const ENTITY = '巡检任务'
export const NAME = '任务派发'
export const OPERATION_TERM = "领取任务"
export const FIELDS = ["登记编号", "任务内容", "执行人员", "班次", "截止日期", "完成状态", "设备编号", "交接回执", "交接状态", "有效占用", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["登记编号", "任务内容", "执行人员", "截止日期"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"领取任务": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 领取任务前先读取关联的交接收据：只有交接状态落定、设备未被停用或
 * 其他任务占用时，现场任务才能领取设备。
 */
export function guardAction(rows: EntryRow[], index: number, action: string) {
  if (action === '领取任务') return guardClaimTask(rows[index])
  return null
}

export function afterAction(row: EntryRow, action: string) {
  if (action === '领取任务') applyTaskClaim(row)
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
