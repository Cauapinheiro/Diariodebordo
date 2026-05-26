# Plantão CCM

Ferramenta de apoio ao plantão de centro de controle ferroviário.  
Funciona como diário de bordo: registra eventos do turno e gera a passagem de turno quase pronta.

## Como iniciar

```powershell
.\PlantaoCCM.ps1
```

O navegador abre automaticamente em `http://localhost:8770`.  
Pressione **Aceitar Turno** para começar a registrar.  
Encerre com **Ctrl+C** no terminal.

## Turnos detectados automaticamente

| Turno | Início | Fim   |
|-------|--------|-------|
| Manhã | 05:50  | 14:20 |
| Tarde | 14:00  | 22:30 |
| Noite | 22:20  | 05:58 |

O turno Noite que cruza a meia-noite é armazenado com a data de início.

## Persistência

Cada turno gera (ou acrescenta) um arquivo JSONL em `data/`:

```
data/2026-05-15_Manhã.jsonl
data/2026-05-15_Tarde.jsonl
data/2026-05-15_Noite.jsonl
```

Cada linha é um evento JSON independente — nunca sobrescrito.

## Rotinas do catálogo

| ID               | Nome                    | Intervalo | Criticidade |
|------------------|-------------------------|-----------|-------------|
| ronda_via        | Ronda Via Principal     | 2 h       | Crítico     |
| ronda_patio      | Ronda Pátio / Desvios   | 3 h       | Médio       |
| conf_radios      | Conferência de Rádios   | 1 h       | Médio       |
| rel_operacional  | Relatório Operacional   | 1 h       | Leve        |
| conf_cruzamentos | Conferência Cruzamentos | 2 h       | Crítico     |
| backup_sistemas  | Backup dos Sistemas     | 4 h       | Leve        |

Para ajustar ou adicionar rotinas, edite o array `$script:Catalogo` em `PlantaoCCM.ps1`.

## Endpoints da API

| Método | Endpoint              | Descrição                              |
|--------|-----------------------|----------------------------------------|
| GET    | `/api/state`          | Estado atual (turno, rotinas, itens, log) |
| POST   | `/api/aceitar-turno`  | Registra abertura do turno             |
| POST   | `/api/evento`         | Registra ronda, acionamento ou informativo |
| POST   | `/api/encerrar-item`  | Encerra um acionamento em aberto       |
| GET    | `/api/passagem`       | Gera texto de passagem (não salva)     |
| POST   | `/api/handoff`        | Gera e salva passagem no diário        |

### Exemplos de corpo para `/api/evento`

**Ronda:**
```json
{ "tipo": "ronda", "id": "ronda_via", "status": "ok", "obs": "" }
```

**Acionamento:**
```json
{ "tipo": "acionamento", "linha": "Linha 7", "km": "42,5", "desc": "Sinal fechado sem trem", "criticidade": "critico" }
```

**Informativo com repasse:**
```json
{ "tipo": "informativo", "desc": "Manutenção programada amanhã às 06h", "repasse": true }
```
