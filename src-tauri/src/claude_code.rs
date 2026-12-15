use serde::Serialize;
use serde_json::Value;
use std::path::Path;
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

/// Metadados de uma sessão do Claude Code, suficientes para a tela de seleção.
/// O conteúdo completo NÃO vem aqui — o front lê só os arquivos escolhidos.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeSession {
    /// caminho absoluto do .jsonl
    pub path: String,
    /// nome da pasta do projeto (`.claude/projects/<projeto>/`)
    pub project: String,
    /// primeiro `cwd` encontrado no arquivo
    pub cwd: String,
    /// stem do arquivo (UUID de 36 chars)
    pub session_id: String,
    pub size_bytes: u64,
    pub mtime_ms: i64,
    /// timestamp da 1ª pergunta real do usuário
    pub first_ts: String,
    /// último `timestamp` presente no arquivo (nem toda linha tem)
    pub last_ts: String,
    /// perguntas reais do usuário
    pub user_turns: u32,
    /// respostas em texto (linhas seguidas do assistente contam 1)
    pub assistant_turns: u32,
    /// prévia da 1ª pergunta real, truncada — base do título
    pub first_user_text: String,
    /// customTitle > último aiTitle > ""
    pub title: String,
    pub git_branch: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeCodeScanResult {
    pub items: Vec<ClaudeCodeSession>,
    /// arquivos `.jsonl` vistos na pasta de cada projeto
    pub arquivos_vistos: u32,
    /// orphaned / superseded / agent-* / nome que não é UUID
    pub ignorados_nome: u32,
    /// última alteração fora do período pedido (não chegam a ser lidos)
    pub fora_periodo: u32,
    pub ilegiveis: u32,
    pub errors: Vec<String>,
}

const PREVIEW_CHARS: usize = 160;
const UUID_LEN: usize = 36;
const IMAGE_PLACEHOLDER: &str = "[imagem anexada]";
const REMINDER_OPEN: &str = "<system-reminder>";
const REMINDER_CLOSE: &str = "</system-reminder>";

/// Começos de texto que marcam linha `user` que NÃO é pergunta do usuário
/// (comando de barra, saída de comando local, interrupção).
const NOT_A_QUESTION_PREFIXES: [&str; 5] = [
    "<command-name>",
    "<command-message>",
    "<local-command-stdout>",
    "<local-command-caveat>",
    "[Request interrupted",
];

/// Varre `~/.claude/projects` em UM round-trip IPC.
/// Layout: `<root>/<projeto>/<sessionId>.jsonl`. Subagentes e resultados de
/// ferramenta ficam em subpastas (`<sessionId>/subagents/`, `tool-results/`) e
/// saem pela profundidade máxima.
/// `desde_ms` / `ate_ms` filtram pela ÚLTIMA ALTERAÇÃO do arquivo, antes de ler
/// o conteúdo (há sessões de dezenas de MB).
#[tauri::command]
pub async fn scan_claude_code_sessions(
    root: String,
    desde_ms: Option<i64>,
    ate_ms: Option<i64>,
) -> Result<ClaudeCodeScanResult, String> {
    tauri::async_runtime::spawn_blocking(move || scan_sync(&root, desde_ms, ate_ms))
        .await
        .map_err(|e| e.to_string())?
}

fn ms_since_epoch(t: std::io::Result<std::time::SystemTime>) -> Option<i64> {
    t.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
}

fn is_uuid(stem: &str) -> bool {
    stem.len() == UUID_LEN
        && stem.bytes().enumerate().all(|(i, b)| match i {
            8 | 13 | 18 | 23 => b == b'-',
            _ => b.is_ascii_hexdigit(),
        })
}

