# Plantão CCM

Diário de bordo digital para o plantão do **CCM (Centro de Controle e Monitoramento)** ferroviário.

Registra tudo que acontece no turno — verificações de rotina, acionamentos, informativos — e gera a **passagem de turno automaticamente** ao final.

![Exemplo de passagem de turno gerada pela ferramenta (dados fictícios)](docs/passagem-exemplo.png)

---

## Por que criei

No plantão do CCM o plantonista acompanha **17 rotinas de monitoramento** com intervalos diferentes (de 40 min a 8 h), registra acionamentos e, no fim do turno, precisa repassar tudo para o próximo colega. Fazer isso com anotações soltas e preencher a passagem à mão toma tempo e deixa coisas passarem.

O **Plantão CCM** centraliza o turno numa tela só: avisa quando cada rotina vence, guarda o histórico do que aconteceu e monta a passagem de turno pronta para revisar e enviar.

## Destaques técnicos

- **Servidor HTTP em PowerShell puro** (`HttpListener` do .NET) — roda em qualquer Windows corporativo, sem instalar nada e sem permissão de administrador.
- **Event sourcing com JSONL**: cada ação vira um evento gravado em modo *append-only*; o estado do turno é recalculado a partir dos eventos, então nada é sobrescrito e o histórico fica auditável.
- **Alertas em 3 níveis** que escalam sozinhos (banner → som → notificação do navegador), com tolerância configurável e espalhamento determinístico para as rotinas não vencerem todas juntas.
- **Handoff estruturado**: o próximo plantonista vê pendências, informativos e rondas atrasadas antes de aceitar o turno.
- **Frontend em HTML/CSS/JS puro**, sem frameworks.

> O arquivo `passagem-exemplo.html` e a imagem acima usam **dados fictícios**.

---

## Como iniciar

**Duplo clique em `Iniciar PlantaoCCM.vbs`** → servidor sobe invisível (sem janela preta).

Abrir no navegador: **http://localhost:8770**

Para encerrar: duplo clique em `Parar PlantaoCCM.vbs`.

> **Fallback:** caso o .vbs não funcione, use `Iniciar com terminal.bat` (abre com janela visível).

---

## Tecnologias

| Camada | Tecnologia |
|---|---|
| Servidor | PowerShell 5 + `HttpListener` (.NET nativo) |
| Frontend | HTML / CSS / JavaScript puro (sem frameworks) |
| Banco de dados | Arquivos JSONL locais (append-only) |
| Notificações | Web Notifications API + Web Audio API |

Sem instalação de dependências. Funciona em qualquer Windows corporativo.

---

## Turnos detectados automaticamente

| Turno | Início | Fim |
|---|---|---|
| Manhã | 05:50 | 14:20 |
| Tarde | 14:00 | 22:30 |
| Noite | 22:20 | 05:58 |

O plantonista é identificado pelo usuário Windows logado (`$env:USERNAME`). Sem login adicional.

---

## Rotinas monitoradas

| Rotina | Intervalo | Criticidade |
|---|---|---|
| SAF | 40 min | Leve |
| Alarme Telecomandada | 40 min | Crítico |
| Comunicações | 40 min | Médio |
| WAYSIDE | 48 min | Crítico |
| MDW | 80 min | Crítico |
| Telecom | 80 min | Médio |
| Termômetros | 80 min | Crítico |
| Zabbix WAYSIDE | 80 min | Crítico |
| PN BODOCO | 80 min | Crítico |
| PN Trem das Onze | 80 min | Crítico |
| Macro EOT | 80 min | Médio |
| THP | 80 min | Médio |
| RDS | 80 min | Médio |
| GLPI | 240 min | Médio |
| ACTWEB | 60 min | Leve |
| SGS | 480 min | Leve |
| SAP | 480 min | Médio |

---

## Checklist exclusivo por turno

| Turno | Item | Prazo |
|---|---|---|
| Manhã | BI de Maletas | até 07:40 |
| Manhã | Planilha WAYSIDE | até 08:00 |
| Manhã | Matinal | a partir das 08:00 |
| Tarde | EOT | até 20:00 |
| Noite | Relatório DTQ | até 00:30 |
| Noite | Planilha THP | até 03:00 |
| Noite | Análise Intercâmbio | até 03:00 |

---

## Sistema de alertas

| Nível | Quando | O que acontece |
|---|---|---|
| 1 | Rotina pendente | Banner laranja + 1 bip |
| 2 | +5 min sem verificar | Banner + card de ação + 2 bips + título piscando + notificação Edge |
| 3 | +10 min sem verificar | Bips a cada 2 min + notificação a cada 3 min |

O card de ação permite: **✓ Verificado OK** / **⚠ Com problema** / **⊙ Adiar 15 min**.

---

## Passagem de turno

Clicar em **→ Ver passagem** gera automaticamente uma página HTML com:

- Resumo por sistema (SAF, MDW, Telecom, PN)
- Todos os acionamentos do turno (abertos e encerrados)
- Informativos e pendências para o próximo plantonista
- Pontos de atenção e checklist

**Botões flutuantes na página:**
- 📋 **Copiar por campo** — cada seção ganha botão de copiar para colar no Microsoft Forms
- ✏ **Editar** — edição inline antes de imprimir
- 🖨 **Imprimir / Salvar PDF**

---

## Estrutura de arquivos

```
PlantaoCCM.ps1          → Servidor + lógica de negócio
web/
  index.html            → Estrutura HTML
  app.js                → Toda a lógica de frontend
  style.css             → Design cockpit escuro
  logo.png              → Logo GR
data/                   → Logs JSONL por turno (não versionado)
passagem-exemplo.html   → Exemplo de passagem (dados fictícios)
Iniciar PlantaoCCM.vbs  → Inicia servidor sem janela
Parar PlantaoCCM.vbs    → Para o servidor
Iniciar com terminal.bat→ Fallback com janela visível
CLAUDE.md               → Documentação técnica completa
ROADMAP.md              → Próximos passos
```

---

## API

| Método | Rota | Descrição |
|---|---|---|
| GET | `/api/state` | Estado completo do turno |
| GET | `/api/passagem` | Passagem em texto |
| GET | `/api/resumo-passagem` | Resumo para WhatsApp/Email |
| POST | `/api/aceitar-turno` | Aceita handoff, inicia turno |
| POST | `/api/evento` | Registra evento no JSONL |
| POST | `/api/handoff` | Salva passagem no diário |
| POST | `/api/encerrar-item` | Encerra acionamento |
| POST | `/api/aviso` | Cria aviso do posto |
| POST | `/api/arquivar-aviso` | Arquiva aviso |
| POST | `/api/repasse-concluido` | Marca informativo como lido |
| POST | `/api/nao-feito-repasse` | Pendência não realizada |
| POST | `/api/apagar-nota` | Apaga nota do bloco |
| POST | `/api/editar-nota` | Edita nota do bloco |
| POST | `/api/editar-informativo` | Edita informativo herdado |

---

## Dados

Cada turno gera um arquivo em `data/`:

```
data/turno-2026-05-25-T.jsonl   (Tarde)
data/turno-2026-05-25-M.jsonl   (Manhã)
data/turno-2026-05-25-N.jsonl   (Noite)
data/avisos.jsonl               (Avisos do posto — persiste entre turnos)
```

Cada linha é um evento JSON independente, nunca sobrescrito.  
A pasta `data/` está no `.gitignore` — logs reais não são versionados.
