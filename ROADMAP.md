# Roadmap — Plantão CCM

## O que está pronto

### Core e persistência
- Detecção de turno por horário (Manhã / Tarde / Noite)
- Catálogo com 17 rotinas reais do plantão geral
- Checklist das rotinas exclusivas por turno com prazos por item
- Registro de eventos: rondas, acionamentos, informativos, encerramento, avisos do posto
- Persistência em JSONL; estado recalculado a cada request

### Interface principal
- Header com métricas ao vivo + hora de assunção
- Grid 3 colunas: Pendente Agora | Em Andamento | Diário do Turno
- Mid-grid lado a lado: Checklist (50%) | Informativos a Repassar (50%)
- Bloco de Notas pessoal (painel deslizante, botão 📝 flutuante)

### Pendente Agora
- Checkbox quadrado azul (feito) / vazio (pendente)
- Modo monitoramento quando tudo em dia: lista completa clicável para verificação proativa
- Re-verificação proativa: clicar em qualquer rotina abre modal OK/Problema
- Tolerância 5 min (GRACE_MIN), borda lateral por urgência
- "Marcar todas OK" com confirmação; "Verificar agora" como primário

### Alertas
- 3 níveis: banner / card automático / crítico com repetição
- Notificações nativas Edge/Chrome
- Ronda perdida automática

### Passagem recebida (handoff)
- Pendências como checkboxes (✓ Feito / Não consegui + motivo)
- Informativos repassados com contagem de turnos restantes
- Rondas em atraso do turno anterior
- Itens em aberto e checklist não realizado

### Informativos e Pendências
- Card unifica herdados + criados no turno; editar e remover informativos do turno
- Botão "⌛ Deixar pendência" para tarefas ao próximo plantonista

### Wizard de Problema
- Severidade: Observação / Problema / Crítico
- Chips: Falha de comunicação / Falha link / Falha / Leitura zerada / Leitura parcial / Outro
- Campo `motivo` gravado separadamente no JSONL

### Passagem de turno
- Passagem completa: seções por categoria, PONTOS DE ATENÇÃO, motivo visível
- Passagem resumo WhatsApp/Email: seções por sistema + todos acionamentos (abertos e encerrados com atualizações) + para o próximo
- Auto-salva ao abrir; modal com abas 📄 Completa / 💬 WhatsApp/Email

### Diário do Turno
- Overhaul visual Passo 1: ícones e categorias por tipo de evento
- Scrollbar personalizada; filtros pílula; separadores de hora

---

## O que falta construir

### 1. Diário overhaul — Passos 2 a 6

- **Passo 2**: mesclar OK + ATRASO em uma linha só
- **Passo 3**: colapsar adiamentos repetidos da mesma demanda
- **Passo 4**: "Sem motivo" como sufixo discreto, não badge
- **Passo 5**: divisor de hora como linha de timeline
- **Passo 6**: CSS consolidado

---

### 2. Envio automático de email para gerência via Office 365

> Ideia aprovada — pensar antes de implementar.

**Contexto:**
- Hoje: plantonista preenche Microsoft Forms manualmente → Forms envia email automático para gerência
- Problema: dados do Forms já estão todos no sistema, é trabalho duplicado
- A empresa usa Office 365

**Solução planejada:**
- Eliminar o Forms completamente
- Nosso sistema envia o email diretamente para a gerência via PowerShell + Office 365 / SMTP
- Botão "📧 Enviar para gerência" no modal de passagem
- Email formatado com os dados reais do turno (seções SAF, MDW, Telecom, PN, acionamentos, pontos de atenção)
- Incluir informações que o Forms não tem mas que são úteis

**Pendente antes de implementar:**
- Definir destinatários (emails da gerência)
- Mapear quais informações extras (além do Forms) incluir no email
- Definir credenciais/método de autenticação Office 365

---

### 3. Execução em segundo plano (sem terminal visível)

**Contexto:**
- Hoje o sistema roda com um terminal PowerShell aberto — qualquer plantonista pode fechar sem querer e derrubar o servidor
- Cada plantonista tem seu próprio perfil Windows → `$env:USERNAME` funciona corretamente
- PC compartilhado do TI

**Solução planejada:**
- Criar `Iniciar PlantaoCCM.vbs` na pasta do projeto — lança o PowerShell com `-WindowStyle Hidden`, sem janela visível
- TI coloca o `.vbs` na pasta de inicialização do Windows do usuário (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\`) para cada plantonista
- Servidor sobe automaticamente com o login, sem nenhuma janela
- Abordagem usa apenas recursos nativos do Windows (sem instalar nada), baixo privilégio

**Pendente:**
- Verificar com TI se execução de scripts PowerShell é permitida na política da empresa
- Testar se HttpListener em localhost:8770 não é bloqueado por antivírus/firewall corporativo

---

### 4. Logo GR

- Arquivo `web/logo.png` existe mas tem fundo preto
- Aguardando versão PNG com fundo transparente para colocar no header

---

### 4. OneDrive — último passo

> ⚠️ Só atacar depois que tudo acima estiver funcionando localmente.

- Mover `data/` para pasta compartilhada no OneDrive da empresa
- Ajustar caminhos no script
- Tratar delay de sincronização no overlap entre turnos
- Garantir que apenas um processo escreve por vez
- Testar com duas máquinas simultâneas
