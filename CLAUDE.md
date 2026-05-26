# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Workspace

- **OS:** Windows 11, PowerShell
- **Language context:** Portuguese (Brazilian)
- **Git:** Configured globally as Cauap / gledson.caua10@gmail.com

---

## Projeto: Plantão CCM

Ferramenta de apoio ao plantão do CCM (Centro de Controle e Monitoramento) ferroviário. Funciona como diário de bordo digital: registra o que acontece no turno e gera a passagem de turno automaticamente.

**Stack:** PowerShell (`PlantaoCCM.ps1`) servindo uma SPA via `HttpListener` em `localhost:8770`. Frontend em HTML/CSS/JS puro na pasta `web/`. Persistência em arquivos JSONL na pasta `data/`.

**Cache:** servidor usa `Cache-Control: no-store`. Assets versionados com `?v=N` no HTML — incrementar N a cada mudança para forçar cache bust. Versão atual: `v=36` (app.js) / `v=21` (style.css).

**Turnos:**
- Manhã: 05:50 – 14:20
- Tarde: 14:00 – 22:30
- Noite: 22:20 – 05:58

---

## O que está funcionando hoje

### Core
- Detecção de turno por horário, plantonista via `$env:USERNAME`
- Catálogo com 17 rotinas recorrentes reais (SAF, MDW, Telecom, Wayside, PNs, etc.)
- Checklist de rotinas exclusivas por turno (1x/turno) com **prazos por item**
- Persistência em JSONL, estado recalculado a cada request
- Stagger determinístico por rotina: `(idHash % (intervaloMin/2))` min sobre `assuncaoTs` — evita que todas disparem juntas

### Layout
- Header com métricas: progresso do turno, hora de assunção, pendências, concluídos, relógio
- Grid 3 colunas iguais (`align-items: stretch`, `height: calc(100vh - 340px)`): **Pendente Agora** | **Em Andamento** | **Diário do Turno**
- Colunas com accent colorido no topo: azul / âmbar / roxo
- Listas internas com `flex: 1; overflow-y: auto`
- Mid-grid lado a lado: **Checklist do Turno** (50%) | **Informativos a Repassar** (50%)
- Bloco de Notas pessoal: painel deslizante pela direita, botão 📝 flutuante âmbar

### Pendente Agora
- Checkbox quadrado azul (preenchido = feito), vazio = pendente
- Subtítulo: `última HH:mm · ⊙ ~X min`
- Badge direita: `● em dia` / `● verificar` / `● atrasado Xmin`
- Botão ⚠ sempre visível em todos os itens
- `GRACE_MIN = 5` — tolerância antes de marcar "atrasado"
- Borda lateral por urgência: âmbar (verificar/vence em <5min), vermelho pulsante (atrasado)
- **Modo monitoramento** quando tudo em dia: header compacto "✓ Tudo em dia" + lista completa com countdown por rotina, cada linha clicável para verificação proativa
- **Re-verificação proativa**: clicar em qualquer linha abre modal "Verificação Proativa" com `[✓ Tudo OK]` / `[⚠ Problema]`
- "Marcar todas OK" → ghost danger com confirmação modal (some quando 0 pendentes)
- "Verificar agora" → botão primário (some quando 0 pendentes)

### Alertas
- Nível 1 (pendente): banner laranja + 1 bip
- Nível 2 (5 min após tolerância): banner + 2 bips + título piscando + borda laranja + card automático + notificação Edge
- Nível 3 (10 min): banner vermelho + 3 bips a cada 2 min + notificação Edge a cada 3 min
- `_alertFirstSeen` retroativo com desconto do `GRACE_MIN`
- Card de ação: OK / Com problema / Adiar 15min (formulário inline)
- Ronda perdida automática: `ronda_perdida` quando elapsed ≥ 2× intervalo

