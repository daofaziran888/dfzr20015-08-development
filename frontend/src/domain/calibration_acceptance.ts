import type { EntryRow } from '@/data/types'
import { guardCalibrationPass, guardCalibrationSubmit, applyCalibrationPass } from '@/services/equipment-handover'

export const MODULE = 'calibration_acceptance'
export const ENTITY = '校准验收单'
export const NAME = '校准验收'
export const OPERATION_TERM = "通过验收"
export const FIELDS = ["登记编号", "设备编号", "关联交接收据", "验收人", "验收班次", "验收日期", "校准结果", "新校准到期", "校准说明", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["设备编号", "关联交接收据", "验收人", "新校准到期"]
export const STATUS_ORDER = ["待验收", "已通过", "已驳回", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"通过验收": "已通过", "驳回验收": "已驳回", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function guardCreate(values: Record<string, string>) {
  const acceptance: EntryRow = {
    id: 0,
    status: STATUS_ORDER[0],
    pending: true,
    abnormal: false,
    ...values,
  }
  return guardCalibrationSubmit(acceptance)
}

export function guardAction(rows: EntryRow[], index: number, action: string) {
  if (action === '通过验收') return guardCalibrationPass(rows[index])
  return null
}

export function afterAction(row: EntryRow, action: string) {
  if (action === '通过验收') applyCalibrationPass(row)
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
