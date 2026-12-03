/**
 * 设备交接业务编排。
 *
 * 采样仪在两个班之间临时调拨时，设备管理、任务派发、仪表读数与校准验收
 * 需要围绕同一份交接收据协同：
 * - 交接未落定前，原任务仍是设备的有效占用方；
 * - 确认交接才把有效占用转给接班任务，同一台设备同时只允许一笔有效占用；
 * - 已采集读数始终归属采集时的任务，交接只改变接收负责人；
 * - 校准到期时交接仍可结清，但设备保持停用，直至新班提交独立的校准验收。
 */
import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

export const EQUIPMENT = 'equipment'
export const TASK = 'task_assign'
export const HANDOVER = 'equipment_handover'
export const CALIBRATION = 'calibration_acceptance'
export const READING = 'instrument_reading'

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

function findEquipment(rows: EntryRow[], code: string): EntryRow | undefined {
  return rows.find(
    (row) => text(row['设备编号']) === code || text(row['登记编号']) === code,
  )
}

function findTask(rows: EntryRow[], code: string): EntryRow | undefined {
  return rows.find((row) => text(row['登记编号']) === code)
}

function findReceipt(rows: EntryRow[], code: string): EntryRow | undefined {
  return rows.find((row) => text(row['登记编号']) === code)
}

function equipmentFor(code: string): EntryRow | undefined {
  return findEquipment(listRows(EQUIPMENT), code)
}

function taskFor(code: string): EntryRow | undefined {
  return findTask(listRows(TASK), code)
}

function receiptFor(code: string): EntryRow | undefined {
  return findReceipt(listRows(HANDOVER), code)
}

export function receiptForTask(task: EntryRow): EntryRow | undefined {
  const code = text(task['交接回执'])
  if (!code) return undefined
  return receiptFor(code)
}

export function isCalibrationExpired(equipment: EntryRow, onDate = today()): boolean {
  const due = text(equipment['校准到期'])
  if (!due) return false
  // 日期统一按 YYYY-MM-DD 比较；当天到期视为仍在有效期内。
  return due < onDate
}

export function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function updateRows(module: string, updater: (rows: EntryRow[]) => boolean): void {
  const rows = listRows(module).map((row) => ({ ...row }))
  if (updater(rows)) {
    saveRows(module, rows)
  }
}

function readReceiver(equipmentCode: string, taskCode: string): EntryRow[] {  return listRows(READING).filter(
    (row) =>
      text(row['设备编号']) === equipmentCode &&
      text(row['采集任务编号']) === taskCode,
  )
}

/** 该设备当前仍处于在途、且尚未指定接收人的读数。 */
function unassignedInflight(equipmentCode: string, taskCode: string): EntryRow[] {
  return readReceiver(equipmentCode, taskCode).filter(
    (row) =>
      (text(row.status) === '在途' || text(row['送达状态']) === '在途') &&
      !text(row['接收负责人']),
  )
}

/**
 * 确认交接前的校验：原班占用凭据、接管任务、唯一有效占用、在途读数接收人。
 * 校准到期不会阻止交接落定（但设备会被置为停用）。
 */
export function guardConfirmHandover(receipt: EntryRow): ActionResult | null {
  if (text(receipt.status) !== '待交接') {
    return { ok: false, message: '只有待交接的回执才能确认交接' }
  }
  const code = text(receipt['设备编号'])
  const originalCode = text(receipt['原任务编号'])
  const successorCode = text(receipt['接管任务编号'])
  if (!code || !originalCode || !successorCode) {
    return { ok: false, message: '交接收据缺少设备编号、原任务或接管任务' }
  }
  const equipment = equipmentFor(code)
  if (!equipment) {
    return { ok: false, message: `设备管理中没有设备 ${code} 的档案` }
  }
  const original = taskFor(originalCode)
  if (!original) {
    return { ok: false, message: `找不到原班占用的任务 ${originalCode}` }
  }
  const successor = taskFor(successorCode)
  if (!successor) {
    return { ok: false, message: `找不到接班任务 ${successorCode}` }
  }
  if (text(successor.status) === '已撤回') {
    return { ok: false, message: `接班任务 ${successorCode} 已撤回，不能接管设备` }
  }
  const successorEquipment = text(successor['设备编号'])
  if (successorEquipment && successorEquipment !== code) {
    return {
      ok: false,
      message: `接班任务 ${successorCode} 绑定的是设备 ${successorEquipment}，与交接设备 ${code} 不一致`,
    }
  }
  const successorReceipt = text(successor['交接回执'])
  if (successorReceipt && successorReceipt !== text(receipt['登记编号'])) {
    return {
      ok: false,
      message: `接班任务 ${successorCode} 关联的交接收据不是 ${text(receipt['登记编号'])}`,
    }
  }

  // 设备当前的有效占用只能来自原任务，或已经指向本合同（重复确认）。
  const occupiedBy = text(equipment['有效占用任务'])
  if (occupiedBy && occupiedBy !== originalCode && occupiedBy !== successorCode) {
    return {
      ok: false,
      message: `设备 ${code} 正被任务 ${occupiedBy} 有效占用，不能同时转给 ${successorCode}`,
    }
  }

  // 同一台设备同一时间只允许一笔有效现场任务。
  const otherValid = listRows(TASK).find(
    (row) =>
      text(row['设备编号']) === code &&
      text(row['有效占用']) === '是' &&
      text(row.status) === '已确认' &&
      text(row['登记编号']) !== originalCode &&
      text(row['登记编号']) !== successorCode,
  )
  if (otherValid) {
    return {
      ok: false,
      message: `设备 ${code} 已被任务 ${text(otherValid['登记编号'])} 有效占用`,
    }
  }

  // 交割落定前，必须能找到原班占用的凭据；在途读数必须有人接收。
  if (!text(receipt['原班占用凭据'])) {
    return { ok: false, message: '交接收据缺少原班占用凭据，无法确认交割' }
  }
  const pending = unassignedInflight(code, originalCode)
  if (pending.length && !text(receipt['接收负责人'])) {
    return {
      ok: false,
      message: `仍有 ${pending.length} 笔在途读数未指定接收负责人，交接不能落定`,
    }
  }
  return null
}

