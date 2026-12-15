import { useEffect, useRef, useState } from "react";
import { copyToClipboard } from "../lib/copyResults";
import {
  logToText,
  type ImportLogLine,
  type ImportLogNivel,
} from "../lib/import/importLog";

type Props = {
  lines: ImportLogLine[];
  /** true enquanto há trabalho rodando (mostra o indicador pulsando). */
  running?: boolean;
};

const NIVEL_CLASS: Record<ImportLogNivel, string> = {
  info: "text-zinc-300",
  ok: "text-emerald-400",
  aviso: "text-amber-300",
  erro: "text-red-400",
};

const COPIED_FEEDBACK_MS = 2000;

/** Log em tempo real das importações: `HH:MM:SS ETAPA texto`, cor por nível. */
export function ImportLog({ lines, running = false }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight });
  }, [lines]);

  async function handleCopy() {
    await copyToClipboard(logToText(lines));
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS);
  }

  return (
    <div className="shrink-0 space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-zinc-800">
          {running && (
            <span className="mr-1.5 inline-block h-2 w-2 animate-pulse rounded-full bg-violet-500 align-middle" />
          )}
          Log
          <span className="ml-1.5 font-normal tabular-nums text-zinc-500">
            {lines.length} linha(s)
          </span>
        </span>
        <button
          type="button"
          onClick={handleCopy}
          disabled={lines.length === 0}
          className="rounded border border-zinc-300 px-2 py-0.5 text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
        >
          {copied ? "Copiado!" : "Copiar log"}
        </button>
      </div>
      <div
        ref={boxRef}
        className="h-36 overflow-y-auto rounded border border-zinc-800 bg-zinc-900 p-2 font-mono text-[11px] leading-relaxed"
      >
        {lines.map((l) => (
          <p key={l.id} className={`whitespace-pre-wrap break-all ${NIVEL_CLASS[l.nivel]}`}>
            <span className="text-zinc-500">{l.hora}</span>{" "}
            <span className="font-semibold">{l.etapa}</span> {l.texto}
          </p>
        ))}
      </div>
    </div>
  );
}
