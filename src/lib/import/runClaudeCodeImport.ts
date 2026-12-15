/**
 * Importar Claude Code — orquestrador de I/O (Tauri, desktop apenas).
 * scan (Rust, 1 IPC, já filtrado pelo período) → reconcile com o cofre
 * (uuid + updated) → import dos itens escolhidos: lê o .jsonl, converte
 * (claudeCodeImport.ts), tira cortesias e grava o .md.
 * Cada passo avisa o log em tempo real (`onLog`).
 */
import { invoke } from "@tauri-apps/api/core";
import { homeDir, join } from "@tauri-apps/api/path";
import { mkdir, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { scanExistingNotes, type ImportProgress } from "./runImport";
import { chooseTargetName } from "./claudeImport";
import { deriveTitle } from "./cursorImport";
import { claudeCodeToMarkdown, parseClaudeCodeTranscript } from "./claudeCodeImport";
import { prepareCortesias, removeCortesias } from "./cortesias";
import { DEFAULT_CORTESIAS } from "./cortesias.rules";
import type { ImportLogFn } from "./importLog";

/** Espelho do struct `ClaudeCodeSession` (src-tauri/src/claude_code.rs). */
export type ClaudeCodeSession = {
  path: string;
  project: string;
  cwd: string;
  sessionId: string;
  sizeBytes: number;
  mtimeMs: number;
  firstTs: string;
  lastTs: string;
  userTurns: number;
  assistantTurns: number;
  firstUserText: string;
  title: string;
  gitBranch: string;
};

/** Espelho do struct `ClaudeCodeScanResult`. */
export type ClaudeCodeScan = {
  items: ClaudeCodeSession[];
  arquivosVistos: number;
  ignoradosNome: number;
  foraPeriodo: number;
  ilegiveis: number;
  errors: string[];
};

export type ClaudeCodeStatus =
  | "new" // não existe no cofre
  | "changed" // existe, mas a sessão mudou desde a última importação
  | "unchanged" // existe e está em dia
  | "empty"; // sem pergunta real do usuário ou sem resposta em texto

export type ClaudeCodeItem = ClaudeCodeSession & {
  /** título mostrado na lista (título da sessão ou derivado da 1ª pergunta) */
  displayTitle: string;
  status: ClaudeCodeStatus;
  /** `updated:` que a nota vai receber — chave do anti-duplicata */
  updatedIso: string;
  /** ms da 1ª pergunta (ou mtime) — para exibir */
  createdMs: number;
};

export type ClaudeCodeImportResult = {
  selected: number;
  written: number;
  updated: number;
  unchanged: number;
  empty: number;
  failed: number;
};

/** `~/.claude/projects` — onde o Claude Code guarda as sessões por projeto. */
export async function claudeCodeProjectsRoot(): Promise<string> {
  return join(await homeDir(), ".claude", "projects");
}

/** `desdeMs` / `ateMs` filtram pela última alteração do .jsonl; null = sem limite. */
export async function listClaudeCodeSessions(
  desdeMs: number | null,
  ateMs: number | null
): Promise<ClaudeCodeScan> {
  const root = await claudeCodeProjectsRoot();
  return invoke<ClaudeCodeScan>("scan_claude_code_sessions", { root, desdeMs, ateMs });
}

function fmtDia(ms: number | null): string {
  return ms === null ? "sem limite" : new Date(ms).toLocaleDateString("pt-BR");
}

/** Linhas de log da varredura: arquivos, ignorados e período. */
export function logScan(
  scan: ClaudeCodeScan,
  desdeMs: number | null,
  ateMs: number | null,
  onLog?: ImportLogFn
): void {
  if (!onLog) return;
  const projetos = new Set(scan.items.map((i) => i.project)).size;
  onLog(
    "info",
    "VARREDURA",
    `${scan.arquivosVistos} arquivo(s) .jsonl vistos · ${scan.items.length} sessão(ões) lida(s) em ${projetos} projeto(s)`
  );
  onLog(
    scan.ilegiveis > 0 ? "aviso" : "info",
    "IGNORADOS",
    `${scan.ignoradosNome} pelo nome (orphaned/superseded/agent/não-UUID) · ${scan.foraPeriodo} fora do período · ${scan.ilegiveis} ilegível(is)`
  );
  for (const err of scan.errors) onLog("erro", "FALHA", err);
  onLog(
    "info",
    "PERÍODO",
    `de ${fmtDia(desdeMs)} até ${fmtDia(ateMs)} (última alteração) → ${scan.items.length} sessão(ões)`
  );
}

function updatedIsoOf(s: ClaudeCodeSession): string {
  return s.lastTs || new Date(s.mtimeMs).toISOString();
}

function createdMsOf(s: ClaudeCodeSession): number {
  const ms = s.firstTs ? Date.parse(s.firstTs) : NaN;
  return Number.isNaN(ms) ? s.mtimeMs : ms;
}

/**
 * Classifica cada sessão contra as notas já gravadas em `outDir`.
 * Mesma regra do Claude e do Cursor: uuid igual + `updated` igual → em dia.
 */
export async function reconcileClaudeCode(
  items: ClaudeCodeSession[],
  outDir: string,
  onProgress?: (p: ImportProgress) => void,
  onLog?: ImportLogFn
): Promise<ClaudeCodeItem[]> {
  const { byUuid, names } = await scanExistingNotes(outDir, onProgress);
  onLog?.("info", "COFRE", `${names.size} nota(s) conferida(s) em ${outDir}`);

  const out: ClaudeCodeItem[] = items.map((s) => {
    const updatedIso = updatedIsoOf(s);
    const existing = byUuid.get(s.sessionId);
    let status: ClaudeCodeStatus;
    if (s.userTurns === 0 || s.assistantTurns === 0) status = "empty";
    else if (!existing) status = "new";
    else if (existing.updated === updatedIso) status = "unchanged";
    else status = "changed";
    return {
      ...s,
      displayTitle: s.title.trim() || deriveTitle(s.firstUserText),
      status,
      updatedIso,
      createdMs: createdMsOf(s),
    };
  });
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);

  const c: Record<ClaudeCodeStatus, number> = { new: 0, changed: 0, unchanged: 0, empty: 0 };
  for (const it of out) c[it.status]++;
  onLog?.(
    "info",
    "STATUS",
    `${c.new} nova(s) · ${c.changed} alterada(s) · ${c.unchanged} já no cofre · ${c.empty} vazia(s)`
  );
  return out;
}