/**
 * 落定交接：把有效占用从原任务原子地转给接班任务，并把在途读数交给接收人。
 * 若校准到期，设备保持停用。
 */
export function applyHandoverConfirm(receipt: EntryRow): void {
  const code = text(receipt['设备编号'])
  const originalCode = text(receipt['原任务编号'])
  const successorCode = text(receipt['接管任务编号'])
  const receiver = text(receipt['接收负责人'])
  const equipment = equipmentFor(code)
  const successor = taskFor(successorCode)
  const expired = equipment ? isCalibrationExpired(equipment) : false

  updateRows(EQUIPMENT, (rows) => {
    const target = findEquipment(rows, code)
    if (!target) return false
    target['设备状态'] = expired ? '停用' : '占用'
    target['有效占用任务'] = successorCode
    target['占用班次'] = text(successor?.['班次'])
    target['交接状态'] = '已交割'
    target['交接回执编号'] = text(receipt['登记编号'])
    return true
  })

  updateRows(TASK, (rows) => {
    let changed = false
    for (const row of rows) {
      if (text(row['设备编号']) !== code) continue
      if (text(row['有效占用']) === '是') {
        row['有效占用'] = '否'
        changed = true
      }
      const rowCode = text(row['登记编号'])
      if (rowCode === originalCode) {
        row['交接状态'] = '已交割'
        changed = true
      }
      if (rowCode === successorCode) {
        if (!text(row['设备编号'])) row['设备编号'] = code
        row['有效占用'] = '是'
        row['交接状态'] = '已交割'
        changed = true
      }
    }
    return changed
  })

  if (receiver) {
    updateRows(READING, (rows) => {
      let changed = false
      for (const row of rows) {
        if (
          text(row['设备编号']) === code &&
          text(row['采集任务编号']) === originalCode &&
          (text(row.status) === '在途' || text(row['送达状态']) === '在途')
        ) {
          // 读数仍归属采集时的原任务，只补充接收人。
          if (!text(row['接收负责人'])) {
            row['接收负责人'] = receiver
            changed = true
          }
        }
      }
      return changed
    })
  }
}

/** 结清前的校验：最后那笔在途读数必须已经有人负责接收。 */
export function guardSettleHandover(receipt: EntryRow): ActionResult | null {
  if (text(receipt.status) !== '已交割') {
    return { ok: false, message: '只有已交割的回执才能结清交接' }
  }
  const code = text(receipt['设备编号'])
  const originalCode = text(receipt['原任务编号'])
  const pending = unassignedInflight(code, originalCode)
  if (pending.length) {
    return {
      ok: false,
      message: `仍有 ${pending.length} 笔在途读数没有接收负责人，不能结清交接`,
    }
  }
  return null
}

