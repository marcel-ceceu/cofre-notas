/**
 * Importar Claude Code — módulo PURO (sem I/O), irmão de cursorImport.ts.
 * Converte uma sessão `.jsonl` do Claude Code em nota .md com só o diálogo:
 * pergunta real do usuário + texto do assistente.
 *
 * Formato de entrada (uma linha JSON por evento):
 *   {"type":"user"|"assistant","timestamp":"<ISO UTC>","message":{"content":…}}
 *   `content` é string ou array de blocos (text, image, tool_use, tool_result, thinking).
 * Só `user` e `assistant` são turnos. Qualquer outro `type` é ignorado sem erro,
 * inclusive os que também carregam `message` (ex.: `api-request-blob`).
 * As mesmas regras estão no leitor Rust (src-tauri/src/claude_code.rs), que
 * conta os turnos para a tela de seleção.
 */
import { slugify, datePrefix, type ImportedNote } from "./claudeImport";
import { deriveTitle } from "./cursorImport";

export type ClaudeCodeTurn = {
  role: "user" | "assistant";
  text: string;
  /** `timestamp` da linha (ISO UTC) */
  ts: string | null;
};

export type ParsedClaudeCode = {
  turns: ClaudeCodeTurn[];
  /** linhas que não eram JSON válido (arquivo rasgado/corrompido) */
  badLines: number;
  /** timestamp da 1ª pergunta real — vira o `created:` da nota */
  firstTs: string | null;
};

/** Metadados vindos do scan (Rust) e do reconcile. */
export type ClaudeCodeNoteMeta = {
  sessionId: string;
  /** customTitle / aiTitle da sessão; vazio → título sai da 1ª pergunta */
  title: string;
  /** cwd da sessão (ou nome da pasta do projeto) */
  project: string;
  mtimeMs: number;
  /** `updated:` da nota — o MESMO valor usado no anti-duplicata */
  updatedIso: string;
};

type RawLine = {
  type?: unknown;
  timestamp?: unknown;
  isMeta?: unknown;
  isSidechain?: unknown;
  isCompactSummary?: unknown;
  message?: { content?: unknown } | null;
};

type RawBlock = { type?: unknown; text?: unknown } | null;

const TITLE_MAX = 80;
const PROJECT_MAX = 120;
const IMAGE_PLACEHOLDER = "[imagem anexada]";

/** Começos de texto que marcam linha `user` que NÃO é pergunta do usuário. */
const NOT_A_QUESTION_PREFIXES = [
  "<command-name>",
  "<command-message>",
  "<local-command-stdout>",
  "<local-command-caveat>",
  "[Request interrupted",
];

/**
 * Pergunta real do usuário, ou null quando a linha é só resultado de
 * ferramenta, comando de barra, interrupção ou contexto injetado.
 */
function userQuestion(content: unknown): string | null {
  let joined: string;
  if (typeof content === "string") {
    joined = content;
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const b of content as RawBlock[]) {
      if (!b) continue;
      if (b.type === "text" && typeof b.text === "string" && b.text) parts.push(b.text);
      else if (b.type === "image") parts.push(IMAGE_PLACEHOLDER);
    }
    if (parts.length === 0) return null; // só tool_result
    joined = parts.join("\n\n");
  } else {
    return null;
  }

  const question = joined
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .trim();
  if (!question) return null;
  if (NOT_A_QUESTION_PREFIXES.some((p) => question.startsWith(p))) return null;
  return question;
}

/** Texto do assistente: só blocos `text` (sem `thinking` e `tool_use`). */
function assistantText(content: unknown): string {
  if (typeof content === "string") return content.trim();
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const b of content as RawBlock[]) {
    if (b && b.type === "text" && typeof b.text === "string" && b.text.trim()) {
      parts.push(b.text.trim());
    }
  }
  return parts.join("\n\n");
}

