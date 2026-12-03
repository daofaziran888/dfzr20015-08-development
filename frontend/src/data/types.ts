/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
  /** 查询栏展示的字段，缺省取 fields 前 3 个。 */
  filterFields?: string[]
  /** 登记表单必填字段，缺省取 fields 前 3 个。 */
  requiredFields?: string[]
  /** 与该模块相关、需要分别回查的模块。 */
  relatedModules?: { label: string; key: string }[]
  /** 不改变当前状态、只做业务校验/落账的动作。 */
  keepStatusActions?: string[]
  /** 视为已处理完成的状态，缺省为「已确认」和最后一个状态。 */
  doneStatuses?: string[]
}

/** 领域模块的可选动作前后钩子。 */
export type DomainHooks = {
  guardCreate?: (values: Record<string, string>, rows: EntryRow[]) => ActionResult | null
  guardAction?: (rows: EntryRow[], index: number, action: string) => ActionResult | null
  afterAction?: (row: EntryRow, action: string) => void
}

/** 每个领域模块至少提供校验、动作映射，并按需实现钩子。 */
export type DomainModule = DomainHooks & {
  validate: (values: Record<string, string>) => string[]
  actionTarget: (action: string) => string | undefined
  domainSnapshot: (rows: EntryRow[]) => Record<string, unknown>
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
