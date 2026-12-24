import { ApiError } from './request'

const isObject = (value: unknown): value is Record<string, any> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const toNumber = (value: unknown, fallback = 0) => {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}

export const toInt = (value: unknown, fallback = 0) =>
  Math.trunc(toNumber(value, fallback))

/** The panel answered, but not with what was asked for. */
export const failure = (root: any) =>
  new ApiError(
    root?.message || root?.msg || '服务器返回了无法识别的内容，请稍后再试',
  )

/** The object the answer carries as `data`. */
export const requireObject = (root: any): Record<string, any> => {
  if (!isObject(root?.data)) throw failure(root)
  return root.data
}

export const requireObjects = (root: any): Record<string, any>[] => {
  if (!Array.isArray(root?.data)) throw failure(root)
  return root.data.filter(isObject)
}

export const requireText = (value: unknown): string => {
  if (typeof value !== 'string' || !value) throw failure(null)
  return value
}
