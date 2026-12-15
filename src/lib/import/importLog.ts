/**
 * Log em tempo real das importações — tipos e helpers puros.
 * O componente que mostra as linhas é `components/ImportLog.tsx`.
 */

export type ImportLogNivel = "info" | "ok" | "aviso" | "erro";

/** Callback que o orquestrador chama a cada passo. */
export type ImportLogFn = (nivel: ImportLogNivel, etapa: string, texto: string) => void;

export type ImportLogLine = {
  id: number;
  /** HH:MM:SS (hora local) */
  hora: string;
  nivel: ImportLogNivel;
  etapa: string;
  texto: string;
};

/** Teto de linhas mantidas na tela; ao passar, saem as mais antigas. */
export const IMPORT_LOG_MAX_LINES = 600;

export function horaAgora(): string {
  return new Date().toLocaleTimeString("pt-BR", { hour12: false });
}

/** Devolve uma NOVA lista com a linha no fim, respeitando o teto. */
export function appendLogLine(prev: ImportLogLine[], line: ImportLogLine): ImportLogLine[] {
  return prev.length >= IMPORT_LOG_MAX_LINES
    ? [...prev.slice(prev.length - IMPORT_LOG_MAX_LINES + 1), line]
    : [...prev, line];
}

export function formatLogLine(l: ImportLogLine): string {
  return `${l.hora} ${l.etapa} ${l.texto}`;
}

export function logToText(lines: ImportLogLine[]): string {
  return lines.map(formatLogLine).join("\n");
}
