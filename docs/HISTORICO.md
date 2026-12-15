# Histórico — Cofre de Notas (leitor Obsidian / vault Markdown)

## Identificação do projeto

| Item | Valor |
|------|--------|
| **Pasta canónica (workspace)** | `2606_COFRENOTAS-LeitorNotasObsidianAPP/` |
| **Nome do app (UI / instalador)** | Cofre de Notas |
| **Repositório GitHub** | [marcel-ceceu/cofre-notas](https://github.com/marcel-ceceu/cofre-notas) |
| **Stack** | Tauri 2 + Vite + React 18 + Tailwind 4 |
| **Versão atual** | **0.17.0** (tag `v0.17.0`) |
| **Auto-update** | GitHub Releases + `latest.json` + `UpdateBanner` |

> O **nome da pasta local** segue a convenção `2606_*` do workspace. O **repo remoto** e o **identificador Tauri** (`com.marcel.cofre-notas`) mantêm-se `cofre-notas` para não quebrar releases nem updates já instalados.

---

## Entradas de histórico

### 15/12/2026 — v0.17.0: Importar Claude Code

Novo ícone "Claude Code" no rail: lê as sessões locais (`~\.claude\projects`), filtra por período (última alteração), grava só conversas válidas em `ClaudeCode\` com `origem: CLAUDECODE` e mostra log em tempo real (`claude_code.rs`, `claudeCodeImport.ts`, `runClaudeCodeImport.ts`, `ImportClaudeCodeModal.tsx`, `ImportLog.tsx`). Detalhe em `PASTAS-CONVERSAS.md`.

### 11/11/2026 — v0.16.0: base do cofre sai do D e vai para `C:\CofreNotasMsgm`

**Mudança:** as duas pastas fixas foram para o disco C, lado a lado: o cofre (`D:\2606VAULT-ClaudeConversasOF-v2` → `C:\CofreNotasMsgm\Cofre`) e os originais (`D:\915_CofreNotas-Conversas` → `C:\CofreNotasMsgm\Originais`, mesmas subpastas `1_Chatgpt`, `2_ClaudeWeb`, `3_Cursor`). Trocado em `dest.ts`, `chatgpt.rs`, `chatgpt_export.js`, `capabilities/chatgpt.json`, comentários, README e `PASTAS-CONVERSAS.md`. Os dados foram copiados com robocopy (5.213 + 326 arquivos, zero falhas); o D ficou intacto como cópia de segurança.

**Cofre lembrado:** quem abria o cofre no D passa a abrir o mesmo cofre no C sozinho — `loadLastVaultHandle` passa o caminho salvo por `migrarCaminhoAntigo` (`dest.ts`, testado em `dest.test.ts`). Assim o disco D pode sair.

**Atenção:** no Chrome, o exportador lembra a pasta escolhida da última vez — clique em **Alterar pasta** e escolha `C:\CofreNotasMsgm\Originais\1_Chatgpt`.

---

### 06/11/2026 — botão "Copiar script do exportador" (saiu na v0.16.0)

**Contexto:** colar o script no Console do Chrome passa a ser o método oficial de baixar as conversas do ChatGPT. Antes, para copiar o script era preciso um comando no PowerShell.

**Mudança:** o painel **Importar** ganhou o botão **Copiar script do exportador**. Ele copia o mesmo `src-tauri/chatgpt_export.js` que o Cofre injeta na janela interna. O arquivo é carregado só no clique (`scriptExportador.ts`, `?raw`), num pedaço separado de 32 kB. O passo "Baixar" do painel agora explica o caminho no Chrome: F12 → Console → Ctrl+V → Enter, `allow pasting` na 1ª vez e a pasta `1_Chatgpt`.

**Validação:** `scriptExportador.test.ts` confere que o texto é igual ao arquivo (118/118 no vitest). `e2e/copiar-script-chatgpt.spec.ts` clica no botão no navegador headless e lê a área de transferência: o conteúdo é o exportador inteiro (com CRLF virando LF). `tsc -b` e `npm run build` passaram limpos.

---

### 06/11/2026 — v0.15.0: conversas do ChatGPT no cofre

Release da entrada abaixo: o botão **Importar → Levar conversas do ChatGPT para o cofre** passa a existir no app instalado. Motivo: a busca por "azulzinha" não achava a conversa "Identificar cobrança Fiserv". Ela estava baixada em `1_Chatgpt` (326 arquivos), mas o cofre tinha 0 notas do ChatGPT, porque a v0.14.1 não tinha esse passo.

---

### 05/11/2026 — pasta fixa das conversas originais (saiu na v0.15.0)

**Contexto:** baixar as conversas do ChatGPT e passar pelo mesmo processo do Claude (baixar → conferir duplicatas → limpeza). O exportador do ChatGPT pedia uma pasta a cada exportação (ou caía em Downloads), e o ZIP do Claude só era procurado em Downloads.

**Mudança:** raiz fixa `D:\915_CofreNotas-Conversas` com `1_Chatgpt`, `2_ClaudeWeb`, `3_Cursor` (`dest.ts`: `CONVERSAS_ROOT`, `conversasDir()`). Comando Rust `salvar_conversa_chatgpt` grava o `.md` em `1_Chatgpt` e só aceita nome `.md` simples. O exportador (1.0.2-tauri) usa esse comando quando roda dentro do Cofre. `build.rs` passou a ter manifesto de comandos do app: `default.json` libera os 3 comandos da janela principal, e `capabilities/chatgpt.json` libera só `salvar_conversa_chatgpt` para a janela `chatgpt` em `https://chatgpt.com/*`. `findLatestExportZips` procura primeiro em `2_ClaudeWeb` e depois em Downloads. Padrão e fluxo em `docs/PASTAS-CONVERSAS.md`.

**Exportador 1.1.0:** o período deixa de ser só 7/30 dias e passa a ter campos De/Até, com atalhos 7/30/90 dias, último ano e Tudo. O mesmo arquivo cola no Console do Chrome; avisa se já estiver carregado. Validado com simulação em Node (DOM e API do chatgpt.com falsos): filtro De/Até, atalhos, período inválido, Diagnosticar sem salvar, nomes dos arquivos. Ainda não rodou no chatgpt.com real.

**Exportador 1.2.0:** o painel vira um popup centralizado que abre assim que o script roda (✕ fecha, ⬇ GPT reabre). Diagnosticar deixa de converter uma amostra de 3 e passa a listar a quantidade, o tempo estimado e o nome/data de cada conversa do período, sem abrir nenhuma. Caracteres invisíveis das regras de citação viraram escapes `\u` (mesmo comportamento), para o script poder ser copiado de qualquer lugar sem quebrar.

**Exportador 1.3.0 (padrão do Cofre, duplicatas, conferência):** o `.md` sai no padrão do Cofre — `title/origem: CHATGPT/uuid/created/updated` e turnos `## 👤 You *(hora)*` / `## 🤖 ChatGPT *(hora)*`, iguais aos do Claude. `cortesias.ts` passa a reconhecer `ChatGPT` no cabeçalho de turno e `detectOrigem` devolve `CHATGPT`. Antes de exportar, o script lê o cabeçalho dos arquivos da pasta: idêntica (mesmo uuid e updated, já no padrão) é ignorada com aviso; alterada (ou ainda no formato antigo) é regravada no mesmo arquivo; nova ganha `AAAA-MM-DD-titulo-id8.md` com a data de criação. Diagnosticar mostra o aviso e a lista. Depois de exportar, uma conferência mostra aprovadas e reprovadas, com o motivo. No Chrome a pasta escolhida fica guardada (IndexedDB) e "Alterar pasta" troca; no Cofre, o comando novo `listar_conversas_chatgpt` (liberado só para a janela `chatgpt`) dá a lista para as duplicatas. Validação: `chatgptExport.test.ts` (11 casos: roda o script real e passa a saída por `headerStatus`, `detectOrigem` e `removeCortesias`), 109/109 no vitest, `tsc -b`, `cargo test` (6 casos) e simulação do fluxo do Chrome em Node (pasta e API falsas). Ainda não rodou no chatgpt.com real.

**ChatGPT no cofre (passos 2 e 3 no app):** painel **Importar** → **Levar conversas do ChatGPT para o cofre** (`ImportChatgptModal`). Lê os `.md` de `1_Chatgpt` sem alterar nenhum, confere e grava em `ChatGPT\` dentro do cofre (`CHATGPT_SUBDIR`). A conferência (`chatgptImport.ts`, funções puras) aceita o padrão do Cofre e converte o formato antigo do exportador (1.0–1.2: `id/titulo/alterado` + `### Você —`) para exatamente o que o 1.3.0 grava, para não ser preciso exportar tudo de novo. Também mostra:
- **duplicata** na pasta: mesma conversa em dois arquivos, fica o `updated` mais novo;
- **nova / alterada / já no cofre**: uuid + `updated`, mesma regra do Claude e do Cursor;
- **fora do padrão**, com o motivo;
- **vazia**;
- **aviso** quando não há resposta do ChatGPT.

A gravação (`runChatgptImport.ts`) tira as cortesias e mantém um arquivo por conversa, com nome `{data de criação}-{título}.md` como no Claude. O botão "Baixar pela janela do app" abre o exportador interno. `joinWin` foi para `dest.ts`.

Validação:
- **vitest:** `chatgptImport.test.ts` tem 8 casos. Um deles mostra que o formato antigo convertido é idêntico à saída do exportador real. Ficou 117/117 no total, e o `tsc -b` passou limpo.
- **Dados reais (293–295 arquivos, todos no formato 1.2.0):**
  - os 293 viraram o padrão, com os 3.481 turnos mantidos e nomes únicos;
  - a limpeza tirou 11 turnos que eram só cortesia, e 10 conversas ficaram com o aviso "sem resposta";
  - o fluxo completo com o I/O simulado em Node gravou 295;
  - na 2ª rodada, as 295 deram "já no cofre" e nada foi gravado;
  - a conversa alterada foi regravada no mesmo arquivo, e os originais não mudaram.
- **Não validado:** a tela no app.

**E2E do Claude Web realinhado:** os 11 casos de `e2e/import-claude.spec.ts` falhavam desde o modal de 4 passos (v0.14.0), não por esta mudança. Três pontos tinham mudado:
- O `conversations-000.zip` saiu da introdução. O caso (g) agora confere o passo 2 (`conversations-*.zip`) e o passo 3 (`conversations-000.zip`).
- O botão "Importar" ganhou "↵" no nome. O teste agora procura pelo começo do nome, `/^Importar/`.
- "conversão concluída" aparecia duas vezes. O teste agora espera "conversão concluída com sucesso".

**Falta:** exportar respostas que vêm por ferramenta (imagem gerada, pesquisa aprofundada).

---

### 04/11/2026 — v0.14.1: app voltou a abrir (janela não nasce mais oculta)

**Problema:** ao clicar no atalho, o app não abria. O processo subia e ficava rodando sem janela, sem erro visível. Falhava também a 0.13 e com o perfil do WebView2 limpo. O outro app Tauri da máquina, que tem as mesmas versões de tauri/wry, abria normalmente.

**Causa:** com a janela criada oculta (`visible: false`), o WebView2 156 recusava o primeiro `AddScriptToExecuteOnDocumentCreated` com `0x80070578` ("identificador da janela inválido"). O wry devolve o erro e o Tauri só registra `failed to create webview` no `log`. Na release não havia logger ativo nesse momento, porque o plugin de log só entrava no `.setup()`, depois da criação da janela. Então o erro sumia e o processo ficava vivo sem janela. O ponto exato foi achado com uma cópia instrumentada do wry.

**Mudança:** `tauri.conf.json`: a janela nasce visível, com `backgroundColor` `#f7f6fb` (fundo do app) para não piscar. `lib.rs`: `tauri_plugin_log` é registrado no builder, antes de qualquer janela, também na release. Falhas de criação de janela agora ficam em `%LOCALAPPDATA%\com.marcel.cofre-notas\logs\Cofre de Notas.log`. O `show()` do front e o fallback de 2,5 s ficam como seguro.

---

### 19/10/2026 — v0.14.0: paridade PWA e importação Claude

**Mudança:** o PWA e o app instalado passam a oferecer as mesmas ações. A exportação no navegador baixa o arquivo. A importação do Claude ganha o manifesto e o painel web. Entra o script de transcrição da semana. O AbrirServer segue o modelo PORTFREE.

---

### 05/10/2026 — v0.13.0: Importar Claude no novo formato de export (`conversations-000.zip`) e leitura em fluxo

**Contexto:** no fim de ago/2026 o export do Claude.ai mudou. Antes vinha `data-<id>-…-batch-0000.zip` com `conversations.json` + `projects/` + `memories.json` + `users.json`; agora vem `conversations-000.zip` (partes `-001`…; o navegador salva repetidos como `conversations-000 (1).zip`) só com `conversations.json`. Três problemas: (1) a auto-detecção em Downloads só procurava `data-*.zip`; (2) o histórico completo chega a **711 MB** de `conversations.json` (1290 conversas) — acima do limite de string do V8, o pipeline antigo (`unzipSync` + `strFromU8` + `JSON.parse`) quebrava com *"Cannot create a string longer than 0x1fffffe8 characters"*; (3) surgiu o bloco `injected_prompt_block` (snapshot da memória do usuário nas mensagens humanas) — já era descartado (só blocos `text` viram nota), agora com teste.

**Mudança:** `lib/import/exportStream.ts` — leitura em fluxo: o .zip chega aos pedaços (desktop: `FileHandle` do plugin-fs; navegador: `Blob.slice`), é descompactado com `fflate.Unzip` e o array JSON é fatiado em bytes (`JsonObjectSplitter`); cada conversa vira nota na hora (`ConversationCollector`, dedupe por uuid igual ao antigo) e o JSON bruto é descartado. Validação do .zip lê só o diretório central (`listZipEntryNames`, com ZIP64) — instantânea, sem descompactar. `lib/import/exportFiles.ts` — escolha do export mais recente (formato novo e antigo; partes do mesmo export agrupadas numa janela de 1 h). `ImportResult.failed` lista .zip que não puderam ser lidos (aviso âmbar no modal, em vez de "sucesso com 0 conversas"). Textos do modal/painel citam `conversations-000.zip`. Capability ganhou `fs:allow-open`, `fs:allow-read`, `fs:allow-seek`. `zip.ts`, `parseConversations` e `dedupeByUuid` saíram (sem uso). Achados da revisão multi-agente, corrigidos: cortesias recompilava 119 regex por trecho — agora cache por lista + atalho exato (palavras fora das cortesias > 2 letras ⇒ não é cortesia): 1266 notas reais de ~15–20 s para 3,4 s, saída idêntica; o laço do navegador devolve a vez à tela a cada 20 notas; `putAll` (IndexedDB) rejeita no `abort` (cota estourada travava o modal); nome de cópia do Firefox (`conversations-000(1).zip`, sem espaço) reconhecido; parte auto-detectada inválida aparece como "Ignorado(s)".

**E2E (novo):** Playwright 1.62.1 headless (`npm run test:e2e`, Vite na porta 5180; `--grep @grande` / `--grep-invert @grande`). `e2e/import-claude.spec.ts` + fixtures no layout real do export (cabeçalho local ZIP64 do `conversations-000.zip`, ordem real das entradas do antigo, JSON no estilo `json.dumps`). No código antigo: 8 ok, 2 falhas esperadas — texto `data-*.zip` e o export de 647 MB, que no navegador **não dava erro**: o `TextDecoder` devolvia string vazia e o modal mostrava "concluída" com **0 conversas**.

**Validação:** `npm test` (92 casos), `tsc -b`, `tsc -p e2e/tsconfig.json`, `vite build`, `cargo check` (ACL gerada com as 3 permissões novas), `npm run test:e2e` (11/11, export de 647 MB em 8,2 s no Chromium). Testes temporários (apagados) sobre os exports reais de Downloads: agosto (98) e setembro (106) com notas **idênticas** às do pipeline antigo; export de 711 MB lido em 6,7 s (1290 conversas, ~500 MB de RSS), onde o antigo estoura; cortesias nova = antiga nas 1266 notas reais. O caminho desktop (FileHandle do Tauri) não tem E2E — validado por tipos, ACL e revisão.

---

### 04/10/2026 — v0.12.0: busca dentro da nota (lupa flutuante / Ctrl+F)

**Contexto:** a busca global filtra a lista e realça termos, mas não havia como procurar um trecho **dentro** da nota aberta nem navegar entre as ocorrências. Ctrl+F caía no find nativo do WebView2.

**Mudança:** lupa flutuante no canto superior direito da nota (`NoteFind` + `NoteFindBar`); ao clicar ou com Ctrl+F vira a barra: input, contador "N de M", anterior/próxima (Shift+Enter / Enter), fechar (Esc). Comparação sem distinguir maiúsculas nem acentos ("acao" acha "ação"), substring literal — lógica pura em `lib/noteFind.ts` (`foldText` com mapa de posições para o texto original, `findMatches`, `stepIndex`). O termo vai para a store (`findTerm`); enquanto ativo, o viewer mostra só os `<mark class="hl-find">` da busca na nota (suprime o realce global) e a régua de ticks passa a acompanhá-lo. Navegação é imperativa sobre o DOM (classe `hl-find--current`, âmbar, + `scrollIntoView`), sem re-parsear o markdown a cada Enter; termo com debounce de 150 ms. De quebra: `highlight.tsx` deixou de aninhar `<mark>` dentro de `<mark>` (`li > p`, `p > code` duplicavam ocorrências) e o `wrap` do viewer passou a repassar as props originais (`className` de `code`, `align` de `td`) sem vazar o `node` do react-markdown. `SearchIcon` extraído para `icons.tsx`.

**Validação:** `npm test` (50 casos: 23 em `noteFind.test.ts`, 12 em `highlight.test.ts`, 15 do Cursor), `tsc -b`, `vite build`, `npx tauri build --no-bundle` (release local).

---

### 19/09/2026 — v0.11.1: hotfix — app abria com a janela invisível

**Contexto:** após atualizar para a 0.11.0 o app "não abria": o processo `app.exe` ficava vivo com a janela `Cofre de Notas` oculta. A janela nasce com `visible: false` (commit de julho "janela sem flash branco", que nunca tinha virado release) e o `main.tsx` chama `getCurrentWindow().show()` — mas `core:window:default` **não inclui `allow-show`**, o ACL nega e o `.catch` engole o erro. Reproduzido com o exe release local (`EnumWindows` → `Tauri Window vis=False`) e confirmado no `acl-manifests.json` gerado pelo build.

**Mudança:** `core:window:allow-show` na capability + fallback no Rust (`lib.rs` setup: 2,5 s depois, se a janela ainda estiver oculta, `show()`), para nunca mais depender só do JS.

**Validação:** `cargo check`, `npm run build`; exe release local aberto e enumerado → janela visível.

---

### 19/09/2026 — v0.11.0: badge de versão + "Buscar atualizações"

**Contexto:** o app só avisava de versão nova ao abrir; não dava para ver qual versão estava instalada nem forçar a checagem (padrão já existente no VENDASMODULO).

**Mudança:** badge `vX.Y.Z` na toolbar (`VersionBadge`, versão vem do `package.json` via `define` do Vite → `APP_VERSION`). Clique = checagem manual pelo updater: mostra "nova versão disponível" (com instalar/reiniciar), "já está na versão mais recente", ou erro de rede; no navegador avisa que é só no desktop. O `UpdateBanner` também recheca sozinho a cada 4h com o app aberto.

**Validação:** `npm test`, `tsc -b`, `vite build`, `cargo check`.

---

### 19/09/2026 — v0.10.0: Importar do Cursor

**Contexto:** as conversas do Cursor IDE ficam só em `~\.cursor\projects\...\agent-transcripts\<uuid>\<uuid>.jsonl` (919 principais na máquina do Marcel) e não entravam no cofre.

**Mudança:** botão **Importar do Cursor** no painel Importar (só desktop). Comando Rust `scan_cursor_transcripts` inventaria os transcripts em 1 IPC; o app compara com `<cofre>\Cursor\` por `uuid` + `updated` (nova / alterada / já no cofre), o utilizador marca o que quer e o app grava `.md` só com o diálogo (sem `tool_use` nem contexto injetado), `origem: CURSOR`, título derivado da 1ª pergunta. `state.vscdb` (SQLite) não é lido. Subagentes ficam de fora. Testes unitários do parser com vitest (`npm test`).

**Validação:** `npm test` (15 casos), `tsc -b`, `cargo check`/`clippy`; conversão de 4 transcripts reais (pequeno/médio/grande) sem tags residuais. Além disso, o script `2605-202606-AbrirServerPowerShell.ps1` passou a apontar para a pasta canónica.

---

### 20/07/2026 — v0.9.2: marcadores amarelos na barra de rolagem

**Contexto:** com busca ativa, os `<mark>` no viewer não tinham overview na scrollbar.

**Mudança:** faixa de ticks amarelos (overview ruler) na borda direita do viewer — um traço por ocorrência; clique salta ao trecho. Demo em `docs/demo-scrollbar-markers.html`.

**Validação:** abrir nota com matches → ticks na direita; clicar → scroll ao highlight.

---

### 29/06/2026 10:23 Segunda — reorganização de pastas no workspace

**Contexto:** existiam três cópias locais do mesmo app apontando para o mesmo GitHub.

| Pasta (antes) | Estado | Ação |
|---------------|--------|------|
| `cofre-notas/` | v0.8.0, clone canónico | Substituída pela pasta com nome oficial |
| `2605_APPLEITOR_LeitorNotasPC/` | v0.7.0, clone duplicado e desatualizado | **Removida** |
| `2606_COFRENOTAS-LeitorNotasObsidianAPP/` | — | **Pasta canónica** a partir desta data |

**Decisões:**

- Manter **uma só** cópia de desenvolvimento: `2606_COFRENOTAS-LeitorNotasObsidianAPP/`.
- **Não** renomear o repositório GitHub nem o `productName` / `identifier` do Tauri.
- Publicação de releases continua via `publicar.ps1` e tag `v*` no repo `marcel-ceceu/cofre-notas`.

**Validação:** após limpeza, só deve existir `2606_COFRENOTAS-LeitorNotasObsidianAPP/`; `git log -1` → `de68091` (v0.8.0).

---

## Releases (resumo funcional)

| Versão | Data (release) | Destaques |
|--------|----------------|-----------|
| **0.17.0** | 15/12/2026 | Importar Claude Code: sessões locais por período, só conversas válidas, notas em `ClaudeCode\` com `origem: CLAUDECODE`, log em tempo real |
| **0.14.1** | 04/11/2026 | Correção: o app voltou a abrir (a janela oculta fazia o WebView2 falhar com 0x80070578); log ativo desde o início, também na release |
| **0.14.0** | 19/10/2026 | Paridade PWA e app instalado, importação Claude com manifesto, script de transcrição da semana |
| **0.13.0** | 05/10/2026 | Importar Claude no export novo (`conversations-000.zip`, partes -001…): leitura em fluxo (export de 711 MB), validação pelo diretório central, aviso de .zip corrompido, cortesias ~5× mais rápida; E2E Playwright |
| **0.12.0** | 04/10/2026 | Busca dentro da nota: lupa flutuante / Ctrl+F, sem maiúsculas/acentos, contador N de M, Enter/Shift+Enter, ocorrência atual em âmbar |
| **0.11.1** | 19/09/2026 | Hotfix: janela invisível ao abrir (ACL sem `window:allow-show` + fallback de `show()` no Rust) |
| **0.11.0** | 19/09/2026 | Badge de versão na toolbar + "Buscar atualizações" manual; rechecagem automática a cada 4h |
| **0.10.0** | 19/09/2026 | Importar do Cursor: scan Rust dos transcripts, seleção com anti-duplicata, notas em `Cursor\` com `origem: CURSOR` |
| **0.9.2** | 20/07/2026 | Overview ruler: ticks amarelos na rolagem do viewer (matches da busca) |
| 0.9.1 | — | (patch) |
| 0.9.0 | — | Import web / PWA |
| **0.8.0** | 29/06/2026 | Destino padrão `Desktop\CAIXA DE ENTRADA\notas`; exportar rápido (selecionadas / todos pesquisados) |
| 0.7.0 | 19/06/2026 | Exportar a partir de lista colada de caminhos |
| 0.6.0 | 19/06/2026 | Seleção múltipla nos resultados; menu «Copiar caminhos» |
| 0.5.0 | — | Operadores de busca (E, OU, excluir, frase, `title:` / `body:`) |
| 0.4.0 | — | Busca por conteúdo com snippet; sidebar ajustável |
| 0.3.0 | — | Importar / exportar conversas Claude |
| 0.2.0 | — | Novo logo (cristal) + favicon |
| 0.1.0 | — | Leitor Markdown, busca configurável, auto-updater |

---

## Documentos relacionados

- `docs/PLANO-IMPORTAR-CONSOLIDAR.md` — plano de absorver VaultHub no app desktop
- `publicar.ps1` — criar tag e disparar release no GitHub Actions