/** 结清交接：交接收据与设备占用凭据都进入已结清，设备状态保持不变。 */
export function applyHandoverSettle(receipt: EntryRow): void {
  const code = text(receipt['设备编号'])
  const receiptCode = text(receipt['登记编号'])
  const originalCode = text(receipt['原任务编号'])
  const successorCode = text(receipt['接管任务编号'])

  updateRows(EQUIPMENT, (rows) => {
    const target = findEquipment(rows, code)
    if (!target) return false
    if (text(target['交接回执编号']) !== receiptCode) return false
    target['交接状态'] = '已结清'
    return true
  })

  updateRows(TASK, (rows) => {
    let changed = false
    for (const row of rows) {
      const rowCode = text(row['登记编号'])
      if (rowCode !== originalCode && rowCode !== successorCode) continue
      if (text(row['交接回执']) === receiptCode || rowCode === successorCode) {
        row['交接状态'] = '已结清'
        changed = true
      }
    }
    return changed
  })
}

/**
 * 领取任务前的校验：交接必须已经落定，设备不能被停用，也不能被其他任务有效占用。
 */
export function guardClaimTask(task: EntryRow): ActionResult | null {
  const taskCode = text(task['登记编号'])
  const code = text(task['设备编号'])
  if (text(task.status) === '已撤回') {
    return { ok: false, message: `任务 ${taskCode} 已撤回，不能领取` }
  }
  if (!code) {
    return null
  }
  const receipt = receiptForTask(task)
  if (!receipt) {
    return {
      ok: false,
      message: `任务 ${taskCode} 尚未关联设备交接回执，不能领取设备 ${code}`,
    }
  }
  if (!['已交割', '已结清'].includes(text(receipt.status))) {
    return {
      ok: false,
      message: `设备交接回执 ${text(receipt['登记编号'])} 尚未确认，任务 ${taskCode} 暂时不能领取设备`,
    }
  }
  const equipment = equipmentFor(code)
  if (!equipment) {
    return { ok: false, message: `设备管理中没有设备 ${code} 的档案` }
  }
  if (text(equipment['设备状态']) === '停用') {
    return {
      ok: false,
      message: `设备 ${code} 因校准到期保持停用，需新班先提交校准验收并重新启用`,
    }
  }
  const occupiedBy = text(equipment['有效占用任务'])
  if (occupiedBy && occupiedBy !== taskCode) {
    return {
      ok: false,
      message: `设备 ${code} 正被任务 ${occupiedBy} 有效占用，任务 ${taskCode} 不能重复领取`,
    }
  }
  const receiptSuccessor = text(receipt['接管任务编号'])
  if (receiptSuccessor && receiptSuccessor !== taskCode) {
    return {
      ok: false,
      message: `交接回执 ${text(receipt['登记编号'])} 的接管任务是 ${receiptSuccessor}，与当前任务不一致`,
    }
  }
  if (text(receipt['设备编号']) !== code) {
    return {
      ok: false,
      message: `交接回执关联的设备 ${text(receipt['设备编号'])} 与任务设备 ${code} 不一致`,
    }
  }
  return null
}

/** 领取任务：在设备上登记唯一有效占用，并同步任务侧凭据。 */
export function applyTaskClaim(task: EntryRow): void {
  const taskCode = text(task['登记编号'])
  const code = text(task['设备编号'])
  if (!code) return
  const receipt = receiptForTask(task)

  updateRows(EQUIPMENT, (rows) => {
    const target = findEquipment(rows, code)
    if (!target) return false
    if (text(target['设备状态']) === '停用') return false
    target['设备状态'] = '占用'
    target['有效占用任务'] = taskCode
    target['占用班次'] = text(task['班次'])
    target['交接状态'] = text(receipt?.status) || text(target['交接状态'])
    if (receipt) target['交接回执编号'] = text(receipt['登记编号'])
    return true
  })

  updateRows(TASK, (rows) => {
    let changed = false
    for (const row of rows) {
      if (text(row['设备编号']) !== code) continue
      const mine = text(row['登记编号']) === taskCode
      if (mine) {
        row['有效占用'] = '是'
        row['交接状态'] = text(receipt?.status) || text(row['交接状态'])
        changed = true
      } else if (text(row['有效占用']) === '是') {
        row['有效占用'] = '否'
        changed = true
      }
    }
    return changed
  })
}

/** 提交校准验收前的校验：交接必须已经落定。 */
export function guardCalibrationSubmit(acceptance: EntryRow): ActionResult | null {
  const code = text(acceptance['设备编号'])
  if (!code) {
    return { ok: false, message: '校准验收缺少设备编号' }
  }
  if (!equipmentFor(code)) {
    return { ok: false, message: `设备管理中没有设备 ${code} 的档案` }
  }
  const receiptCode = text(acceptance['关联交接收据'])
  if (!receiptCode) {
    return { ok: false, message: '校准验收必须关联设备交接回执' }
  }
  const receipt = receiptFor(receiptCode)
  if (!receipt) {
    return { ok: false, message: `找不到关联的交接收据 ${receiptCode}` }
  }
  if (text(receipt['设备编号']) !== code) {
    return { ok: false, message: '校准验收与交接回执的设备编号不一致' }
  }
  if (!['已交割', '已结清'].includes(text(receipt.status))) {
    return {
      ok: false,
      message: `交接收据 ${receiptCode} 尚未落定，不能提交校准验收`,
    }
  }
  return null
}

