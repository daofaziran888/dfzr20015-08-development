/**
 * 设备交接（E7 采样仪跨班调拨）业务规则单元测试
 *
 * 覆盖：实际占用 → 同时到达的交接与在途读数 → 交割落定后唯一负责方
 * → 从原任务回查读数 → 校准到期结清但停用 → 独立验收后重新启用 → 重开手机后状态保持。
 */
import { beforeEach, describe, expect, it } from 'vitest'

import { createEntry, listEntries, resetModule, runAction } from '@/api/local-service'
import { SEED_ROWS } from '@/data/seed'
import { storageKey } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import { guardConfirmHandover } from '@/services/equipment-handover'

function rows(key: string): EntryRow[] {
  return listEntries(key).items
}

function row(key: string, code: string): EntryRow {
  const found = rows(key).find((item) => String(item['登记编号']) === code)
  if (!found) throw new Error(`缺少 ${key} / ${code}`)
  return found
}

function equipmentRow(code: string): EntryRow {
  const found = rows('equipment').find((item) => String(item['设备编号']) === code)
  if (!found) throw new Error(`缺少设备 ${code}`)
  return found
}

function action(key: string, code: string, name: string) {
  return runAction(key, Number(row(key, code).id), name)
}

beforeEach(() => {
  // 等价于清掉 localStorage 后首次打开：重新播种全部模块。
  window.localStorage.removeItem(storageKey())
  Object.keys(SEED_ROWS).forEach((key) => resetModule(key))
})

describe('E7 采样仪跨班调拨', () => {
  it('初始为早班实际占用，交接与在途读数同时到达', () => {
    const equipment = equipmentRow('E7')
    expect(equipment['设备状态']).toBe('占用')
    expect(equipment['有效占用任务']).toBe('TASK-0101')
    expect(equipment['交接状态']).toBe('待交接')

    expect(row('equipment_handover', 'HO-0002').status).toBe('待交接')
    expect(row('instrument_reading', 'READ-0001').status).toBe('在途')
    // 读数仍归属采集时的原任务。
    expect(row('instrument_reading', 'READ-0001')['采集任务编号']).toBe('TASK-0101')
  })

  it('落定前能查到原班占用凭据，晚班任务不能抢先领取 E7', () => {
    expect(String(row('equipment_handover', 'HO-0002')['原班占用凭据'])).toContain('TASK-0101')

    const claim = action('task_assign', 'TASK-0102', '领取任务')
    expect(claim.ok).toBe(false)
    expect(claim.message).toContain('尚未确认')

    // 有效占用仍只属于原任务，唯一负责方不变。
    expect(equipmentRow('E7')['有效占用任务']).toBe('TASK-0101')
    const owners = rows('task_assign').filter(
      (item) => String(item['设备编号']) === 'E7' && String(item['有效占用']) === '是',
    )
    expect(owners.map((item) => item['登记编号'])).toEqual(['TASK-0101'])
  })

  it('在途读数没有接收人时交接不能落定', () => {
    const receipt = row('equipment_handover', 'HO-0002')
    expect(guardConfirmHandover({ ...receipt, 接收负责人: '' })).not.toBeNull()
  })

  it('指定接收人后确认交接，有效占用唯一转给晚班任务', () => {
    expect(action('equipment_handover', 'HO-0002', '确认交接').ok).toBe(true)
    expect(row('equipment_handover', 'HO-0002').status).toBe('已交割')

    const e7 = equipmentRow('E7')
    expect(e7['有效占用任务']).toBe('TASK-0102')
    expect(e7['占用班次']).toBe('晚班')
    expect(e7['交接状态']).toBe('已交割')

    // 同一设备同一时间只有一笔有效现场任务。
    const owners = rows('task_assign').filter(
      (item) => String(item['设备编号']) === 'E7' && String(item['有效占用']) === '是',
    )
    expect(owners.map((item) => item['登记编号'])).toEqual(['TASK-0102'])
    expect(row('task_assign', 'TASK-0101')['有效占用']).toBe('否')
  })

  it('交割后读数仍归属原任务，可从原任务回查且接收人已指定', () => {
    action('equipment_handover', 'HO-0002', '确认交接')
    const reading = row('instrument_reading', 'READ-0001')
    expect(reading['采集任务编号']).toBe('TASK-0101')
    expect(reading['接收负责人']).toBe('李四')
    const fromOriginal = rows('instrument_reading').filter(
      (item) => String(item['采集任务编号']) === 'TASK-0101',
    )
    expect(fromOriginal.map((item) => item['登记编号'])).toContain('READ-0001')
  })

  it('接管任务领取 E7 必须在交接落定后，重复领取会被拒绝', () => {
    expect(action('task_assign', 'TASK-0102', '领取任务').ok).toBe(false)
    expect(action('equipment_handover', 'HO-0002', '确认交接').ok).toBe(true)
    expect(action('task_assign', 'TASK-0102', '领取任务').ok).toBe(true)
    expect(equipmentRow('E7')['有效占用任务']).toBe('TASK-0102')

    const repeat = action('task_assign', 'TASK-0101', '领取任务')
    expect(repeat.ok).toBe(false)
    expect(repeat.message).toContain('有效占用')
  })

  it('交接结清需要最后那笔在途读数已有人负责接收', () => {
    action('equipment_handover', 'HO-0002', '确认交接')
    expect(action('equipment_handover', 'HO-0002', '结清交接').ok).toBe(true)
    expect(row('equipment_handover', 'HO-0002').status).toBe('已结清')
    expect(equipmentRow('E7')['交接状态']).toBe('已结清')

    // 设备仍由晚班有效占用；原班占用凭据仍可从已结清回执回查。
    expect(equipmentRow('E7')['有效占用任务']).toBe('TASK-0102')
    expect(String(row('equipment_handover', 'HO-0002')['原班占用凭据'])).toContain('TASK-0101')
  })

  it('E-09 校准到期：交接结清但设备保持停用，独立验收通过后才重新启用', () => {
    expect(equipmentRow('E-09')['设备状态']).toBe('停用')
    expect(row('equipment_handover', 'HO-0003').status).toBe('已结清')
    expect(action('task_assign', 'TASK-0104', '领取任务').ok).toBe(false)

    // 未关联交接收据的验收单不能登记。
    const bad = createEntry('calibration_acceptance', {
      登记编号: 'ACC-0002', 设备编号: 'E-09', 关联交接收据: 'HO-9999',
      验收人: '王五', 新校准到期: '2027-11-30',
    })
    expect(bad.ok).toBe(false)

    expect(action('calibration_acceptance', 'ACC-0001', '通过验收').ok).toBe(true)
    expect(equipmentRow('E-09')['设备状态']).toBe('占用')
    expect(equipmentRow('E-09')['重新启用回执编号']).toBe('ACC-0001')
    expect(equipmentRow('E-09')['交接回执编号']).toBe('HO-0003')

    expect(action('task_assign', 'TASK-0104', '领取任务').ok).toBe(true)
  })

  it('别的交接不能替 E-09 提交验收', () => {
    const foreign = createEntry('calibration_acceptance', {
      登记编号: 'ACC-0002', 设备编号: 'E-09', 关联交接收据: 'HO-0002',
      验收人: '王五', 新校准到期: '2027-11-30',
    })
    expect(foreign.ok).toBe(false)
  })
})

