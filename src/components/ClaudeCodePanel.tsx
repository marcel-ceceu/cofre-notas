import { lazy, Suspense, useState } from "react";
import { VaultContextSummary } from "./VaultContextSummary";

const ImportClaudeCodeModal = lazy(() =>
  import("./ImportClaudeCodeModal").then((m) => ({
    default: m.ImportClaudeCodeModal,
  }))
);

type Props = {
  onImported: (dest: string) => void;
};

/** Aba Claude Code — importa as sessões locais do Claude Code para o cofre. */
export function ClaudeCodePanel({ onImported }: Props) {
  const [importOpen, setImportOpen] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="pane-head">
        <span className="pane-title">Claude Code</span>
      </div>

      <div className="space-y-3 px-3 py-3">
        <p className="text-[12px] leading-relaxed text-[var(--ink-muted)]">
          Lê as sessões locais do Claude Code deste computador, por período, e
          grava só as conversas válidas (pergunta sua + resposta em texto) como
          notas .md na pasta ClaudeCode\ do cofre.
        </p>

        <button
          type="button"
          onClick={() => setImportOpen(true)}
          className="tb-btn tb-btn--primary w-full justify-center text-center leading-snug"
        >
          Importar conversas válidas
        </button>

        <VaultContextSummary />
      </div>

      <Suspense fallback={null}>
        {importOpen && (
          <ImportClaudeCodeModal
            onClose={() => setImportOpen(false)}
            onImported={(dest) => {
              setImportOpen(false);
              onImported(dest);
            }}
          />
        )}
      </Suspense>
    </div>
  );
}