/** 通过验收前的校验：确认这是一份与交接关联、由接班方提交的独立验收。 */
export function guardCalibrationPass(acceptance: EntryRow): ActionResult | null {
  if (text(acceptance.status) !== '待验收') {
    return { ok: false, message: '只有待验收的校准验收单才能通过' }
  }
  const code = text(acceptance['设备编号'])
  const equipment = equipmentFor(code)
  if (!equipment) {
    return { ok: false, message: `设备管理中没有设备 ${code} 的档案` }
  }
  const receiptCode = text(acceptance['关联交接收据'])
  const receipt = receiptFor(receiptCode)
  if (!receipt) {
    return { ok: false, message: `找不到关联的交接收据 ${receiptCode}` }
  }
  if (!['已交割', '已结清'].includes(text(receipt.status))) {
    return {
      ok: false,
      message: `交接收据 ${receiptCode} 尚未结清，设备不能重新启用`,
    }
  }
  if (text(equipment['交接回执编号']) !== receiptCode) {
    return {
      ok: false,
      message: `设备 ${code} 当前的交接回执不是 ${receiptCode}，不能用其他交接的验收单启用`,
    }
  }
  if (!text(acceptance['验收人'])) {
    return { ok: false, message: '校准验收缺少验收人' }
  }
  const newDue = text(acceptance['新校准到期'])
  if (!newDue) {
    return { ok: false, message: '校准验收缺少新的校准到期日，不能重新启用设备' }
  }
  if (newDue < today()) {
    return { ok: false, message: `新的校准到期日 ${newDue} 已经过期，不能重新启用设备` }
  }
  return null
}

/** 验收通过：记录独立的重新启用回执，并按占用情况恢复设备状态。 */
export function applyCalibrationPass(acceptance: EntryRow): void {
  const code = text(acceptance['设备编号'])
  const acceptanceCode = text(acceptance['登记编号'])
  const newDue = text(acceptance['新校准到期'])
  updateRows(EQUIPMENT, (rows) => {
    const target = findEquipment(rows, code)
    if (!target) return false
    target['设备状态'] = text(target['有效占用任务']) ? '占用' : '空闲'
    target['校准到期'] = newDue || text(acceptance['验收日期'])
    target['重新启用回执编号'] = acceptanceCode
    return true
  })
  updateRows(CALIBRATION, (rows) => {
    const target = findReceipt(rows, acceptanceCode)
    if (!target) return false
    target['校准结果'] = text(target['校准结果']) || '验收通过'
    return true
  })
}

/** 读数状态与业务字段「送达状态」保持一致。 */
export function syncReadingStatus(reading: EntryRow): void {
  const code = text(reading['登记编号'])
  updateRows(READING, (rows) => {
    const target = findReceipt(rows, code)
    if (!target) return false
    target['送达状态'] = text(reading.status)
    return true
  })
}

/** 送达前的校验：读数必须仍处于采集中，并保持采集任务归属。 */
export function guardReadingDeliver(reading: EntryRow): ActionResult | null {
  if (text(reading.status) !== '采集中') {
    return { ok: false, message: '只有采集中状态的读数才能送达' }
  }
  if (!text(reading['采集任务编号'])) {
    return { ok: false, message: '读数缺少采集任务编号，不能脱离原任务送达' }
  }
  return null
}

/** 接收前的校验：在途读数必须指定接收负责人。 */
export function guardReadingReceive(reading: EntryRow): ActionResult | null {
  if (text(reading.status) !== '在途') {
    return { ok: false, message: '只有已送达的在途读数才能确认接收' }
  }
  if (!text(reading['接收负责人'])) {
    return { ok: false, message: '在途读数尚未指定接收负责人，不能确认接收' }
  }
  return null
}

/** 送达读数：保持采集任务归属，未指定接收人时由采集任务的执行人员兜底。 */
export function applyReadingDeliver(reading: EntryRow): void {
  const code = text(reading['登记编号'])
  const taskCode = text(reading['采集任务编号'])
  const task = taskFor(taskCode)
  updateRows(READING, (rows) => {
    const target = findReceipt(rows, code)
    if (!target) return false
    target['送达状态'] = '在途'
    if (!text(target['接收负责人']) && task) {
      target['接收负责人'] = text(task['执行人员'])
    }
    return true
  })
}