export async function importClaudeCodeSessions(
  items: ClaudeCodeItem[],
  outDir: string,
  onProgress?: (p: ImportProgress) => void,
  onLog?: ImportLogFn
): Promise<ClaudeCodeImportResult> {
  await mkdir(outDir, { recursive: true });

  // Reconfere o cofre na hora de gravar: a seleção pode ter ficado aberta
  // enquanto outra importação rodava.
  const { byUuid, names } = await scanExistingNotes(outDir, onProgress);
  onLog?.("info", "COFRE", `${names.size} nota(s) conferida(s) antes de gravar`);
  const cort = prepareCortesias(DEFAULT_CORTESIAS);

  const r: ClaudeCodeImportResult = {
    selected: items.length,
    written: 0,
    updated: 0,
    unchanged: 0,
    empty: 0,
    failed: 0,
  };

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const etapa = `GRAVANDO ${i + 1}/${items.length}`;
    onProgress?.({
      phase: `Convertendo ${i + 1}/${items.length}: ${it.displayTitle}`,
      done: i,
      total: items.length,
    });

    try {
      const raw = await readTextFile(it.path);
      const parsed = parseClaudeCodeTranscript(raw);
      const note = claudeCodeToMarkdown(
        {
          sessionId: it.sessionId,
          title: it.title,
          project: it.cwd || it.project,
          mtimeMs: it.mtimeMs,
          updatedIso: it.updatedIso,
        },
        parsed
      );
      if (!note) {
        r.empty++;
        onLog?.("aviso", etapa, `${it.displayTitle} → sem pergunta ou sem resposta (vazia)`);
        continue;
      }

      const target = chooseTargetName(note, it.sessionId, byUuid, names);
      if (target.existed && byUuid.get(it.sessionId)?.updated === it.updatedIso) {
        r.unchanged++;
        onLog?.("info", etapa, `${it.displayTitle} → ${target.name} (em dia)`);
        continue;
      }

      const cleaned = removeCortesias(note.content, cort);
      await writeTextFile(await join(outDir, target.name), cleaned);
      if (target.existed) r.updated++;
      else r.written++;
      names.add(target.name);
      byUuid.set(it.sessionId, { name: target.name, updated: it.updatedIso });
      onLog?.(
        "ok",
        etapa,
        `${it.displayTitle} → ${target.name} (${target.existed ? "atualizada" : "nova"})`
      );
    } catch (e) {
      r.failed++;
      onLog?.("erro", "FALHA", `${it.path}: ${(e as Error).message ?? String(e)}`);
    }
  }

  onProgress?.({ phase: "Concluído", done: items.length, total: items.length });
  onLog?.(
    r.failed > 0 ? "aviso" : "ok",
    "CONCLUÍDO",
    `${r.selected} selecionada(s) · ${r.written} nova(s) · ${r.updated} atualizada(s) · ${r.unchanged} em dia · ${r.empty} vazia(s) · ${r.failed} com falha`
  );
  return r;
}
