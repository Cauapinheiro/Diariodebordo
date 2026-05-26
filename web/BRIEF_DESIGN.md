# Brief de design — Plantão CCM

> Cole isto no Claude (ou Claude Code) junto com os arquivos da pasta `web/`.
> O objetivo é **só restilizar** — a lógica em `app.js` e os IDs do
> `index.html` NÃO podem mudar.

## Contexto de uso (leia antes de desenhar)

Ferramenta usada por operadores de um Centro de Controle ferroviário (CCM),
durante turnos de ~8h, numa estação de trabalho com várias telas. Fica
**aberta o turno inteiro** numa aba ao lado dos sistemas operacionais
(Zabbix, ACTWEB, SAF). Não é um app de consumo — é uma ferramenta de
trabalho que o operador olha de relance dezenas de vezes por turno.

O usuário-alvo é cético: ele tende a achar que toda ferramenta nova é
"mais uma rotina chata". O design tem que comunicar **"isso me ajuda"**,
não "isso me vigia".

## Direção estética desejada

- **Tom:** utilitário/industrial refinado. Tipo painel de sala de
  controle, não dashboard de startup. Sóbrio, denso de informação útil,
  zero decoração supérflua. Pensa em cockpit, não em landing page.
- **Densidade:** alta. O operador quer ver muita coisa sem rolar. Cards
  compactos, hierarquia por peso/cor, não por espaço vazio gigante.
- **Leitura de relance:** o estado do turno tem que ser captável em 2-3
  segundos. Criticidade por cor é o recurso mais importante.
- **Modo escuro de verdade:** sala de controle costuma ter pouca luz e
  monitores escuros. O tema escuro não pode ser uma adaptação — tem que
  ser tão bem resolvido quanto o claro (idealmente, escuro como padrão).
- **Tipografia:** uma fonte de interface legível em densidade alta e em
  monitor longe dos olhos. Números (horários, contadores) com fonte
  tabular. Evitar fontes genéricas sem caráter.
- **Calma sob carga:** quando há item crítico, o vermelho deve saltar —
  mas o resto da tela continua calmo. Nada de tela inteira piscando.

## Hierarquia visual (do mais pro menos urgente)

1. Itens **críticos** em andamento — máxima saliência (cor forte, topo)
2. Prazos do turno vencendo — countdown visível
3. Pendente agora (rondas) — claro mas não agressivo
4. Diário do turno — discreto, é referência, não ação
5. Ações rápidas — sempre acessíveis, rodapé fixo ok

## Sistema de criticidade (núcleo do visual)

Três níveis, precisam ser inconfundíveis à distância:
- **Crítico** — vermelho. Pode parar trem / impacto operacional.
- **Médio** — âmbar. Degradado mas operando.
- **Leve** — neutro/cinza. Registro, sem impacto.

Use cor + posição + (opcional) ícone. Nunca cor sozinha (acessibilidade).

## Restrições técnicas — NÃO QUEBRAR

- Mantenha **todos os IDs** do `index.html` (`#lista-pendente`,
  `#lista-andamento`, `#sec-prazos`, `#modal`, etc.) — `app.js` depende deles.
- Mantenha as **classes que o JS injeta**: `.item`, `.item-bloco`,
  `.tag`, `.crit-alto`, `.crit-medio`, `.crit-leve`, `.feito`,
  `.linha`, `.hidden`, `.btn`, `.btn-primary`, `.muted`, `.small`,
  `.mono`, `.badge`, `.row`, `.push`. Pode redesenhá-las à vontade,
  mas os nomes precisam continuar existindo.
- Sem dependências externas pesadas: a ferramenta roda offline em
  `localhost`. Fontes podem ser embutidas (base64/woff2) ou de CDN
  confiável, mas o app tem que funcionar mesmo sem internet — então
  prefira fonte local/embutida.
- Sem framework. É HTML/CSS/JS puro servido por PowerShell. Só CSS
  (e, se necessário, pequenos ajustes não-estruturais no HTML).
- O modal usa `position:fixed` hoje; pode manter.

## Entregável esperado

- Um `web/style.css` novo, completo, tema claro + escuro.
- Se precisar, ajustes mínimos de marcação no `index.html` (sem mexer
  em IDs nem remover elementos que o JS procura).
- Bônus: estados de hover/foco bem resolvidos (uso intenso de teclado
  e mouse o turno todo).

## Teste de aceitação

1. Abrir com um item crítico em andamento → o olho vai direto nele.
2. Tela cheia de informação → ainda parece organizada, não poluída.
3. Trocar pra modo escuro → continua impecável, não "adaptado".
4. Operador cético olha por 5 segundos → sensação de "ferramenta séria
   que me ajuda", não de "formulário corporativo".