/// Sessão principal = `<uuid>.jsonl`. Ficam de fora `*.orphaned-*.jsonl`,
/// `*.jsonl.superseded-*`, `agent-*.jsonl` e qualquer stem que não seja UUID.
fn is_main_session(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if lower.contains("orphaned") || lower.contains("superseded") || lower.starts_with("agent-") {
        return false;
    }
    match lower.strip_suffix(".jsonl") {
        Some(stem) => is_uuid(stem),
        None => false,
    }
}

fn in_period(mtime_ms: i64, desde_ms: Option<i64>, ate_ms: Option<i64>) -> bool {
    desde_ms.map_or(true, |d| mtime_ms >= d) && ate_ms.map_or(true, |a| mtime_ms <= a)
}

fn scan_sync(
    root: &str,
    desde_ms: Option<i64>,
    ate_ms: Option<i64>,
) -> Result<ClaudeCodeScanResult, String> {
    let root_path = Path::new(root);
    if !root_path.is_dir() {
        return Err(format!("nao e um diretorio: {root}"));
    }

    let mut out = ClaudeCodeScanResult {
        items: Vec::new(),
        arquivos_vistos: 0,
        ignorados_nome: 0,
        fora_periodo: 0,
        ilegiveis: 0,
        errors: Vec::new(),
    };

    // Profundidades: 0 raiz · 1 projeto · 2 arquivo da sessão.
    let walker = WalkDir::new(root_path)
        .follow_links(false)
        .max_depth(2)
        .into_iter();

    for entry in walker {
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                out.errors.push(e.to_string());
                continue;
            }
        };
        if entry.depth() != 2 || !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.to_ascii_lowercase().contains(".jsonl") {
            continue;
        }
        out.arquivos_vistos += 1;
        if !is_main_session(&name) {
            out.ignorados_nome += 1;
            continue;
        }

        let p = entry.path();
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(e) => {
                out.ilegiveis += 1;
                out.errors.push(format!("{}: {e}", p.display()));
                continue;
            }
        };
        let mtime_ms = ms_since_epoch(meta.modified()).unwrap_or(0);
        if !in_period(mtime_ms, desde_ms, ate_ms) {
            out.fora_periodo += 1;
            continue;
        }

        // from_utf8_lossy: bytes inválidos não podem abortar o inventário.
        let text = match std::fs::read(p) {
            Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
            Err(e) => {
                out.ilegiveis += 1;
                out.errors.push(format!("{}: {e}", p.display()));
                continue;
            }
        };

        let project = p
            .parent()
            .and_then(|d| d.file_name())
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let session_id = p
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let s = summarize(&text);

        out.items.push(ClaudeCodeSession {
            path: p.to_string_lossy().into_owned(),
            project,
            cwd: s.cwd,
            session_id,
            size_bytes: meta.len(),
            mtime_ms,
            first_ts: s.first_ts,
            last_ts: s.last_ts,
            user_turns: s.user_turns,
            assistant_turns: s.assistant_turns,
            first_user_text: s.first_user_text,
            title: if s.custom_title.is_empty() {
                s.ai_title
            } else {
                s.custom_title
            },
            git_branch: s.git_branch,
        });
    }

    Ok(out)
}

#[derive(Default)]
struct Summary {
    cwd: String,
    git_branch: String,
    first_ts: String,
    last_ts: String,
    user_turns: u32,
    assistant_turns: u32,
    first_user_text: String,
    custom_title: String,
    ai_title: String,
}

fn flag(v: &Value, key: &str) -> bool {
    v[key].as_bool().unwrap_or(false)
}

fn non_empty_str<'a>(v: &'a Value, key: &str) -> Option<&'a str> {
    v[key].as_str().filter(|s| !s.is_empty())
}

