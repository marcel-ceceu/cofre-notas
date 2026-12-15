import { useEffect, useMemo, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useVaultStore } from "../store/vaultStore";
import { type TauriDirHandle } from "../lib/fileSystem.tauri";
import { isDesktopShell } from "../lib/runtime/shell";
import { type ImportProgress } from "../lib/import/runImport";
import {
  importClaudeCodeSessions,
  listClaudeCodeSessions,
  logScan,
  reconcileClaudeCode,
  type ClaudeCodeImportResult,
  type ClaudeCodeItem,
  type ClaudeCodeStatus,
} from "../lib/import/runClaudeCodeImport";
import {
  appendLogLine,
  horaAgora,
  type ImportLogFn,
  type ImportLogLine,
} from "../lib/import/importLog";
import {
  CLAUDE_CODE_SUBDIR,
  DEFAULT_IMPORT_OUT_DIR,
  joinWin,
} from "../lib/import/dest";
import { ImportLog } from "./ImportLog";

type Props = {
  onClose: () => void;
  /** Chamado após importar com sucesso, com a pasta de saída. */
  onImported: (dest: string) => void;
};

/** period: escolhendo datas · scan: buscando · select: lista · running · done */
type Phase = "period" | "scan" | "select" | "running" | "done";

const STATUS_LABEL: Record<ClaudeCodeStatus, string> = {
  new: "nova",
  changed: "alterada",
  unchanged: "já no cofre",
  empty: "vazia",
};

const STATUS_CLASS: Record<ClaudeCodeStatus, string> = {
  new: "bg-emerald-100 text-emerald-700",
  changed: "bg-amber-100 text-amber-700",
  unchanged: "bg-zinc-100 text-zinc-500",
  empty: "bg-zinc-100 text-zinc-400",
};

/** Atalhos de período, em dias para trás a partir de hoje. null = Tudo. */
const ATALHOS: { label: string; dias: number | null }[] = [
  { label: "7 dias", dias: 7 },
  { label: "30 dias", dias: 30 },
  { label: "90 dias", dias: 90 },
  { label: "Tudo", dias: null },
];
const DIAS_PADRAO = 30;

