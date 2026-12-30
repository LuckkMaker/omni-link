import { api } from './api'
import { espRequest } from './esp'

export type CommanderKind = 'arm' | 'esp'

/** Commander 命令执行结果 */
export interface CommandResult {
  success: boolean
  output: string
  error: string | null
  command: string
}

/** 命令示例（带中文说明） */
export interface CommandExample {
  cmd: string
  desc: string
}

/** Commander 命令帮助信息 */
export interface CommandInfo {
  name: string
  aliases: string[]
  category: string
  usage: string
  help: string
  extra_help: string
  requires_connection: boolean
  examples: CommandExample[]
}

/** 执行一条 Commander 命令（ARM 复用 pyOCD，ESP 复用 esp 后端 Commander 适配层） */
export async function execCommand(
  uid: string,
  command: string,
  kind: CommanderKind = 'arm'
): Promise<CommandResult> {
  if (kind === 'esp') {
    return espRequest<CommandResult>(
      'post',
      `/api/esp/${encodeURIComponent(uid)}/commander/exec`,
      { command },
      { timeout: 0 }
    )
  }
  const client = await api()
  const { data } = await client.post(
    `/api/probes/${uid}/commander/exec`,
    { command },
    { timeout: 0 }
  )
  return data as CommandResult
}

/** 获取探针可用的所有命令及帮助 */
export async function listCommands(
  uid: string,
  kind: CommanderKind = 'arm'
): Promise<CommandInfo[]> {
  if (kind === 'esp') {
    const data = await espRequest<{ commands: CommandInfo[] }>(
      'get',
      `/api/esp/${encodeURIComponent(uid)}/commander/commands`
    )
    return data.commands
  }
  const client = await api()
  const { data } = await client.get(`/api/probes/${uid}/commander/commands`)
  return data.commands as CommandInfo[]
}

/** 获取所有命令（不依赖探针连接） */
export async function listAllCommands(kind: CommanderKind = 'arm'): Promise<CommandInfo[]> {
  if (kind === 'esp') {
    const data = await espRequest<{ commands: CommandInfo[] }>('get', '/api/esp/commander/commands')
    return data.commands
  }
  const client = await api()
  const { data } = await client.get(`/api/commander/commands`)
  return data.commands as CommandInfo[]
}

/** 重置探针的命令上下文（目标切换后调用） */
export async function resetContext(uid: string): Promise<void> {
  const client = await api()
  await client.post(`/api/probes/${uid}/commander/reset`)
}

/** 取消探针上正在执行的命令（Ctrl+C 中断） */
export async function cancelCommand(uid: string): Promise<void> {
  const client = await api()
  await client.post(`/api/probes/${uid}/commander/cancel`)
}