### Checklist do turno (prazos)
- Cada item pode ter `prazo` (HH:MM) e `tipoPrazo` (`ate` ou `apos`)
- Exibe "antes das HH:MM" ou "a partir das HH:MM" no item
- Quando prazo passou e item não feito: texto vermelho + borda vermelha
- Lógica de meia-noite para turno Noite (prazos 00:30, 03:00)

| Turno | Item | Prazo |
|---|---|---|
| Manhã | BI de Maletas | antes das 07:40 |
| Manhã | Planilha WAYSIDE | antes das 08:00 |
| Manhã | Matinal | a partir das 08:00 |
| Tarde | EOT | antes das 20:00 |
| Noite | Relatório DTQ | antes das 00:30 |
| Noite | Planilha THP | antes das 03:00 |
| Noite | Análise Intercâmbio | antes das 03:00 |

### Passagem recebida (handoff — antes de aceitar o turno)
- Tela pré-turno: `body.pre-turno` oculta todo o dashboard, exibe só o card de handoff
- Métricas: itens abertos, pendências, checklist pendente
- **Pendências** como checkboxes: ✓ Feito / Não consegui (com motivo obrigatório)
- **Informativos repassados**: lista com badge "turno X de Y · restam N"
- **Rondas em atraso** do turno anterior: lista com `+Xmin` e tag problema
- **Itens em aberto** do turno anterior
- **Checklist não realizado**
- Hora de assunção gravada ao aceitar (`horaAssuncao` / `assuncaoTs` / `assuncaoIso` no estado)

### Informativos e Pendências
- Card "Informativos a repassar": unifica herdados + criados no turno atual
  - Badge verde "Novo · N turno(s)" para criados agora — com botões ✏ Editar e × Remover
  - Badge âmbar "Herdado · turno X de Y" + botão "✓ Lido" para herdados (editáveis)
  - Pendências criadas neste turno: visíveis ao criador com opção "× Cancelar"
  - Botão `+ Informativo` no cabeçalho
- Botão "⌛ Deixar pendência" na nav: cria tarefa para o próximo plantonista

### Bloco de Notas
- Painel deslizante pela direita (botão 📝 fixo no canto)
- Notas pessoais do turno: não repassadas, não aparecem no handoff
- Edição inline (✏) + exclusão (×)
- Badge vermelho no botão quando há notas

### Wizard de Problema (modal redesenhado)
- Header com ⚠ + nome da rotina
- Severidade: Observação (azul) / Problema (laranja) / Crítico (vermelho)
- Chips de motivo: Falha de comunicação / Falha link / Falha / Leitura zerada / Leitura parcial / Outro
- Campo `motivo` gravado separadamente no evento JSONL
- Observação → ronda OK com nota (sem acionamento)
- Problema/Crítico → ronda problema + acionamento opcional (categoria/criticidade pré-preenchidos)

### Ações (nav rodapé — 3 botões)
- `⚡ Acionamento` | `⌛ Deixar pendência` | `→ Ver passagem`
- Modal acionamento com 2 abas: **Informativo** | **Acionamento**
- Categorias: SAF / MDW / DTQ / DDC / Telecom / PN / Falha / Falha Chave / Outros
- Encerrar "Em Andamento": abre modal pedindo observação final (opcional) antes de encerrar

### Em Andamento
- Última atualização sempre visível; histórico colapsável (scroll 120px)
- Escalada automática de criticidade por tempo sem atualização

### Diário do Turno (overhaul visual — Passo 1 implementado)
- Classes de categoria por evento: `ev-ronda-ok`, `ev-ronda-problema`, `ev-acionamento`, `ev-informativo`, `ev-adiamento`, `ev-sistema`
- Ícones por tipo: ✓ (ronda ok), ✕ (problema), ⚡ (acionamento), ✎ (informativo), ⌛ (pendência), ⊙ (adiamento), · (sistema)
- `ev-sistema`: itálico, 50% opacidade, parece rodapé
- Scrollbar personalizada (5px, cinza translúcido)
- Filtros como pílulas arredondadas
- Separadores de hora com linha horizontal