/// Uma passada pelo arquivo. Só `user` e `assistant` são turnos; qualquer
/// outro `type` (inclusive os que carregam `message`, como `api-request-blob`)
/// é ignorado sem erro. Linha que não é JSON é pulada.
fn summarize(text: &str) -> Summary {
    let mut s = Summary::default();
    // true enquanto as últimas linhas de texto foram do assistente: o Claude
    // Code grava um bloco por linha e elas formam UMA resposta.
    let mut in_assistant_turn = false;

    for line in text.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let Ok(v) = serde_json::from_str::<Value>(line) else {
            continue;
        };

        if let Some(ts) = non_empty_str(&v, "timestamp") {
            s.last_ts = ts.to_string();
        }
        if s.cwd.is_empty() {
            if let Some(cwd) = non_empty_str(&v, "cwd") {
                s.cwd = cwd.to_string();
            }
        }
        if s.git_branch.is_empty() {
            if let Some(branch) = non_empty_str(&v, "gitBranch") {
                s.git_branch = branch.to_string();
            }
        }

        match v["type"].as_str().unwrap_or("") {
            "custom-title" => {
                if let Some(t) = non_empty_str(&v, "customTitle") {
                    s.custom_title = t.to_string();
                }
            }
            "ai-title" => {
                if let Some(t) = non_empty_str(&v, "aiTitle") {
                    s.ai_title = t.to_string();
                }
            }
            "user" => {
                if flag(&v, "isMeta") || flag(&v, "isSidechain") || flag(&v, "isCompactSummary") {
                    continue;
                }
                let Some(question) = user_question(&v["message"]["content"]) else {
                    continue;
                };
                s.user_turns += 1;
                in_assistant_turn = false;
                if s.first_user_text.is_empty() {
                    s.first_user_text = question.chars().take(PREVIEW_CHARS).collect();
                    s.first_ts = v["timestamp"].as_str().unwrap_or("").to_string();
                }
            }
            "assistant" => {
                if flag(&v, "isSidechain") || !has_assistant_text(&v["message"]["content"]) {
                    continue;
                }
                if !in_assistant_turn {
                    s.assistant_turns += 1;
                    in_assistant_turn = true;
                }
            }
            _ => {}
        }
    }

    s
}

/// Pergunta real do usuário, ou None quando a linha é só resultado de
/// ferramenta, comando de barra, interrupção ou contexto injetado.
/// Mesmas regras de `parseClaudeCodeTranscript` (claudeCodeImport.ts).
fn user_question(content: &Value) -> Option<String> {
    let joined = match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => {
            let parts: Vec<&str> = blocks
                .iter()
                .filter_map(|b| match b["type"].as_str() {
                    Some("text") => b["text"].as_str().filter(|t| !t.is_empty()),
                    Some("image") => Some(IMAGE_PLACEHOLDER),
                    _ => None,
                })
                .collect();
            if parts.is_empty() {
                return None; // só tool_result
            }
            parts.join("\n\n")
        }
        _ => return None,
    };

    let cleaned = strip_reminders(&joined);
    let question = cleaned.trim();
    if question.is_empty() || NOT_A_QUESTION_PREFIXES.iter().any(|p| question.starts_with(p)) {
        return None;
    }
    Some(question.to_string())
}

/// Remove os blocos `<system-reminder>…</system-reminder>` do texto.
fn strip_reminders(text: &str) -> String {
    let mut cleaned = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find(REMINDER_OPEN) {
        cleaned.push_str(&rest[..start]);
        match rest[start..].find(REMINDER_CLOSE) {
            Some(end) => rest = &rest[start + end + REMINDER_CLOSE.len()..],
            None => {
                rest = "";
                break;
            }
        }
    }
    cleaned.push_str(rest);
    cleaned
}

/// true se a linha do assistente tem texto (blocos `thinking` e `tool_use` não contam).
fn has_assistant_text(content: &Value) -> bool {
    match content {
        Value::String(text) => !text.trim().is_empty(),
        Value::Array(blocks) => blocks.iter().any(|b| {
            b["type"].as_str() == Some("text")
                && b["text"].as_str().is_some_and(|t| !t.trim().is_empty())
        }),
        _ => false,
    }
}