/** Lê a sessão linha a linha; tolera linhas corrompidas e rasgadas. */
export function parseClaudeCodeTranscript(jsonl: string): ParsedClaudeCode {
  const turns: ClaudeCodeTurn[] = [];
  let badLines = 0;
  let firstTs: string | null = null;

  for (const line of String(jsonl ?? "").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let obj: RawLine | null;
    try {
      obj = JSON.parse(line) as RawLine | null;
    } catch {
      badLines++;
      continue;
    }
    if (!obj || typeof obj !== "object") continue;
    const type = obj.type;
    if (type !== "user" && type !== "assistant") continue; // demais eventos
    if (obj.isSidechain === true) continue;

    const ts = typeof obj.timestamp === "string" && obj.timestamp ? obj.timestamp : null;
    const content = obj.message?.content;

    if (type === "user") {
      if (obj.isMeta === true || obj.isCompactSummary === true) continue;
      const question = userQuestion(content);
      if (!question) continue;
      if (!firstTs && ts) firstTs = ts;
      turns.push({ role: "user", text: question, ts });
      continue;
    }

    const body = assistantText(content);
    if (!body) continue; // só thinking / tool_use
    const prev = turns[turns.length - 1];
    if (prev && prev.role === "assistant") {
      // O Claude Code grava um bloco por linha: linhas seguidas são UMA resposta.
      turns[turns.length - 1] = { ...prev, text: `${prev.text}\n\n${body}` };
    } else {
      turns.push({ role: "assistant", text: body, ts });
    }
  }

  return { turns, badLines, firstTs };
}

/** Título da sessão em uma linha, sem aspas, cortado na fronteira de palavra. */
function cleanTitle(raw: string): string {
  const t = String(raw ?? "").replace(/"/g, "").replace(/\s+/g, " ").trim();
  if (t.length <= TITLE_MAX) return t;
  const cut = t.lastIndexOf(" ", TITLE_MAX);
  return t.slice(0, cut > TITLE_MAX / 2 ? cut : TITLE_MAX).trim();
}

/** "2026-12-14T23:09:52.123Z" → "2026-12-14 23:09" (UTC, igual ao Claude Web). */
function headerTs(ts: string | null): string {
  return ts ? ts.slice(0, 16).replace("T", " ") : "";
}

/**
 * Converte uma sessão parseada em nota .md.
 * null se não for conversa válida: precisa de pelo menos 1 pergunta real do
 * usuário E 1 resposta em texto.
 */
export function claudeCodeToMarkdown(
  meta: ClaudeCodeNoteMeta,
  parsed: ParsedClaudeCode
): ImportedNote | null {
  const firstUser = parsed.turns.find((t) => t.role === "user");
  const hasAnswer = parsed.turns.some((t) => t.role === "assistant");
  if (!firstUser || !hasAnswer) return null;

  const lines: string[] = [];
  for (const t of parsed.turns) {
    const who = t.role === "user" ? "👤 You" : "🤖 Claude Code";
    lines.push(`## ${who} *(${headerTs(t.ts)})*`, "", t.text, "");
  }

  const titulo =
    cleanTitle(meta.title) || deriveTitle(firstUser.text).replace(/"/g, "");
  const created = parsed.firstTs ?? new Date(meta.mtimeMs).toISOString();

  // `projeto` por último: parseNoteMeta lê só os 600 primeiros chars do
  // arquivo e precisa alcançar uuid/updated mesmo com caminhos longos.
  const frontmatter = [
    "---",
    `title: "${titulo}"`,
    "origem: CLAUDECODE",
    `uuid: ${meta.sessionId}`,
    `created: ${created}`,
    `updated: ${meta.updatedIso}`,
    `projeto: ${String(meta.project ?? "").slice(0, PROJECT_MAX)}`,
    "---",
  ].join("\n");

  const pref = datePrefix(created);
  const slug = slugify(titulo) || "sem-titulo";
  const uuid8 = meta.sessionId.slice(0, Math.min(8, meta.sessionId.length)) || "xxxxxxxx";

  return {
    baseName: `${pref}-${slug}.md`,
    uuidName: `${pref}-${slug}-${uuid8}.md`,
    content: frontmatter + "\n\n" + lines.join("\n"),
  };
}
