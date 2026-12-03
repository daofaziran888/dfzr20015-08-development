import type { EntryRow } from '@/data/types'
import { isCalibrationExpired, today } from '@/services/equipment-handover'

export const MODULE = 'equipment'
export const ENTITY = '设备档案'
export const NAME = '设备管理'
export const OPERATION_TERM = "登记设备"
export const FIELDS = ["设备编号", "设备名称", "设备型号", "设备状态", "有效占用任务", "占用班次", "交接状态", "交接回执编号", "重新启用回执编号", "校准到期", "购置日期", "维护周期", "登记编号", "负责人", "生效版本", "备注说明"]
export const REQUIRED_FIELDS = ["设备编号", "设备名称", "设备型号", "购置日期"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记设备": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

/**
 * 设备档案的登记校验：两个班次之间临时调拨采样仪时，设备以「设备编号」
 * 作为业务主键，不允许重复登记成两条档案。
 */
export function guardCreate(values: Record<string, string>, existing: EntryRow[]) {
  const code = values['设备编号']?.trim()
  if (code && existing.some((row) => String(row['设备编号'] ?? '').trim() === code)) {
    return { ok: false, message: `设备编号 ${code} 已经登记，不能在档案里重复建账` }
  }
  return null
}

/** 记录设备在某一日期的校准状态：到期未验收即为停用。 */
export function calibrationState(row: EntryRow, onDate = today()): '正常' | '到期' | '已停用' {
  if (String(row['设备状态'] ?? '') === '停用') return '已停用'
  return isCalibrationExpired(row, onDate) ? '到期' : '正常'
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
