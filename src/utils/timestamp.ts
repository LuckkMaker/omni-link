/** 格式化时间戳为 HH:mm:ss.SSS（终端收发时间戳统一格式） */
export function formatTimestamp(date: Date = new Date()): string {
  const p = (n: number, len = 2) => String(n).padStart(len, '0')
  return `${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}.${p(date.getMilliseconds(), 3)}`
}