### Passagem de turno — estado atual

**Fluxo atual:**
- Clicar "→ Ver passagem" salva automaticamente no diário e **abre direto a página visual HTML** em nova aba (sem modal intermediário)

**Página visual HTML (`gerarPassagemHtmlDoc()`):**
- Gerada como blob URL, abre em nova aba, imprimível / Salvar PDF
- Seções: 👤 Dados do plantonista · 📡 SAF · 🖥 MDW · 📶 Telecom · 🚦 PN · ⚡ Acionamentos · 📋 Informativos/Pendências · ⚠ Pontos de Atenção · ✅ Checklist
- **FABs fixos** no canto inferior direito (como o bloco de notas):
  - 📋 roxo — "Copiar por campo": ativa modo formulário, cada seção ganha botão `📋 Copiar` no cabeçalho para colar no Forms; banner aparece no topo indicando modo ativo
  - ✏ cinza/azul — "Editar conteúdo": torna todo o `sec-body` `contenteditable`, permitindo ajustes antes de imprimir; banner no topo
  - 🖨 azul escuro — "Imprimir / Salvar PDF": FABs e banners somem na impressão
- Arquivo de exemplo com dados reais: `passagem-exemplo.html` (turno Thiago · 25/05/2026)

> ⚠️ **ATENÇÃO — passagem texto (modal antigo):**
> Antes existia um modal com duas abas — **📄 Completa** (texto puro) e **💬 WhatsApp/Email** (resumo gerado por `/api/resumo-passagem`). Esse modal foi removido do fluxo principal para simplificar: o botão "→ Ver passagem" agora vai direto ao HTML visual.
>
> As funções ainda existem no código: `_renderPassagemModal()`, `switchPassagemTab()`, `copiarPassagem()` e a rota GET `/api/passagem` (texto completo) e GET `/api/resumo-passagem` (resumo WhatsApp) ainda funcionam no PS1.
>
> **Se precisar restaurar:** em `verPassagem()`, substituir `abrirPassagemVisual()` pela chamada original a `api("/api/passagem", "GET")` + `_renderPassagemModal()`. Avaliar se vale manter as duas opções (modal texto + HTML visual) num único fluxo.

---

## O que falta — ver `ROADMAP.md`

1. **Integração com Forms** — fluxo atual: gerar passagem HTML → modo "Copiar por campo" → colar no Microsoft Forms campo a campo. Validar na prática e decidir se substitui ou complementa o Forms existente
2. **Diário overhaul** — Passos 2–6 pendentes (mesclar OK+ATRASO, colapsar adiamentos, divisor hora melhorado)
3. **Logo GR** — aguardando PNG com fundo transparente
4. **OneDrive** — último passo

## Execução sem terminal

Três arquivos na raiz do projeto:
- `Iniciar PlantaoCCM.vbs` — duplo-clique para subir servidor invisível
- `Parar PlantaoCCM.vbs` — para o servidor (porta 8770)
- `Iniciar com terminal.bat` — fallback de emergência com janela visível