/** Data local no formato do `<input type="date">` (AAAA-MM-DD). */
function toDateInput(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function diasAtras(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return toDateInput(d);
}

/** De = 00:00 local do dia; vazio = sem limite. */
function inicioDoDiaMs(dateInput: string): number | null {
  if (!dateInput) return null;
  const ms = new Date(`${dateInput}T00:00:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** Até = 23:59:59 local do dia; vazio = sem limite. */
function fimDoDiaMs(dateInput: string): number | null {
  if (!dateInput) return null;
  const ms = new Date(`${dateInput}T23:59:59.999`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function fmtDate(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

function fmtKb(bytes: number): string {
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function isSelectable(it: ClaudeCodeItem): boolean {
  return it.status === "new" || it.status === "changed";
}

export function ImportClaudeCodeModal({ onClose, onImported }: Props) {
  const dirHandle = useVaultStore((s) => s.dirHandle);
  const vaultPath =
    dirHandle && (dirHandle as TauriDirHandle).kind === "tauri"
      ? (dirHandle as TauriDirHandle).path
      : null;

  const desktop = isDesktopShell();

  const [phase, setPhase] = useState<Phase>("period");
  // Destino: subpasta ClaudeCode\ do cofre aberto (ou do cofre padrão).
  const [outDir, setOutDir] = useState<string>(() =>
    joinWin(vaultPath ?? DEFAULT_IMPORT_OUT_DIR, CLAUDE_CODE_SUBDIR)
  );
  const [de, setDe] = useState<string>(() => diasAtras(DIAS_PADRAO));
  const [ate, setAte] = useState<string>(() => toDateInput(new Date()));
  const [searched, setSearched] = useState(false);
  const [items, setItems] = useState<ClaudeCodeItem[]>([]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState("");
  const [showUnchanged, setShowUnchanged] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<ClaudeCodeImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logLines, setLogLines] = useState<ImportLogLine[]>([]);

  const lineId = useRef(0);
  const busy = phase === "scan" || phase === "running";

  const pushLog: ImportLogFn = (nivel, etapa, texto) => {
    lineId.current += 1;
    const line: ImportLogLine = { id: lineId.current, hora: horaAgora(), nivel, etapa, texto };
    setLogLines((prev) => appendLogLine(prev, line));
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const counts = useMemo(() => {
    const c: Record<ClaudeCodeStatus, number> = { new: 0, changed: 0, unchanged: 0, empty: 0 };
    for (const it of items) c[it.status]++;
    return c;
  }, [items]);

  const projects = useMemo(() => new Set(items.map((i) => i.project)).size, [items]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return items.filter((it) => {
      if (!showUnchanged && it.status === "unchanged") return false;
      if (!q) return true;
      return (
        it.displayTitle.toLowerCase().includes(q) ||
        it.project.toLowerCase().includes(q) ||
        it.cwd.toLowerCase().includes(q)
      );
    });
  }, [items, filter, showUnchanged]);

  const selectedItems = useMemo(
    () => items.filter((it) => selected.has(it.sessionId)),
    [items, selected]
  );

  function aplicarAtalho(dias: number | null) {
    if (dias === null) {
      setDe("");
      setAte("");
      return;
    }
    setDe(diasAtras(dias));
    setAte(toDateInput(new Date()));
  }

  function atalhoAtivo(dias: number | null): boolean {
    if (dias === null) return de === "" && ate === "";
    return de === diasAtras(dias) && ate === toDateInput(new Date());
  }

  /** Volta para a escolha do período: a lista atual deixou de valer. */
  function resetBusca() {
    setItems([]);
    setSelected(new Set());
    setSearched(false);
    setResult(null);
    setProgress(null);
    setPhase("period");
  }

  async function buscar() {
    setError(null);
    setResult(null);
    const desdeMs = inicioDoDiaMs(de);
    const ateMs = fimDoDiaMs(ate);
    if (desdeMs !== null && ateMs !== null && desdeMs > ateMs) {
      setError("A data \"De\" está depois da data \"Até\".");
      return;
    }

    setPhase("scan");
    setProgress(null);
    try {
      const scan = await listClaudeCodeSessions(desdeMs, ateMs);
      logScan(scan, desdeMs, ateMs, pushLog);
      const recon = await reconcileClaudeCode(scan.items, outDir, setProgress, pushLog);
      setItems(recon);
      setSelected(new Set(recon.filter(isSelectable).map((i) => i.sessionId)));
      setSearched(true);
      setProgress(null);
      setPhase("select");
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      const texto = /scan_claude_code_sessions/i.test(msg)
        ? "Este build do app ainda não tem o leitor do Claude Code — atualize o app."
        : msg;
      pushLog("erro", "FALHA", texto);
      setError(texto);
      setProgress(null);
      setPhase("period");
    }
  }

  function toggle(sessionId: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sessionId)) next.delete(sessionId);
      else next.add(sessionId);
      return next;
    });
  }

  function selectPending() {
    setSelected(new Set(items.filter(isSelectable).map((i) => i.sessionId)));
  }

  function selectVisible() {
    setSelected(
      new Set(visible.filter((i) => i.status !== "empty").map((i) => i.sessionId))
    );
  }

  async function pickOutDir() {
    const sel = await open({ directory: true });
    if (typeof sel !== "string" || sel === outDir) return;
    setOutDir(sel);
    if (searched) {
      pushLog("info", "COFRE", `pasta de saída alterada para ${sel} — busque de novo`);
      resetBusca();
    }
  }

  async function run() {
    if (selectedItems.length === 0) return;
    setPhase("running");
    setError(null);
    setResult(null);
    setProgress({ phase: "Iniciando…", done: 0, total: selectedItems.length });
    try {
      const r = await importClaudeCodeSessions(selectedItems, outDir, setProgress, pushLog);
      setResult(r);
      setPhase("done");
    } catch (e) {
      const msg = (e as Error).message ?? String(e);
      pushLog("erro", "FALHA", msg);
      setError(msg);
      setPhase("select");
    }
  }

  function finish() {
    if (result) onImported(outDir);
    onClose();
  }

  const pct =
    progress && progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : null;
  const periodLocked = busy || phase === "done";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-lg border border-zinc-200 bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="import-claude-code-title"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-4 py-3">
          <h2 id="import-claude-code-title" className="text-sm font-semibold text-zinc-900">
            Importar conversas do Claude Code
          </h2>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            className="px-1 text-lg leading-none text-zinc-400 hover:text-zinc-700 disabled:opacity-40"
            disabled={busy}
            aria-label="Fechar"
          >
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-sm">
          {/* Destino */}
          <div className="shrink-0 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-zinc-800">Pasta de saída (.md, sem cortesias)</span>
              <button
                type="button"
                onClick={pickOutDir}
                disabled={periodLocked || !desktop}
                className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                Alterar pasta…
              </button>
            </div>
            <p className="break-all rounded border border-zinc-200 bg-zinc-50 p-2 font-mono text-xs text-zinc-600">
              {outDir}
            </p>
          </div>

          {!desktop && (
            <p className="shrink-0 rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              Inventário automático do Claude Code só no app instalado (Windows).
              Instale o Cofre de Notas ou importe conversas do Claude (.zip) pelo
              painel Claude Web.
            </p>
          )}

          {/* 1) Período */}
          <div className="shrink-0 space-y-2 border-t border-zinc-100 pt-3">
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600">
                De (última alteração)
                <input
                  type="date"
                  value={de}
                  max={ate || undefined}
                  onChange={(e) => setDe(e.target.value)}
                  disabled={periodLocked}
                  className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-800 focus:border-violet-400 focus:outline-none disabled:opacity-40"
                />
              </label>
              <label className="flex flex-col gap-0.5 text-[11px] text-zinc-600">
                Até
                <input
                  type="date"
                  value={ate}
                  min={de || undefined}
                  onChange={(e) => setAte(e.target.value)}
                  disabled={periodLocked}
                  className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-800 focus:border-violet-400 focus:outline-none disabled:opacity-40"
                />
              </label>
              <div className="flex items-center gap-1">
                {ATALHOS.map((a) => (
                  <button
                    key={a.label}
                    type="button"
                    onClick={() => aplicarAtalho(a.dias)}
                    disabled={periodLocked}
                    className={`rounded border px-2 py-1 text-[11px] disabled:opacity-40 ${
                      atalhoAtivo(a.dias)
                        ? "border-violet-400 bg-violet-50 text-violet-700"
                        : "border-zinc-300 text-zinc-700 hover:bg-zinc-50"
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={buscar}
                disabled={periodLocked || !desktop}
                className="ml-auto rounded bg-violet-600 px-3 py-1 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {phase === "scan" ? "Buscando…" : "Buscar conversas"}
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              O período olha a última alteração de cada sessão. Campo vazio = sem limite.
            </p>
          </div>

          {phase === "scan" && (
            <div className="shrink-0 space-y-2">
              <p className="text-xs text-zinc-600">
                {progress?.phase ?? "Localizando sessões do Claude Code…"}
              </p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                <div className="h-full w-[30%] animate-pulse rounded-full bg-violet-600" />
              </div>
            </div>
          )}

          {/* 2) Lista */}
          {(phase === "select" || phase === "running") && items.length > 0 && (
            <>
              <div className="shrink-0 space-y-2 border-t border-zinc-100 pt-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-600">
                  <span>
                    <strong className="text-zinc-800">{items.length}</strong> conversa(s) em{" "}
                    <strong className="text-zinc-800">{projects}</strong> projeto(s)
                  </span>
                  <span className="text-emerald-700">{counts.new} nova(s)</span>
                  <span className="text-amber-700">{counts.changed} alterada(s)</span>
                  <span className="text-zinc-500">{counts.unchanged} já no cofre</span>
                  {counts.empty > 0 && (
                    <span className="text-zinc-400">{counts.empty} vazia(s)</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="search"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                    placeholder="Filtrar por título ou projeto…"
                    disabled={busy}
                    className="min-w-0 flex-1 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-violet-400 focus:outline-none disabled:opacity-40"
                  />
                  <label className="flex shrink-0 items-center gap-1 text-[11px] text-zinc-600">
                    <input
                      type="checkbox"
                      checked={showUnchanged}
                      onChange={(e) => setShowUnchanged(e.target.checked)}
                      disabled={busy}
                    />
                    mostrar já importadas
                  </label>
                </div>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={selectPending}
                    disabled={busy}
                    className="rounded border border-zinc-300 px-2 py-0.5 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    Marcar novas + alteradas
                  </button>
                  <button
                    type="button"
                    onClick={selectVisible}
                    disabled={busy}
                    className="rounded border border-zinc-300 px-2 py-0.5 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    Marcar visíveis
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    disabled={busy}
                    className="rounded border border-zinc-300 px-2 py-0.5 text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
                  >
                    Desmarcar todas
                  </button>
                  <span className="ml-auto text-zinc-500">
                    {selectedItems.length} selecionada(s)
                  </span>
                </div>
              </div>

              <ul className="min-h-[9rem] flex-1 divide-y divide-zinc-100 overflow-y-auto rounded border border-zinc-200">
                {visible.length === 0 && (
                  <li className="p-3 text-xs text-zinc-500">Nada a mostrar com esse filtro.</li>
                )}
                {visible.map((it) => {
                  const disabled = busy || it.status === "empty";
                  const local = it.cwd || it.project;
                  return (
                    <li key={it.sessionId}>
                      <label
                        className={`flex cursor-pointer items-start gap-2 px-2 py-1.5 hover:bg-zinc-50 ${
                          it.status === "empty" ? "opacity-50" : ""
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="mt-0.5 shrink-0"
                          checked={selected.has(it.sessionId)}
                          onChange={() => toggle(it.sessionId)}
                          disabled={disabled}
                        />
                        <span className="min-w-0 flex-1">
                          <span
                            className="block truncate text-[12.5px] text-zinc-800"
                            title={it.displayTitle}
                          >
                            {it.displayTitle}
                          </span>
                          <span
                            className="block truncate font-mono text-[10.5px] text-zinc-500"
                            title={local}
                          >
                            {local} · alterada {fmtDate(it.mtimeMs)} · {fmtKb(it.sizeBytes)} ·{" "}
                            {it.userTurns} pergunta(s) · {it.assistantTurns} resposta(s)
                          </span>
                        </span>
                        <span
                          className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_CLASS[it.status]}`}
                        >
                          {STATUS_LABEL[it.status]}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </>
          )}

          {phase === "select" && items.length === 0 && !error && (
            <p className="shrink-0 rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-700">
              Nenhuma sessão encontrada nesse período em <code>~\.claude\projects</code>.
            </p>
          )}

          {/* 3) Importação */}
          {(phase === "running" || phase === "done") && progress && (
            <div className="shrink-0 space-y-2 border-t border-zinc-100 pt-3">
              <p className="truncate text-xs text-zinc-600">{progress.phase}</p>
              <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-200">
                <div
                  className="h-full rounded-full bg-violet-600 transition-all"
                  style={{ width: `${pct ?? (phase === "running" ? 30 : 100)}%` }}
                />
              </div>
            </div>
          )}

          {result && (
            <div className="shrink-0 rounded border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <p className="font-medium">Importação concluída (sem duplicatas).</p>
              <p className="mt-1">
                {result.selected} selecionada(s) · {result.written} nova(s)
                {result.updated > 0 ? ` · ${result.updated} atualizada(s)` : ""}
                {result.unchanged > 0 ? ` · ${result.unchanged} já estavam em dia` : ""}
                {result.empty > 0 ? ` · ${result.empty} vazia(s)` : ""}
                {result.failed > 0 ? ` · ${result.failed} com falha` : ""}
              </p>
            </div>
          )}

          {error && (
            <p className="shrink-0 break-words rounded border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              {error}
            </p>
          )}

          {logLines.length > 0 && <ImportLog lines={logLines} running={busy} />}
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-zinc-200 px-4 py-3">
          {phase === "done" ? (
            <button
              type="button"
              onClick={finish}
              className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700"
            >
              Concluir e recarregar
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => !busy && onClose()}
                disabled={busy}
                className="rounded border border-zinc-300 px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={run}
                disabled={phase !== "select" || selectedItems.length === 0}
                className="rounded bg-violet-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
              >
                {phase === "running"
                  ? "Importando…"
                  : `Iniciar importação (${selectedItems.length})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
