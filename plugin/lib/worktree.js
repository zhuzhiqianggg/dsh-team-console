/**
 * t182：per-task git worktree + 终态清理 + proof 采集。
 *
 * - git 仓库：为每个任务在 `runs/<k>/<runId>/wt/<taskId>` 建 `git worktree`（分支 `tc/<runId>/<taskId>`）；
 * - 非 git：降级为普通目录，`worktreeMode:'none'`（**不谎称 worktree**）；
 * - gc：先存 dirty patch 到 `tasks/<taskId>/proof/dirty.patch`，再 `git worktree remove`；失败记 incident，**绝不 rm projectRoot**；
 * - proof：Host 自己采集（git status/diff + evidence 文件 sha256），只接受 workspace 内路径。
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile, stat, realpath, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { TcError } from './errors.js'

const runGit = (cwd, args) =>
  new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, timeout: 20_000 }, (error, stdout, stderr) => {
      resolve({ ok: error === null, code: error?.code ?? 0, stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), error: error?.message ?? null })
    })
  })

/** 是否 git 仓库（`.git` 存在且 git rev-parse 通过）。 */
export async function isGitRepo(rootPath) {
  if (typeof rootPath !== 'string' || rootPath === '') return false
  const gitDir = await stat(join(rootPath, '.git')).catch(() => null)
  if (gitDir === null) return false
  const check = await runGit(rootPath, ['rev-parse', '--is-inside-work-tree'])
  return check.ok && check.stdout.trim() === 'true'
}

const safeName = (value) => String(value ?? '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'task'

/**
 * 为 run 的若干任务建工作目录。
 * @returns {Promise<{mode:'worktree'|'none', tasks:[{taskId, path, branch, mode}], incidents:string[]}>}
 */
export async function prepareWorktrees({ rootPath, runDir, runId, taskIds = [], logger = () => {} }) {
  const git = await isGitRepo(rootPath)
  const mode = git ? 'worktree' : 'none'
  const tasks = []
  const incidents = []
  for (const taskId of taskIds) {
    const safe = safeName(taskId)
    const path = join(runDir, 'wt', safe)
    const branch = `tc/${safeName(runId)}/${safe}`
    await mkdir(path, { recursive: true })
    if (git) {
      const result = await runGit(rootPath, ['worktree', 'add', '-b', branch, path])
      if (!result.ok) {
        // 分支可能已存在 → 复用
        const retry = await runGit(rootPath, ['worktree', 'add', path, branch])
        if (!retry.ok) {
          incidents.push(`git worktree add 失败（${taskId}）：${retry.stderr || result.stderr}`)
          logger(`[team-console] worktree 创建失败 ${taskId}: ${retry.stderr || result.stderr}`)
        }
      }
    }
    tasks.push({ taskId: String(taskId), path, branch, mode })
  }
  return { mode, tasks, incidents }
}

/** 采集 proof（Host 自采，不信任 agent 自报）。 */
export async function collectProof({ runDir, taskId, workspacePath, startedAt = null, commands = [], evidenceFiles = [] }) {
  const safe = safeName(taskId)
  const proofDir = join(runDir, 'tasks', safe)
  await mkdir(join(proofDir, 'proof'), { recursive: true })
  const changedFiles = []
  let diffStat = ''
  const incidents = []
  if (workspacePath !== null && (await isGitRepo(workspacePath))) {
    const status = await runGit(workspacePath, ['status', '--porcelain'])
    if (status.ok) {
      for (const line of status.stdout.split(/\r?\n/)) {
        const path = line.slice(3).trim()
        if (path !== '') changedFiles.push(path)
      }
    }
    const stat = await runGit(workspacePath, ['diff', '--stat'])
    if (stat.ok) diffStat = stat.stdout.trim()
  } else {
    incidents.push('workspace 不是 git 仓库，changedFiles/diffStat 不可得')
  }
  const evidence = []
  const rootReal = workspacePath === null ? null : await realpath(workspacePath).catch(() => null)
  for (const file of evidenceFiles) {
    const candidate = await realpath(String(file)).catch(() => null)
    if (candidate === null) {
      incidents.push(`evidence 不存在：${file}`)
      continue
    }
    if (rootReal !== null && candidate !== rootReal && !candidate.startsWith(`${rootReal}\\`) && !candidate.startsWith(`${rootReal}/`)) {
      throw new TcError('tc/validation', `evidence 路径逃逸 workspace：${file}`, { file })
    }
    const content = await readFile(candidate).catch(() => null)
    if (content === null) continue
    evidence.push({ path: candidate, sha256: createHash('sha256').update(content).digest('hex'), bytes: content.length })
  }
  const proof = {
    taskId: String(taskId),
    startedAt,
    endedAt: new Date().toISOString(),
    commands,
    changedFiles,
    diffStat,
    evidenceFiles: evidence,
    incidents,
  }
  proof.sha256 = createHash('sha256').update(JSON.stringify({ ...proof, sha256: undefined })).digest('hex')
  await writeFile(join(proofDir, 'proof.json'), `${JSON.stringify(proof, null, 2)}\n`, 'utf8')
  return proof
}

/**
 * 终态清理：dirty patch 存档 → `git worktree remove`。
 * 非 git 目录只标记（返回 marked），**不删除**。
 */
export async function gcWorktrees({ rootPath, runDir, runId, logger = () => {} }) {
  const git = await isGitRepo(rootPath)
  const result = { mode: git ? 'worktree' : 'none', removed: [], marked: [], incidents: [], dirtyPatch: null }
  const rootReal = await realpath(rootPath).catch(() => null)
  if (git && rootReal !== null) {
    const list = await runGit(rootPath, ['worktree', 'list', '--porcelain'])
    const worktrees = []
    let current = null
    for (const line of list.ok ? list.stdout.split(/\r?\n/) : []) {
      if (line.startsWith('worktree ')) {
        current = { path: line.slice('worktree '.length).trim() }
        worktrees.push(current)
      } else if (line.startsWith('branch ') && current !== null) current.branch = line.slice('branch '.length).trim()
    }
    const mine = worktrees.filter((item) => item.path !== rootReal && item.path.includes(join('runs', String(runId)).replace(/\\/g, '/')) || (item.path !== rootReal && item.path.includes(String(runId))))
    for (const worktree of mine) {
      if (worktree.path === rootReal) continue
      const status = await runGit(worktree.path, ['status', '--porcelain'])
      if (status.ok && status.stdout.trim() !== '') {
        const diff = await runGit(worktree.path, ['diff', 'HEAD'])
        // 未跟踪文件不会进 diff → 用 status 兜底，确保 dirty patch 留痕
        const patch = `${status.stdout}${diff.ok ? diff.stdout : ''}`
        const patchDir = join(runDir, 'proof')
        await mkdir(patchDir, { recursive: true })
        const patchFile = join(patchDir, 'dirty.patch')
        await writeFile(patchFile, patch, 'utf8')
        result.dirtyPatch = patchFile
      }
      const removed = await runGit(rootPath, ['worktree', 'remove', '--force', worktree.path])
      if (removed.ok) {
        result.removed.push(worktree.path)
      } else {
        result.incidents.push(`worktree remove 失败：${worktree.path}`)
        logger(`[team-console] worktree remove 失败：${worktree.path} ${removed.stderr}`)
        await rm(worktree.path, { recursive: true, force: true }).catch(() => null)
        result.marked.push(worktree.path)
      }
    }
  } else {
    result.marked.push(join(runDir, 'wt'))
  }
  return result
}
