import { Plugin } from "@opencode/plugin"
import { execFile, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, realpathSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

// OpenCode 宿主闸门：把 tool.execute.before/after 转成 agentqa_test 的 qa_gate.py。
// 判定逻辑只有一份（Agent本体/gate/core.py + hooks/*.py），本文件只做事件翻译。
// 实测：before 抛错即中止该次工具调用，错误文本会回给模型。
const GATED_TOOLS = new Set(["write", "edit", "patch", "multiedit"])

function findGate(): string | null {
  try {
    let dir = dirname(realpathSync(fileURLToPath(import.meta.url)))
    for (let i = 0; i < 5; i++) {
      const p = join(dir, "tools", "qa_gate.py")
      if (existsSync(p)) return p
      dir = resolve(dir, "..")
    }
  } catch {}
  return null
}

const GATE = findGate()
const HOOKS = GATE ? resolve(dirname(GATE), "..", "hooks") : null
const PY = process.env.AGENTQA_PYTHON || "python"
let CURRENT_SID = "" // 当前回合会话 id：gate 子进程靠它认出「本会话、本回合」

// 计时底账：直接调既有 hook 脚本，格式/加锁/滚动逻辑不复写
function runHook(script: string, payload: any): void {
  if (!HOOKS) return
  try {
    const child = spawn(PY, ["-X", "utf8", join(HOOKS, script)], {
      stdio: ["pipe", "ignore", "ignore"],
      windowsHide: true,
    })
    child.on("error", () => {})
    child.stdin.end(JSON.stringify(payload))
  } catch {}
}

function sidOf(event: any): string {
  return String(
    event?.sessionID ?? event?.session?.id ?? event?.properties?.sessionID ?? event?.data?.sessionID ?? "",
  )
}

// 事件流是多实例广播（同一 evt id 会到达每个插件实例）：用标记文件保证一条事件只落一行账。
// shortcut: 标记文件不清理，交给系统 tmp 周期清理
function firstOf(key: string): boolean {
  try {
    writeFileSync(
      join(tmpdir(), "agentqa-once-" + createHash("sha1").update(key).digest("hex").slice(0, 16)),
      "",
      { flag: "wx" },
    )
    return true
  } catch {
    return false
  }
}

function pathsOf(input: any): string[] {
  const out: string[] = []
  const push = (v: any) => {
    if (typeof v === "string" && v) out.push(v)
    else if (v && typeof v.path === "string") out.push(v.path)
  }
  push(input?.path)
  push(input?.filePath)
  push(input?.file)
  if (Array.isArray(input?.files)) input.files.forEach(push)
  return out
}

function run(stage: string, files: string[]): Promise<{ code: number; out: string }> {
  const env = CURRENT_SID ? { ...process.env, OPENCODE_SESSION_ID: CURRENT_SID } : process.env
  return new Promise((res) => {
    execFile(
      PY,
      ["-X", "utf8", GATE as string, "check", "--stage", stage, "--json", "--files", ...files],
      { timeout: 20000, windowsHide: true, env },
      (err, stdout) => {
        const code = err ? (typeof (err as any).code === "number" ? (err as any).code : -1) : 0
        res({ code, out: String(stdout || "") })
      },
    )
  })
}

function findings(out: string): any[] {
  try {
    const d = JSON.parse(out)
    return Array.isArray(d.findings) ? d.findings : []
  } catch {
    return []
  }
}

// 项目记忆目录 = <ZCODE_HOME 等价>/cli/memories/projects/<basename>-<sha256(小写路径)[:16]>/memory
// （命名规则见记忆条目 zcode-memory-dir-id-rule.md；ZCode 侧按同一规则建目录）
function memoryDirFor(directory: string): string | null {
  if (!directory) return null
  const hash = createHash("sha256")
    .update(directory.replace(/\//g, "\\").toLowerCase())
    .digest("hex")
    .slice(0, 16)
  const root = join(process.env.ZCODE_HOME || join(homedir(), ".zcode"), "cli", "memories", "projects")
  try {
    for (const name of readdirSync(root)) {
      if (!name.endsWith("-" + hash)) continue
      const d = join(root, name, "memory")
      if (existsSync(join(d, "MEMORY.md"))) return d
    }
  } catch {}
  return null
}

function memoryContext(dir: string): Promise<string> {
  return new Promise((res) => {
    execFile(
      PY,
      ["-X", "utf8", join(HOOKS as string, "session_memory_context.py")],
      { timeout: 15000, windowsHide: true, env: { ...process.env, AGENTQA_MEMORY_DIR: dir } },
      (_err, stdout) => {
        try {
          res(String(JSON.parse(String(stdout || "{}")).additionalContext || ""))
        } catch {
          res("")
        }
      },
    )
  })
}

export default Plugin.define({
  id: "agentqa.gate",
  async setup(ctx) {
    if (!GATE) {
      console.error("[agentqa-gate] 未找到 tools/qa_gate.py，闸门未生效（软闸：请手工跑 qa_gate.py check）")
      return
    }

    // 记忆加载提示（≈ SessionStart）：按 workspace 定位项目记忆目录，注入系统提示。
    // 每次模型调用注入同一文本（幂等）→ 上下文压缩后仍在，且不破坏系统提示前缀缓存。
    const memDir = memoryDirFor(String((ctx as any).location?.directory || ""))
    if (memDir) {
      let memText: Promise<string> | null = null
      await ctx.session.hook("context", async (event: any) => {
        if (!Array.isArray(event?.system)) return
        memText ??= memoryContext(memDir)
        const text = await memText
        if (text) event.system.push({ type: "text", text })
      })
    }

    await ctx.tool.hook("execute.before", async (event: any) => {
      if (!GATED_TOOLS.has(event.tool)) return
      const files = pathsOf(event.input)
      if (!files.length) return
      const { code, out } = await run("pre", files)
      if (code === 2) {
        const why = findings(out)
          .filter((f) => f.decision === "deny" || f.exit === 2)
          .map((f) => `[${f.hook}] ${f.context ?? f.error ?? "deny"}`)
          .join("\n")
        throw new Error(`[agentqa gate] 已拦截：\n${why || out || "deny"}`)
      }
      if (code !== 0) {
        // python 未安装/无法启动（-1）时降级为软闸，其余异常一律 fail-closed
        if (code === -1) {
          console.error("[agentqa-gate] python 不可用，闸门降级为软闸")
          return
        }
        throw new Error(`[agentqa gate] 闸门失效（exit=${code}，fail-closed）：\n${out.slice(0, 500)}`)
      }
    })

    let lastSid = ""
    let armed = false // prompt 到达＝回合开启；记一次 turn_out 后复位。多余 turn_out 会在底账里造出假区间，必须严格配对

    await ctx.session.hook("prompt", (event: any) => {
      // 回合开始（≈ UserPromptSubmit）：只记字数，不记内容
      const sid = sidOf(event)
      if (sid) lastSid = sid
      if (sid) CURRENT_SID = sid
      armed = true
      runHook("turn_in_trace.py", { prompt: event?.prompt?.text ?? "", session_id: sid })
    })

    await ctx.tool.hook("execute.after", async (event: any) => {
      const sid = sidOf(event)
      if (sid) lastSid = sid
      // 计时底账：每次工具调用一行（与 ZCode 同为 PostToolUse 单边）
      runHook("activity_trace.py", {
        tool_name: event.tool === "skill" ? "Skill" : event.tool,
        tool_input: {
          file_path: event.input?.path ?? event.input?.filePath,
          command: event.input?.command,
          skill: event.input?.id,
        },
        event: "PostToolUse",
        session_id: sid,
      })
      if (event.status !== "completed" || !GATED_TOOLS.has(event.tool)) return
      const files = pathsOf(event.input)
      if (!files.length) return
      const { code, out } = await run("post", files)
      if (code !== 0) {
        console.error(`[agentqa-gate] post 检查异常 exit=${code}: ${out.slice(0, 300)}`)
        return
      }
      const text = findings(out)
        .map((f) => f.context)
        .filter(Boolean)
        .join("\n\n")
      if (!text) return
      // 把 PostToolUse 的 additionalContext 补进工具结果，模型下一跳即可看到
      const r = event.result ?? {}
      event.result = { ...r, content: [...(r.content ?? []), { type: "text", text }] }
    })

    // 回合结束（≈ Stop）：execution 终态为主、session.idle 兜底；多实例广播用事件 id 去重
    const stop = new AbortController()
    try {
      void (async () => {
        for await (const ev of ctx.event.subscribe({
          types: [
            "session.idle",
            "session.execution.succeeded",
            "session.execution.failed",
            "session.execution.interrupted",
          ],
          signal: stop.signal,
        })) {
          const eid = String((ev as any)?.id ?? "")
          if (!armed) continue
          if (eid && !firstOf(eid)) continue
          armed = false
          const sid = sidOf(ev) || lastSid
          if (sid) lastSid = sid
          if (sid) CURRENT_SID = sid
          runHook("turn_out_trace.py", { session_id: sid })
          // 回合收口（qa_stop_close，stop 阶段）：check 只按文件跑钩子，故带 workspace 路径当载体
          try {
            const { code } = await run("stop", [String((ctx as any).location?.directory || process.cwd())])
            if (code !== 0 && code !== 2) console.error(`[agentqa-gate] stop 阶段异常 exit=${code}`)
          } catch (e) {
            console.error("[agentqa-gate] stop 阶段调用失败：", e)
          }
        }
      })()
    } catch (e) {
      console.error("[agentqa-gate] 回合结束事件订阅失败，turn_out 不记账：", e)
    }
    return () => stop.abort()
  },
})