describe('仪表读数与重开手机', () => {
  it('在途读数未指定接收人时不能确认接收，交接指定后才能在原任务上接收', () => {
    const reading = row('instrument_reading', 'READ-0001')
    expect(reading.status).toBe('在途')
    expect(reading['采集任务编号']).toBe('TASK-0101')
    expect(action('instrument_reading', 'READ-0001', '确认接收').ok).toBe(false)

    // 交接落定时把最后那笔在途读数交给接班负责人。
    expect(action('equipment_handover', 'HO-0002', '确认交接').ok).toBe(true)
    expect(action('instrument_reading', 'READ-0001', '确认接收').ok).toBe(true)
    // 接收后结果仍然挂在原任务上。
    expect(row('instrument_reading', 'READ-0001')['采集任务编号']).toBe('TASK-0101')
    expect(row('instrument_reading', 'READ-0001').status).toBe('已接收')
  })

  it('重开手机后唯一负责方与读数来源仍从持久化数据回查', () => {
    action('equipment_handover', 'HO-0002', '确认交接')
    expect(action('equipment_handover', 'HO-0002', '结清交接').ok).toBe(true)

    const parsed = JSON.parse(window.localStorage.getItem(storageKey()) as string) as Record<string, EntryRow[]>
    const e7 = parsed.equipment.find((item) => item['设备编号'] === 'E7')
    expect(e7?.['有效占用任务']).toBe('TASK-0102')

    const reading = parsed.instrument_reading.find((item) => item['登记编号'] === 'READ-0001')
    expect(reading?.['采集任务编号']).toBe('TASK-0101')
    expect(reading?.['接收负责人']).toBe('李四')

    const owners = parsed.task_assign.filter(
      (item) => String(item['设备编号']) === 'E7' && String(item['有效占用']) === '是',
    )
    expect(owners.map((item) => item['登记编号'])).toEqual(['TASK-0102'])

    // 交接收据与重新启用回执分别可回查。
    expect(parsed.equipment_handover.find((item) => item['登记编号'] === 'HO-0002')).toBeTruthy()
    expect(parsed.calibration_acceptance.find((item) => item['登记编号'] === 'ACC-0001')).toBeTruthy()
  })
})