Para inicialização automática: TI cria atalho do `.vbs` em `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\` no perfil de cada plantonista.

---

## Arquivos principais

| Arquivo | Papel |
|---|---|
| `PlantaoCCM.ps1` | Servidor + lógica de negócio (rotas API, persistência JSONL, estado, passagem) |
| `web/app.js` | Frontend: render de todas as seções, modais, ações |
| `web/index.html` | Estrutura HTML |
| `web/style.css` | Design cockpit escuro, tokens, responsivo |
| `web/logo.png` | Logo GR (fundo preto — substituir por transparente) |
| `passagem-exemplo.html` | Exemplo de passagem com dados reais (Thiago · 25/05/2026) — serve de referência visual |
| `Iniciar PlantaoCCM.vbs` | Inicia o servidor sem janela de terminal |
| `Parar PlantaoCCM.vbs` | Para o servidor (mata processo na porta 8770) |
| `Iniciar com terminal.bat` | Fallback com terminal visível (emergência) |
| `data/` | Logs JSONL por turno e `avisos.jsonl` |
| `ROADMAP.md` | Detalhamento do que falta |

---

## Convenções de código

- **Sem mock de dados** — frontend consome sempre `/api/state`
- **`asArray(x)`** — normaliza `{}` do PS para arrays
- **`estado`** — snapshot global; atualizado a cada 30s
- **`GRACE_MIN = 5`** — tolerância antes de "atrasado" (topo de `app.js`)
- **`_alertFirstSeen`** — retroativo descontando `GRACE_MIN`
- **`_probSeveridade`** — severidade do wizard de problema (global)
- **`_motivoChips`** — array de chips do wizard, fácil de editar
- **JSONL** — append-only; estado recalculado a cada request
- **`emAtraso` / `atrasoMin`** — acessar via `PSPropertyInfo.Value` no PS1
- **`@(Get-RepassesAtivos)`** — sempre envolver em `@()` no PS1
- **Versionamento de assets**: `?v=N` — incrementar a cada mudança

## Rotas da API (PlantaoCCM.ps1)

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/state` | Estado completo do turno |
| GET | `/api/passagem` | Passagem texto completo |
| GET | `/api/resumo-passagem` | Resumo WhatsApp/Email |
| POST | `/api/aceitar-turno` | Aceita handoff, grava `turno_aberto` |
| POST | `/api/evento` | Registra evento genérico no JSONL |
| POST | `/api/handoff` | Salva passagem no diário |
| POST | `/api/encerrar-item` | Encerra acionamento (obs opcional) |
| POST | `/api/aviso` | Cria aviso do posto |
| POST | `/api/arquivar-aviso` | Arquiva aviso |
| POST | `/api/repasse-concluido` | Marca informativo/pendência como lido/feito |
| POST | `/api/nao-feito-repasse` | Pendência não realizada (motivo obrigatório) |
| POST | `/api/apagar-nota` | Apaga nota do bloco |
| POST | `/api/editar-nota` | Edita nota do bloco |
| POST | `/api/editar-informativo` | Edita informativo herdado |
| POST | `/api/abrir-email` | Abre Outlook pré-preenchido via COM automation *(não usado no fluxo atual)* |

## Tipos de evento no JSONL

| Tipo | Descrição |
|---|---|
| `ronda` | Verificação (status: ok/problema, emAtraso, atrasoMin, motivo, obs) |
| `ronda_perdida` | Ronda não realizada (elapsed ≥ 2× intervalo) |
| `adiamento` | Snooze de rotina (adiMinutos, motivo) |
| `acionamento` | Item em andamento (itemId, desc, linha, categoria, criticidade) |
| `atualizar_acionamento` | Atualização de acionamento |
| `item_encerrado` | Encerramento de acionamento (obs opcional) |
| `informativo` | Repasse (repasse, repassarN, tipoRepasse: informativo/pendencia) |
| `informativo_editado` | Edição de informativo (repasseId, desc) |
| `exclusivo` | Checklist de turno marcado |
| `turno_aberto` | Turno aceito (plantonista, ts = hora de assunção) |
| `passagem` | Passagem de turno salva |
| `repasse_concluido` | Informativo/pendência marcado como lido/feito |
| `repasse_nao_feito` | Pendência não realizada (motivo obrigatório) |
| `aviso_criado` | Aviso do posto (persiste entre turnos) |
| `aviso_arquivado` | Remoção de aviso |
| `anotacao` | Nota pessoal do bloco de notas (notaId) |
| `anotacao_apagada` | Exclusão de nota (notaId) |
| `anotacao_editada` | Edição de nota (notaId, desc) |
