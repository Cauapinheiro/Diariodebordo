#Requires -Version 5.1
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$script:Root    = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$script:DataDir = Join-Path $script:Root 'data'
$script:WebDir  = Join-Path $script:Root 'web'
$script:Port    = 8770

# ─── Catálogo de Rotinas (Plantão Geral — recorrentes) ───────────────────────
$script:Catalogo = @(
    # Monitoramento contínuo (40 min)
    @{id='saf';            nome='SAF';                 intervaloMin=40;  criticidade='leve'}
    @{id='alarme_telecom'; nome='Alarme Telecomandada'; intervaloMin=40;  criticidade='critico'}
    @{id='comunicacoes';   nome='Comunicações';         intervaloMin=40;  criticidade='medio'}
    # Alta frequência — 10x por turno (~48 min)
    @{id='wayside';        nome='WAYSIDE';              intervaloMin=48;  criticidade='critico'}
    # Alta frequência — 6x por turno (~80 min)
    @{id='termometros';    nome='Termômetros';          intervaloMin=80;  criticidade='critico'}
    @{id='mdw';            nome='MDW';                  intervaloMin=80;  criticidade='critico'}
    @{id='telecom';        nome='Telecom';              intervaloMin=80;  criticidade='medio'}
    @{id='zbx_wayside';    nome='Zabbix WAYSIDE';       intervaloMin=80;  criticidade='critico'}
    @{id='pn_bodoco';      nome='PN BODOCO';            intervaloMin=80;  criticidade='critico'}
    @{id='pn_trem';        nome='PN Trem das Onze';     intervaloMin=80;  criticidade='critico'}
    @{id='macro_eot';      nome='Macro EOT';            intervaloMin=80;  criticidade='medio'}
    @{id='thp';            nome='THP';                  intervaloMin=80;  criticidade='medio'}
    @{id='rds';            nome='RDS';                  intervaloMin=80;  criticidade='medio'}
    # Média frequência — 2x por turno (240 min)
    @{id='glpi';           nome='GLPI';                 intervaloMin=240; criticidade='medio'}
    # Sob demanda / eventual
    @{id='actweb';         nome='ACTWEB';               intervaloMin=60;  criticidade='leve'}
    @{id='sgs';            nome='SGS';                  intervaloMin=480; criticidade='leve'}
    @{id='sap';            nome='SAP';                  intervaloMin=480; criticidade='medio'}
)

# ─── Rotinas Exclusivas por Turno (1x por turno) ─────────────────────────────
$script:CatalogoExclusivos = @(
    @{id='bi_maleta';    nome='BI de Maletas';        turno='Manhã'; desc='Atualizar BI de maletas';                  tempoMin=3;  prazo='07:40'; tipoPrazo='ate'}
    @{id='plan_wayside'; nome='Planilha WAYSIDE';     turno='Manhã'; desc='Puxar relatório 24h e enviar no e-mail';  tempoMin=10; prazo='08:00'; tipoPrazo='ate'}
    @{id='matinal';      nome='Matinal';              turno='Manhã'; desc='Iniciar às 08:00';                        tempoMin=0;  prazo='08:00'; tipoPrazo='apos'}
    @{id='eot_tarde';    nome='EOT';                  turno='Tarde'; desc='Puxar relatório 24h e enviar no e-mail';  tempoMin=15; prazo='20:00'; tipoPrazo='ate'}
    @{id='intercambio';  nome='Análise Intercâmbio';  turno='Noite'; desc='Analisar grupos e preencher planilha';    tempoMin=10; prazo='03:00'; tipoPrazo='ate'}
    @{id='rel_dtq';      nome='Relatório DTQ';        turno='Noite'; desc='Print tela DTQ-MR e enviar no e-mail';    tempoMin=10; prazo='00:30'; tipoPrazo='ate'}
    @{id='plan_thp';     nome='Planilha THP';         turno='Noite'; desc='Preencher planilha com os eventos do dia';tempoMin=10; prazo='03:00'; tipoPrazo='ate'}
)

# ─── Utilitários de Turno ─────────────────────────────────────────────────────
function Get-TurnoAtual {
    $agora = Get-Date
    $min   = $agora.Hour * 60 + $agora.Minute   # minutos desde meia-noite

    if ($min -ge 350 -and $min -lt 840) {         # 05:50–14:00 → Manhã
        return @{nome='Manhã'; inicio='05:50'; fim='14:20'; data=$agora.Date}
    } elseif ($min -ge 840 -and $min -lt 1340) {  # 14:00–22:20 → Tarde
        return @{nome='Tarde'; inicio='14:00'; fim='22:30'; data=$agora.Date}
    } else {                                       # Noite — pode cruzar meia-noite
        $data = if ($min -lt 350) { $agora.Date.AddDays(-1) } else { $agora.Date }
        return @{nome='Noite'; inicio='22:20'; fim='05:58'; data=$data}
    }
}

function Get-CaminhoArquivo($turno) {
    if (-not (Test-Path $script:DataDir)) {
        New-Item -ItemType Directory -Path $script:DataDir | Out-Null
    }
    $d = $turno.data.ToString('yyyy-MM-dd')
    return Join-Path $script:DataDir "$($d)_$($turno.nome).jsonl"
}

function Add-Linha([string]$path, $obj) {
    $obj['ts'] = (Get-Date -Format 'o')
    $json = $obj | ConvertTo-Json -Compress -Depth 5
    $enc  = [System.Text.UTF8Encoding]::new($false)
    [System.IO.File]::AppendAllText($path, $json + "`n", $enc)
}

function Get-Linhas([string]$path) {
    if (-not (Test-Path $path)) { return @() }
    $enc   = [System.Text.UTF8Encoding]::new($false)
    $lines = [System.IO.File]::ReadAllLines($path, $enc)
    return @($lines | Where-Object { $_ -match '\{' } | ForEach-Object {
        try { $_ | ConvertFrom-Json } catch { }
    } | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })
}

# ─── Helper: Acionamentos com atualizações aplicadas ─────────────────────────
function Get-ItensAtualizados($linhas) {
    $agora        = Get-Date
    $linhas       = @($linhas | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })
    $encerrados   = @($linhas | Where-Object { $_.tipo -eq 'item_encerrado' } | ForEach-Object { $_.itemId })
    $atualizacoes = @($linhas | Where-Object { $_.tipo -eq 'atualizar_acionamento' })
    return @($linhas | Where-Object { $_.tipo -eq 'acionamento' } | ForEach-Object {
        $orig = $_
        $origCat = if ($orig.PSObject.Properties['categoria'])   { $orig.categoria }   else { $null }
        $origKm  = if ($orig.PSObject.Properties['km'])          { $orig.km }          else { '' }
        $origLin = if ($orig.PSObject.Properties['linha'])        { $orig.linha }       else { '' }
        $item = @{ itemId=$orig.itemId; ts=$orig.ts; linha=$origLin; km=$origKm
                   desc=$orig.desc; criticidade=$orig.criticidade; categoria=$origCat
                   encerrado=($encerrados -contains $orig.itemId); notas=@(); escalada=$false }
        foreach ($upd in @($atualizacoes | Where-Object { $_.itemId -eq $orig.itemId })) {
            if ($upd.PSObject.Properties['linha']       -and $upd.linha)       { $item.linha       = $upd.linha }
            if ($upd.PSObject.Properties['km']          -and $upd.km)          { $item.km          = $upd.km }
            if ($upd.PSObject.Properties['desc']        -and $upd.desc)        { $item.desc        = $upd.desc }
            if ($upd.PSObject.Properties['criticidade'] -and $upd.criticidade) { $item.criticidade = $upd.criticidade }
            if ($upd.PSObject.Properties['categoria']   -and $upd.categoria)   { $item.categoria   = $upd.categoria }
            if ($upd.PSObject.Properties['nota']        -and $upd.nota)        { $item.notas      += @(@{ts=$upd.ts; nota=$upd.nota}) }
        }
        if (-not $item.encerrado) {
            $base = if ($item.notas.Count -gt 0) { [datetime]$item.notas[-1].ts } else { [datetime]$item.ts }
            $mins = ($agora - $base).TotalMinutes
            if     ($mins -ge 90 -and $item.criticidade -ne 'critico') { $item.criticidade = 'critico'; $item.escalada = $true }
            elseif ($mins -ge 45 -and $item.criticidade -eq 'leve')    { $item.criticidade = 'medio';   $item.escalada = $true }
        }
        $item
    })
}

# ─── Avisos do posto (globais, persistem entre turnos) ────────────────────────
function Get-AvisosPath {
    if (-not (Test-Path $script:DataDir)) { New-Item -ItemType Directory -Path $script:DataDir | Out-Null }
    return Join-Path $script:DataDir 'avisos.jsonl'
}

function Get-Avisos {
    $linhas     = @(Get-Linhas (Get-AvisosPath) | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })
    $arquivados = @($linhas | Where-Object { $_.tipo -eq 'aviso_arquivado' } | ForEach-Object { $_.avisoId })
    return @($linhas | Where-Object { $_.tipo -eq 'aviso_criado' -and $arquivados -notcontains $_.avisoId })
}

# ─── Repasse por N turnos ────────────────────────────────────────────────────
function Get-TurnoOrdem([string]$filename) {
    if ($filename -match '^(\d{4}-\d{2}-\d{2})_(.+)\.jsonl$') {
        try {
            $days = ([datetime]$matches[1] - [datetime]'2000-01-01').Days
            $s    = switch -Wildcard ($matches[2]) { 'Manh*' {0} 'Tarde' {1} 'Noite' {2} default {99} }
            return $days * 3 + $s
        } catch { return 0 }
    }
    return 0
}

function Get-RepassesAtivos {
    $turno     = Get-TurnoAtual
    $currFile  = [System.IO.Path]::GetFileName((Get-CaminhoArquivo $turno))
    $currOrdem = Get-TurnoOrdem $currFile

    if (-not (Test-Path $script:DataDir)) { return @() }
    $allFiles = @(Get-ChildItem $script:DataDir -Filter '*.jsonl' -ErrorAction SilentlyContinue |
                  Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_.+\.jsonl$' })

    $encerrados = [System.Collections.Generic.HashSet[string]]::new()
    foreach ($f in $allFiles) {
        foreach ($ev in @(Get-Linhas $f.FullName | Where-Object { $_.tipo -eq 'repasse_concluido' -or $_.tipo -eq 'repasse_nao_feito' })) {
            if ($ev.repasseId) { $null = $encerrados.Add([string]$ev.repasseId) }
        }
    }

    # Coleta edições de informativos
    $infEdits = @{}
    foreach ($f in $allFiles) {
        foreach ($ev in @(Get-Linhas $f.FullName | Where-Object { $_.tipo -eq 'informativo_editado' })) {
            if ($ev.PSObject.Properties['repasseId'] -and $ev.repasseId -and $ev.PSObject.Properties['desc'] -and $ev.desc) {
                $infEdits[[string]$ev.repasseId] = [string]$ev.desc
            }
        }
    }

    $result = @()
    foreach ($f in $allFiles) {
        $ordem = Get-TurnoOrdem $f.Name
        if ($ordem -ge $currOrdem) { continue }
        $distancia = $currOrdem - $ordem
        foreach ($ev in @(Get-Linhas $f.FullName | Where-Object { $_.tipo -eq 'informativo' -and $_.PSObject.Properties['repasse'] -and $_.repasse -eq $true })) {
            $rid = if ($ev.PSObject.Properties['repasseId']) { [string]$ev.repasseId } else { $null }
            if (-not $rid -or $encerrados.Contains($rid)) { continue }
            $n = if ($ev.PSObject.Properties['repassarN'] -and [int]$ev.repassarN -gt 0) { [int]$ev.repassarN } else { 1 }
            if ($distancia -le $n) {
                $tipoRep = if ($ev.PSObject.Properties['tipoRepasse']) { $ev.tipoRepasse } else { 'informativo' }
                $desc    = if ($infEdits.ContainsKey($rid)) { $infEdits[$rid] } else { $ev.desc }
                $result += @{ repasseId=$rid; desc=$desc; ts=$ev.ts; turnoAtual=$distancia; turnoTotal=$n; tipoRepasse=$tipoRep }
            }
        }
    }
    return $result
}

# ─── Turno Anterior (para tela de Passagem Recebida) ────────────────────────
function Get-TurnoAnteriorPath {
    $turno     = Get-TurnoAtual
    $currFile  = [System.IO.Path]::GetFileName((Get-CaminhoArquivo $turno))
    $currOrdem = Get-TurnoOrdem $currFile
    if (-not (Test-Path $script:DataDir)) { return $null }
    $prev = Get-ChildItem $script:DataDir -Filter '*.jsonl' -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '^\d{4}-\d{2}-\d{2}_.+\.jsonl$' -and (Get-TurnoOrdem $_.Name) -lt $currOrdem } |
            Sort-Object { Get-TurnoOrdem $_.Name } |
            Select-Object -Last 1
    if ($prev) { return $prev.FullName }
    return $null
}

function Get-ResumoTurnoAnterior {
    $prevPath = Get-TurnoAnteriorPath
    if (-not $prevPath) { return @{itensAbertos=@(); exclusivosPendentes=@(); plantonista=''; turnoNome=''} }

    $fname     = [System.IO.Path]::GetFileName($prevPath)
    $turnoNome = if ($fname -match '^(\d{4}-\d{2}-\d{2})_(.+)\.jsonl$') { $matches[2] } else { '' }
    $linhas    = @(Get-Linhas $prevPath | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })

    $plantonista = ''
    $abertos = @($linhas | Where-Object { $_.tipo -eq 'turno_aberto' })
    if ($abertos.Count -gt 0 -and $abertos[-1].PSObject.Properties['plantonista']) { $plantonista = $abertos[-1].plantonista }

    $itens        = Get-ItensAtualizados $linhas
    $itensAbertos = @($itens | Where-Object { -not $_.encerrado })

    $exclusivos = @($script:CatalogoExclusivos | Where-Object { $_.turno -eq $turnoNome } | ForEach-Object {
        $ex    = $_
        $feito = @($linhas | Where-Object { $_.tipo -eq 'exclusivo' -and $_.id -eq $ex.id }).Count -gt 0
        if (-not $feito) { @{id=$ex.id; nome=$ex.nome} }
    } | Where-Object { $_ })

    $rondasAtrasadas = @($linhas | Where-Object {
        if ($_.tipo -ne 'ronda') { return $false }
        $atProp = $_.PSObject.Properties['emAtraso']
        return ($atProp -and $atProp.Value -eq $true)
    } | ForEach-Object {
        $r      = $_
        $rotDef = $script:Catalogo | Where-Object { $_.id -eq $r.id } | Select-Object -First 1
        $nome   = if ($rotDef) { $rotDef.nome } else { $r.id }
        $am     = if ($r.PSObject.Properties['atrasoMin'] -and $r.atrasoMin) { [int]$r.atrasoMin } else { 0 }
        $h      = ([datetime]$r.ts).ToString('HH:mm')
        $st     = if ($r.PSObject.Properties['status'] -and $r.status) { [string]$r.status } else { '' }
        @{id=$r.id; nome=$nome; hora=$h; atrasoMin=$am; status=$st}
    })

    return @{ itensAbertos=$itensAbertos; exclusivosPendentes=$exclusivos; plantonista=$plantonista; turnoNome=$turnoNome; rondasAtrasadas=$rondasAtrasadas }
}

# ─── Estado Atual ─────────────────────────────────────────────────────────────
function Get-Estado {
    $turno  = Get-TurnoAtual
    $path   = Get-CaminhoArquivo $turno
    $linhas = @(Get-Linhas $path | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })
    $agora  = Get-Date

    $abertoEvts   = @($linhas | Where-Object { $_.tipo -eq 'turno_aberto' })
    $aberto       = $abertoEvts.Count -gt 0
    $horaAssuncao = ''
    $assuncaoTs   = $null
    $assuncaoIso  = ''
    if ($aberto -and $abertoEvts[-1].PSObject.Properties['ts']) {
        try {
            $assuncaoTs  = [datetime]$abertoEvts[-1].ts
            $assuncaoIso = $abertoEvts[-1].ts
            $horaAssuncao = $assuncaoTs.ToString('HH:mm')
        } catch {}
    }

    $rotinasStatus = @($script:Catalogo | ForEach-Object {
        $r     = $_
        $execs = @($linhas | Where-Object { $_.tipo -eq 'ronda' -and $_.id -eq $r.id })
        $ultima = $execs | Sort-Object ts | Select-Object -Last 1
        $pendente   = $true
        $ultimaVez  = $null
        if ($ultima) {
            $dt       = [datetime]$ultima.ts
            $pendente = ($agora - $dt).TotalMinutes -ge $r.intervaloMin
            $ultimaVez = $dt.ToString('HH:mm')
        } elseif ($assuncaoTs) {
            # Bug 3+4: conta da hora de assunção; escalonamento por ID evita alarme simultâneo
            $idHash = 0
            foreach ($ch in $r.id.ToCharArray()) { $idHash += [int][char]$ch }
            $maxStagger = [Math]::Max(1, [int]($r.intervaloMin / 2))
            $staggerMin = $idHash % $maxStagger
            $virtualStart = $assuncaoTs.AddMinutes($staggerMin)
            $pendente = ($agora - $virtualStart).TotalMinutes -ge $r.intervaloMin
        } else {
            $pendente = $true
        }
        @{id=$r.id; nome=$r.nome; intervaloMin=$r.intervaloMin
          criticidade=$r.criticidade; pendente=$pendente; ultimaVez=$ultimaVez}
    })

    $itens = Get-ItensAtualizados $linhas

    $exclusivosStatus = @($script:CatalogoExclusivos | Where-Object { $_.turno -eq $turno.nome } | ForEach-Object {
        $ex    = $_
        $feito = @($linhas | Where-Object { $_.tipo -eq 'exclusivo' -and $_.id -eq $ex.id }).Count -gt 0
        $item  = @{id=$ex.id; nome=$ex.nome; desc=$ex.desc; tempoMin=$ex.tempoMin; feito=$feito; prazo=''; tipoPrazo=''}
        if ($ex.ContainsKey('prazo'))     { $item['prazo']     = $ex.prazo }
        if ($ex.ContainsKey('tipoPrazo')) { $item['tipoPrazo'] = $ex.tipoPrazo }
        $item
    })

    $notasApagadas = @($linhas | Where-Object { $_.tipo -eq 'anotacao_apagada' } | ForEach-Object {
        if ($_.PSObject.Properties['notaId'] -and $_.notaId) { [string]$_.notaId }
    })
    $notasEdicoes = @{}
    foreach ($ev in @($linhas | Where-Object { $_.tipo -eq 'anotacao_editada' })) {
        if ($ev.PSObject.Properties['notaId'] -and $ev.notaId -and $ev.PSObject.Properties['desc'] -and $ev.desc) {
            $notasEdicoes[[string]$ev.notaId] = [string]$ev.desc
        }
    }
    $anotacoes = @($linhas | Where-Object {
        $_.tipo -eq 'anotacao' -and $_.PSObject.Properties['notaId'] -and $_.notaId -and
        $notasApagadas -notcontains [string]$_.notaId
    } | ForEach-Object {
        $nId = [string]$_.notaId
        if ($notasEdicoes.ContainsKey($nId)) {
            $copia = @{}; $_.PSObject.Properties | ForEach-Object { $copia[$_.Name] = $_.Value }
            $copia['desc'] = $notasEdicoes[$nId]; $copia
        } else { $_ }
    })

    return @{
        turno      = @{nome=$turno.nome; data=$turno.data.ToString('yyyy-MM-dd')
                       inicio=$turno.inicio; fim=$turno.fim
                       plantonista=$env:USERNAME; aberto=$aberto; horaAssuncao=$horaAssuncao
                       assuncaoIso=$assuncaoIso}
        rotinas    = $rotinasStatus
        exclusivos = $exclusivosStatus
        itens      = $itens
        log        = @($linhas | Select-Object -Last 100)
        avisos        = Get-Avisos
        repasses      = Get-RepassesAtivos
        turnoAnterior = Get-ResumoTurnoAnterior
        anotacoes     = $anotacoes
    }
}

# ─── Geração da Passagem de Turno ────────────────────────────────────────────
# Helpers de formatação
function Format-PassagemAcionamento($a) {
    $h   = ([datetime]$a.ts).ToString('HH:mm')
    $enc = if ($a.encerrado) { '[ENC]   ' } else { '[ABERTO]' }
    $loc = $a.linha + $(if ($a.km) { " km $($a.km)" } else { '' })
    $txt = "  $h  $enc  $loc  $($a.desc)"
    foreach ($n in $a.notas) {
        $hn  = ([datetime]$n.ts).ToString('HH:mm')
        $txt += "`n    $hn  >> $($n.nota)"
    }
    return $txt
}

function Format-PassagemRotina($linhas, $rotinaId, $nomeRotina, $turno = $null) {
    $execs  = @($linhas | Where-Object { $_.tipo -eq 'ronda' -and $_.id -eq $rotinaId })
    $feitas = $execs.Count

    # calcula quantas eram esperadas no turno
    $contagem = ''
    if ($turno) {
        $rotDef = $script:Catalogo | Where-Object { $_.id -eq $rotinaId } | Select-Object -First 1
        if ($rotDef -and $rotDef.intervaloMin -gt 0) {
            $hi = [int]($turno.inicio -split ':')[0]; $mi = [int]($turno.inicio -split ':')[1]
            $hf = [int]($turno.fim   -split ':')[0]; $mf = [int]($turno.fim   -split ':')[1]
            $ini = $hi * 60 + $mi; $fim = $hf * 60 + $mf
            if ($fim -le $ini) { $fim += 1440 }
            $esperadas = [Math]::Max(1, [Math]::Ceiling(($fim - $ini) / $rotDef.intervaloMin))
            $contagem  = " ($feitas de $esperadas esperadas)"
        }
    }

    $ultima = $execs | Sort-Object ts | Select-Object -Last 1
    if ($ultima) {
        $h      = ([datetime]$ultima.ts).ToString('HH:mm')
        $stProp = $ultima.PSObject.Properties['status']
        $status = if ($stProp) { $stProp.Value } else { '' }
        if ($status -eq 'ok') {
            $st = 'OK'
            $atProp = $ultima.PSObject.Properties['emAtraso']
            if ($atProp -and $atProp.Value -eq $true) {
                $amProp    = $ultima.PSObject.Properties['atrasoMin']
                $atrasoMin = if ($amProp) { $amProp.Value } else { '?' }
                $st += " [ATRASO ${atrasoMin}min]"
            }
        } else {
            $motivoProp = $ultima.PSObject.Properties['motivo']
            $motivo     = if ($motivoProp -and $motivoProp.Value) { " [$($motivoProp.Value)]" } else { '' }
            $obsProp    = $ultima.PSObject.Properties['obs']
            $obs        = if ($obsProp -and $obsProp.Value) { ": $($obsProp.Value)" } else { '' }
            $st = "PROBLEMA${motivo}${obs}"
        }
        return "  $h  $nomeRotina : $st$contagem"
    }
    return "  --:--  $nomeRotina : NAO REALIZADA$contagem"
}

function Get-PassagemSecTitle([string]$titulo) {
    $pad = [Math]::Max(0, 59 - $titulo.Length)
    return "-- $titulo $('-' * $pad)"
}

function Get-TextoPassagem {
    $turno  = Get-TurnoAtual
    $path   = Get-CaminhoArquivo $turno
    $linhas = @(Get-Linhas $path | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })
    $agora  = Get-Date

    $sep = '=' * 62
    $sb  = [System.Text.StringBuilder]::new()

    $null = $sb.AppendLine($sep)
    $null = $sb.AppendLine("PASSAGEM DE TURNO :: TURNO $($turno.nome.ToUpper())")
    $null = $sb.AppendLine("Data       : $($turno.data.ToString('dd/MM/yyyy'))")
    $null = $sb.AppendLine("Horario    : $($turno.inicio) - $($turno.fim)  |  Gerado as $($agora.ToString('HH:mm'))")
    $null = $sb.AppendLine("Plantonista: $env:USERNAME")
    $null = $sb.AppendLine($sep)
    $null = $sb.AppendLine('')

    $todosItens   = Get-ItensAtualizados $linhas
    $itensAbertos = @($todosItens | Where-Object { -not $_.encerrado })

    $rotinasMap = @{}
    foreach ($r in $script:Catalogo) { $rotinasMap[$r.id] = $r.nome }

    # ── Resumo executivo (foreach seguro — evita pipelines aninhados em StrictMode) ─
    $rondasOk    = 0; $rondasProbl = 0; $atrasadas = 0; $perdidas = 0; $repCount = 0
    $idsComRonda = @{}
    foreach ($l in $linhas) {
        switch ($l.tipo) {
            'ronda' {
                $idsComRonda[$l.id] = $true
                $st = if ($l.PSObject.Properties['status']) { $l.status } else { '' }
                if ($st -eq 'ok') { $rondasOk++  } else { $rondasProbl++ }
                $atProp = $l.PSObject.Properties['emAtraso']
            if ($atProp -and $atProp.Value -eq $true) { $atrasadas++ }
            }
            'ronda_perdida' { $perdidas++ }
            'informativo'   {
                if ($l.PSObject.Properties['repasse'] -and $l.repasse -eq $true) { $repCount++ }
            }
        }
    }
    $acAbertos = $itensAbertos.Count
    $acEncerr  = @($todosItens | Where-Object { $_.encerrado }).Count

    # rotinas que nao tiveram nenhuma ronda no turno
    $naoRealizadasList = @($script:Catalogo | Where-Object { -not $idsComRonda.ContainsKey($_.id) })

    $linhaRondas = "  Rondas      : $rondasOk OK"
    if ($rondasProbl -gt 0) { $linhaRondas += ", $rondasProbl problema(s)" }
    if ($atrasadas   -gt 0) { $linhaRondas += ", $atrasadas em atraso" }
    if ($perdidas    -gt 0) { $linhaRondas += ", $perdidas perdida(s)" }
    if ($naoRealizadasList.Count -gt 0) { $linhaRondas += "  *** $($naoRealizadasList.Count) NAO REALIZADA(S) ***" }

    $null = $sb.AppendLine('RESUMO DO TURNO')
    $null = $sb.AppendLine($linhaRondas)
    $null = $sb.AppendLine("  Acionamentos: $acAbertos aberto(s), $acEncerr encerrado(s)")
    if ($repCount -gt 0) { $null = $sb.AppendLine("  Repasses    : $repCount para o proximo turno") }
    $null = $sb.AppendLine('')

    # Pontos de atencao — problemas de ronda + acionamentos criticos abertos
    $pontosAtencao = [System.Collections.Generic.List[string]]::new()
    foreach ($l in @($linhas | Where-Object { $_.tipo -eq 'ronda' })) {
        $stProp = $l.PSObject.Properties['status']
        if (-not $stProp -or $stProp.Value -eq 'ok') { continue }
        $h      = ([datetime]$l.ts).ToString('HH:mm')
        $nome   = if ($rotinasMap.ContainsKey($l.id)) { $rotinasMap[$l.id] } else { $l.id }
        $mProp  = $l.PSObject.Properties['motivo']
        $motivo = if ($mProp -and $mProp.Value) { " [$($mProp.Value)]" } else { '' }
        $oProp  = $l.PSObject.Properties['obs']
        $obs    = if ($oProp -and $oProp.Value) { ": $($oProp.Value)" } else { '' }
        $pontosAtencao.Add("  ! $h  $nome${motivo}${obs}")
    }
    foreach ($i in @($itensAbertos | Where-Object { $_.criticidade -eq 'critico' -or $_.criticidade -eq 'alto' })) {
        $h   = ([datetime]$i.ts).ToString('HH:mm')
        $cat = if ($i.categoria) { "[$($i.categoria)] " } else { '' }
        $pontosAtencao.Add("  ! $h  ${cat}[CRITICO/ABERTO] $($i.desc)")
    }
    if ($pontosAtencao.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle 'PONTOS DE ATENCAO'))
        foreach ($p in $pontosAtencao) { $null = $sb.AppendLine($p) }
        $null = $sb.AppendLine('')
    }

    $sortCrit = @{ Expression = { switch ($_.criticidade) { 'critico' {0} 'alto' {0} 'medio' {1} default {2} } } }

    # Secoes por categoria
    $secoes = @(
        @{ titulo='SAF';     cats=@('SAF');        rotinas=@('saf');                       sempre=$true  }
        @{ titulo='MDW';     cats=@('MDW');        rotinas=@('mdw');                       sempre=$true  }
        @{ titulo='DTQ/DDC'; cats=@('DTQ','DDC'); rotinas=@();                            sempre=$false }
        @{ titulo='Telecom'; cats=@('Telecom');    rotinas=@('telecom','alarme_telecom'); sempre=$true  }
        @{ titulo='PN';      cats=@('PN');         rotinas=@('pn_bodoco','pn_trem');      sempre=$true  }
        @{ titulo='Outros';  cats=@('Outros');     rotinas=@();                            sempre=$false }
    )

    foreach ($sec in $secoes) {
        $acs = @($todosItens | Where-Object { $_.categoria -and $sec.cats -contains $_.categoria })
        if (-not $sec.sempre -and $acs.Count -eq 0) { continue }

        $null = $sb.AppendLine((Get-PassagemSecTitle $sec.titulo))

        foreach ($rid in $sec.rotinas) {
            if ($rotinasMap.ContainsKey($rid)) {
                $null = $sb.AppendLine((Format-PassagemRotina $linhas $rid $rotinasMap[$rid] $turno))
            }
        }

        if ($acs.Count -gt 0) {
            foreach ($a in ($acs | Sort-Object $sortCrit)) {
                $null = $sb.AppendLine((Format-PassagemAcionamento $a))
            }
        } else {
            $null = $sb.AppendLine("  Sem acionamentos.")
        }
        $null = $sb.AppendLine('')
    }

    # Em andamento — consolidado de todos os itens abertos
    $null = $sb.AppendLine((Get-PassagemSecTitle 'EM ANDAMENTO'))
    if ($itensAbertos.Count -gt 0) {
        foreach ($i in ($itensAbertos | Sort-Object $sortCrit)) {
            $h   = ([datetime]$i.ts).ToString('HH:mm')
            $cat = if ($i.categoria) { "[$($i.categoria)] " } else { '' }
            $loc = $i.linha + $(if ($i.km) { " km $($i.km)" } else { '' })
            $null = $sb.AppendLine("  $h  [$($i.criticidade.ToUpper())] ${cat}${loc}  $($i.desc)")
        }
    } else {
        $null = $sb.AppendLine("  Nenhuma pendencia em aberto.")
    }
    $null = $sb.AppendLine('')

    # Repasses (criados neste turno + herdados de turnos anteriores)
    $repasses         = @($linhas | Where-Object { $_.tipo -eq 'informativo' -and $_.PSObject.Properties['repasse'] -and $_.repasse -eq $true })
    $repassesHerdados = @(Get-RepassesAtivos)
    if ($repasses.Count -gt 0 -or $repassesHerdados.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle 'REPASSES PARA O PROXIMO TURNO'))
        foreach ($r in $repasses) {
            $h    = ([datetime]$r.ts).ToString('HH:mm')
            $n    = if ($r.PSObject.Properties['repassarN'] -and $r.repassarN) { [int]$r.repassarN } else { 1 }
            $tipo = if ($r.PSObject.Properties['tipoRepasse'] -and $r.tipoRepasse -eq 'pendencia') { 'PENDENCIA' } else { 'INFORMATIVO' }
            $null = $sb.AppendLine("  $h  [NOVO · $n turno(s)] [$tipo]  $($r.desc)")
        }
        foreach ($r in $repassesHerdados) {
            $h    = ([datetime]$r.ts).ToString('HH:mm')
            $tipo = if ($r.tipoRepasse -eq 'pendencia') { 'PENDENCIA' } else { 'INFORMATIVO' }
            $null = $sb.AppendLine("  $h  [Repassado · $($r.turnoAtual) de $($r.turnoTotal)] [$tipo]  $($r.desc)")
        }
        $null = $sb.AppendLine('')
    }

    # Checklist do turno
    $rotinasExcl = @($script:CatalogoExclusivos | Where-Object { $_.turno -eq $turno.nome })
    if ($rotinasExcl.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle "CHECKLIST $($turno.nome.ToUpper())"))
        foreach ($ex in $rotinasExcl) {
            $feito = @($linhas | Where-Object { $_.tipo -eq 'exclusivo' -and $_.id -eq $ex.id }).Count -gt 0
            $st    = if ($feito) { '[OK]     ' } else { '[PENDENTE]' }
            $null  = $sb.AppendLine("  $st  $($ex.nome)")
        }
        $null = $sb.AppendLine('')
    }

    # Rotinas gerais (sem secao propria acima)
    $rotinasComSecao = @('saf','mdw','telecom','alarme_telecom','pn_bodoco','pn_trem')
    $rotinasGerais   = @($script:Catalogo | Where-Object { $rotinasComSecao -notcontains $_.id })
    $null = $sb.AppendLine((Get-PassagemSecTitle 'ROTINAS GERAIS'))
    foreach ($r in $rotinasGerais) {
        $null = $sb.AppendLine((Format-PassagemRotina $linhas $r.id $r.nome $turno))
    }
    $null = $sb.AppendLine('')

    # Rotinas nao realizadas no turno (destaque explicito)
    if ($naoRealizadasList.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle 'ROTINAS NAO REALIZADAS NO TURNO'))
        foreach ($r in $naoRealizadasList) {
            $null = $sb.AppendLine("  [!]  $($r.nome)")
        }
        $null = $sb.AppendLine('')
    }

    # Informativos do turno (anotacoes e pontos de atencao)
    $informativos = @($linhas | Where-Object { $_.tipo -eq 'informativo' })
    if ($informativos.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle 'INFORMATIVOS DO TURNO'))
        foreach ($inf in ($informativos | Sort-Object ts)) {
            $h    = ([datetime]$inf.ts).ToString('HH:mm')
            $rep  = if ($inf.PSObject.Properties['repasse'] -and $inf.repasse) {
                $n = if ($inf.PSObject.Properties['repassarN'] -and $inf.repassarN) { [int]$inf.repassarN } else { 1 }
                " [REPASSE $n turno(s)]"
            } else { '' }
            $null = $sb.AppendLine("  $h$rep  $($inf.desc)")
        }
        $null = $sb.AppendLine('')
    }

    # Rondas feitas em atraso e rondas perdidas
    $rondasAtrasadas = @($linhas | Where-Object {
        if ($_.tipo -ne 'ronda') { return $false }
        $p = $_.PSObject.Properties['emAtraso']
        return ($p -and $p.Value -eq $true)
    })
    $rondasPerdidas = @($linhas | Where-Object { $_.tipo -eq 'ronda_perdida' })
    if ($rondasAtrasadas.Count -gt 0 -or $rondasPerdidas.Count -gt 0) {
        $null = $sb.AppendLine((Get-PassagemSecTitle 'OCORRÊNCIAS DE RONDA'))
        foreach ($r in ($rondasAtrasadas | Sort-Object ts)) {
            $h      = ([datetime]$r.ts).ToString('HH:mm')
            $nome   = if ($rotinasMap.ContainsKey($r.id)) { $rotinasMap[$r.id] } else { $r.id }
            $stProp = $r.PSObject.Properties['status']
            $st     = if ($stProp -and $stProp.Value -eq 'ok') { 'OK' } else { 'PROBLEMA' }
            $amProp = $r.PSObject.Properties['atrasoMin']
            $am     = if ($amProp) { $amProp.Value } else { '?' }
            $null   = $sb.AppendLine("  $h  $nome : $st  [ATRASO ${am}min]")
        }
        foreach ($r in ($rondasPerdidas | Sort-Object ts)) {
            $h      = ([datetime]$r.ts).ToString('HH:mm')
            $nome   = if ($rotinasMap.ContainsKey($r.id)) { $rotinasMap[$r.id] } else { $r.id }
            $amProp = $r.PSObject.Properties['atrasoMin']
            $am     = if ($amProp) { $amProp.Value } else { '?' }
            $null   = $sb.AppendLine("  $h  $nome : RONDA PERDIDA  [+${am}min]")
        }
        $null = $sb.AppendLine('')
    }

    $null = $sb.AppendLine($sep)
    $null = $sb.AppendLine("Fim da passagem de turno.")
    return $sb.ToString()
}

# ─── Resumo de Passagem (WhatsApp / Email) ───────────────────────────────────
function Get-ResumoPassagem {
    $turno  = Get-TurnoAtual
    $path   = Get-CaminhoArquivo $turno
    $linhas = @(Get-Linhas $path | Where-Object { $_ -and $_.PSObject.Properties['tipo'] })

    $todosItens   = Get-ItensAtualizados $linhas
    $itensAbertos = @($todosItens | Where-Object { -not $_.encerrado })
    $rotinasMap   = @{}
    foreach ($r in $script:Catalogo) { $rotinasMap[$r.id] = $r.nome }

    $sb = [System.Text.StringBuilder]::new()

    # Cabeçalho
    $assuncao   = ''
    $abertoEvts = @($linhas | Where-Object { $_.tipo -eq 'turno_aberto' })
    if ($abertoEvts.Count -gt 0 -and $abertoEvts[-1].PSObject.Properties['ts']) {
        try { $assuncao = " · assunção $( ([datetime]$abertoEvts[-1].ts).ToString('HH:mm'))" } catch {}
    }
    $null = $sb.AppendLine("*📋 PASSAGEM $($turno.nome.ToUpper()) · $($turno.data.ToString('dd/MM'))$assuncao*")
    $null = $sb.AppendLine("👤 $env:USERNAME · $($turno.inicio)–$($turno.fim)")
    $null = $sb.AppendLine("")

    # Seções por sistema
    $secoes = @(
        @{ titulo='SAF';     ids=@('saf');                           cat='SAF'     }
        @{ titulo='MDW';     ids=@('mdw');                           cat='MDW'     }
        @{ titulo='Telecom'; ids=@('telecom','alarme_telecom');      cat='Telecom' }
        @{ titulo='PN';      ids=@('pn_bodoco','pn_trem');           cat='PN'      }
    )

    foreach ($sec in $secoes) {
        $rProblemas = @($linhas | Where-Object {
            $_.tipo -eq 'ronda' -and $sec.ids -contains $_.id -and
            $_.PSObject.Properties['status'] -and $_.status -ne 'ok'
        })
        $rPerdidas  = @($linhas | Where-Object { $_.tipo -eq 'ronda_perdida' -and $sec.ids -contains $_.id })
        $acsAbertos = @($itensAbertos | Where-Object { $_.categoria -and $_.categoria -eq $sec.cat })

        $null = $sb.AppendLine("━━ *$($sec.titulo)*")

        if ($rProblemas.Count -eq 0 -and $rPerdidas.Count -eq 0 -and $acsAbertos.Count -eq 0) {
            $null = $sb.AppendLine("✅ Sem ocorrências")
        } else {
            foreach ($p in @($rProblemas | Sort-Object ts)) {
                $h      = ([datetime]$p.ts).ToString('HH:mm')
                $nome   = if ($rotinasMap.ContainsKey($p.id)) { $rotinasMap[$p.id] } else { $p.id }
                $mProp  = $p.PSObject.Properties['motivo']
                $motivo = if ($mProp -and $mProp.Value) { " [$($mProp.Value)]" } else { '' }
                $oProp  = $p.PSObject.Properties['obs']
                $obs    = if ($oProp -and $oProp.Value) { ": $($oProp.Value)" } else { '' }
                $null   = $sb.AppendLine("⚠️ $nome${motivo}${obs} ($h)")
            }
            foreach ($p in @($rPerdidas | Sort-Object ts)) {
                $h    = ([datetime]$p.ts).ToString('HH:mm')
                $nome = if ($rotinasMap.ContainsKey($p.id)) { $rotinasMap[$p.id] } else { $p.id }
                $am   = if ($p.PSObject.Properties['atrasoMin']) { " (+$($p.atrasoMin)min)" } else { '' }
                $null = $sb.AppendLine("❌ ${nome}: Ronda perdida$am ($h)")
            }
            foreach ($a in $acsAbertos) {
                $h    = ([datetime]$a.ts).ToString('HH:mm')
                $null = $sb.AppendLine("⚡ $($a.desc) (desde $h)")
            }
        }
        $null = $sb.AppendLine("")
    }

    # Todos os acionamentos do turno (abertos e encerrados)
    if ($todosItens.Count -gt 0) {
        $null = $sb.AppendLine("━━ *Acionamentos do turno*")
        $sortCrit = @{ Expression = { switch ($_.criticidade) { 'critico' {0} 'alto' {0} 'medio' {1} default {2} } } }
        foreach ($a in ($todosItens | Sort-Object $sortCrit)) {
            $h   = ([datetime]$a.ts).ToString('HH:mm')
            $cat = if ($a.categoria) { "[$($a.categoria)] " } else { '' }
            if ($a.encerrado) {
                # acha o evento de encerramento para pegar a hora
                $encEv = $linhas | Where-Object { $_.tipo -eq 'item_encerrado' -and $_.PSObject.Properties['itemId'] -and $_.itemId -eq $a.itemId } | Sort-Object ts | Select-Object -Last 1
                $hEnc  = if ($encEv) { " $( ([datetime]$encEv.ts).ToString('HH:mm'))" } else { '' }
                $null  = $sb.AppendLine("✓ [ENC${hEnc}] ${cat}$($a.desc)")
            } else {
                $null = $sb.AppendLine("⚡ [ABERTO] ${cat}$($a.desc) (desde $h)")
            }
            # atualizações
            foreach ($n in $a.notas) {
                $hn   = ([datetime]$n.ts).ToString('HH:mm')
                $null = $sb.AppendLine("  › $hn — $($n.nota)")
            }
        }
        $null = $sb.AppendLine("")
    }

    # Para o próximo turno
    $repCriados   = @($linhas | Where-Object { $_.tipo -eq 'informativo' -and $_.PSObject.Properties['repasse'] -and $_.repasse -eq $true })
    $repassesAtiv = @(Get-RepassesAtivos)
    if ($repCriados.Count -gt 0 -or $repassesAtiv.Count -gt 0) {
        $null = $sb.AppendLine("━━ *Para o próximo turno*")
        foreach ($r in $repCriados) {
            $emoji = if ($r.PSObject.Properties['tipoRepasse'] -and $r.tipoRepasse -eq 'pendencia') { "⌛" } else { "ℹ️" }
            $null  = $sb.AppendLine("$emoji $($r.desc)")
        }
        foreach ($r in $repassesAtiv) {
            $emoji = if ($r.tipoRepasse -eq 'pendencia') { "⌛" } else { "ℹ️" }
            $null  = $sb.AppendLine("$emoji $($r.desc)")
        }
    }

    return $sb.ToString().TrimEnd()
}

# ─── Servidor HTTP ────────────────────────────────────────────────────────────
function Get-MimeType([string]$ext) {
    switch ($ext) {
        '.html' { return 'text/html; charset=utf-8' }
        '.js'   { return 'application/javascript; charset=utf-8' }
        '.css'  { return 'text/css; charset=utf-8' }
        '.json' { return 'application/json; charset=utf-8' }
        default { return 'application/octet-stream' }
    }
}

function Send-Bytes($ctx, [int]$status, [string]$contentType, [byte[]]$bytes) {
    $ctx.Response.StatusCode      = $status
    $ctx.Response.ContentType     = $contentType
    $ctx.Response.ContentLength64 = $bytes.Length
    $ctx.Response.Headers.Add('Cache-Control', 'no-store')
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    $ctx.Response.OutputStream.Close()
}

function Send-Text($ctx, [int]$status, [string]$contentType, [string]$body) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    Send-Bytes $ctx $status $contentType $bytes
}

function Send-Json($ctx, [int]$status, $obj) {
    $json = $obj | ConvertTo-Json -Depth 10 -Compress
    Send-Text $ctx $status 'application/json; charset=utf-8' $json
}

function Read-Body($ctx) {
    $reader = [System.IO.StreamReader]::new($ctx.Request.InputStream)
    $raw    = $reader.ReadToEnd()
    $reader.Close()
    if ($raw) { return $raw | ConvertFrom-Json } else { return $null }
}

function Serve-StaticFile($ctx, [string]$filePath) {
    if (-not (Test-Path $filePath)) {
        Send-Json $ctx 404 @{erro='arquivo não encontrado'}
        return
    }
    $bytes = [System.IO.File]::ReadAllBytes($filePath)
    $ext   = [System.IO.Path]::GetExtension($filePath)
    Send-Bytes $ctx 200 (Get-MimeType $ext) $bytes
}

# ─── Inicialização ────────────────────────────────────────────────────────────
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add("http://localhost:$script:Port/")
$listener.Start()

Write-Host ""
Write-Host "  Plantão CCM iniciado em http://localhost:$script:Port/" -ForegroundColor Green
Write-Host "  Pressione Ctrl+C para encerrar." -ForegroundColor Yellow
Write-Host ""

Start-Process "http://localhost:$script:Port/"

# ─── Loop principal ───────────────────────────────────────────────────────────
try {
    while ($listener.IsListening) {
        $ctx    = $listener.GetContext()
        $req    = $ctx.Request
        $url    = $req.Url.AbsolutePath.TrimEnd('/')
        $method = $req.HttpMethod

        try {
            # ── Arquivos estáticos ──
            if ($url -eq '' -or $url -eq '/') {
                Serve-StaticFile $ctx (Join-Path $script:WebDir 'index.html')

            } elseif ($url -eq '/app.js') {
                Serve-StaticFile $ctx (Join-Path $script:WebDir 'app.js')

            } elseif ($url -eq '/style.css') {
                Serve-StaticFile $ctx (Join-Path $script:WebDir 'style.css')

            # ── API ──
            } elseif ($method -eq 'GET' -and $url -eq '/api/state') {
                Send-Json $ctx 200 (Get-Estado)

            } elseif ($method -eq 'POST' -and $url -eq '/api/aceitar-turno') {
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='turno_aberto'; plantonista=$env:USERNAME}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/evento') {
                $body = Read-Body $ctx
                if (-not $body) { Send-Json $ctx 400 @{erro='corpo vazio'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                $obj   = @{}
                $body.PSObject.Properties | ForEach-Object { $obj[$_.Name] = $_.Value }
                if ($obj['tipo'] -eq 'acionamento' -and -not $obj['itemId']) {
                    $obj['itemId'] = [System.Guid]::NewGuid().ToString('N').Substring(0, 8)
                }
                if ($obj['tipo'] -eq 'anotacao' -and -not $obj['notaId']) {
                    $obj['notaId'] = [System.Guid]::NewGuid().ToString('N').Substring(0, 8)
                }
                if ($obj['tipo'] -eq 'ronda' -and $obj['status'] -eq 'ok' -and $obj['id']) {
                    $rotDef    = $script:Catalogo | Where-Object { $_.id -eq $obj['id'] } | Select-Object -First 1
                    $intervalo = if ($rotDef) { $rotDef.intervaloMin } else { $null }
                    if ($intervalo) {
                        try {
                            $executions = @(Get-Linhas $path | Where-Object { $_.tipo -eq 'ronda' -and $_.id -eq $obj['id'] })
                            if ($executions.Count -gt 0) {
                                # compara com a última execução registrada
                                $lastDt = [datetime]($executions | Sort-Object ts | Select-Object -Last 1).ts
                                $diff   = (Get-Date - $lastDt).TotalMinutes
                            } else {
                                # Bug 4: primeira ronda — usa hora de assunção
                                $assEvts = @(Get-Linhas $path | Where-Object { $_.tipo -eq 'turno_aberto' })
                                if ($assEvts.Count -gt 0 -and $assEvts[-1].PSObject.Properties['ts']) {
                                    try { $turnoRef = [datetime]$assEvts[-1].ts } catch {
                                        $hi = [int]($turno.inicio -split ':')[0]; $mi = [int]($turno.inicio -split ':')[1]
                                        $turnoRef = $turno.data.AddHours($hi).AddMinutes($mi)
                                    }
                                } else {
                                    $hi = [int]($turno.inicio -split ':')[0]; $mi = [int]($turno.inicio -split ':')[1]
                                    $turnoRef = $turno.data.AddHours($hi).AddMinutes($mi)
                                }
                                $diff = (Get-Date - $turnoRef).TotalMinutes
                            }
                            if ($diff -gt [double]$intervalo) {
                                $obj['emAtraso']  = $true
                                $obj['atrasoMin'] = [Math]::Round($diff - [double]$intervalo)
                            }
                        } catch {}
                    }
                }
                if ($obj['tipo'] -eq 'informativo' -and $obj['repasse']) {
                    $obj['repasseId'] = [System.Guid]::NewGuid().ToString('N').Substring(0, 8)
                    if (-not $obj['repassarN'] -or [int]$obj['repassarN'] -lt 1) { $obj['repassarN'] = 1 }
                    if (-not $obj['tipoRepasse']) { $obj['tipoRepasse'] = 'informativo' }
                }
                Add-Linha $path $obj
                Send-Json $ctx 200 @{ok=$true; itemId=$obj['itemId']}

            } elseif ($method -eq 'POST' -and $url -eq '/api/encerrar-item') {
                $body  = Read-Body $ctx
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='item_encerrado'; itemId=$body.itemId; obs=$body.obs}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'GET' -and $url -eq '/api/passagem') {
                $texto = Get-TextoPassagem
                Send-Json $ctx 200 @{texto=$texto}

            } elseif ($method -eq 'GET' -and $url -eq '/api/resumo-passagem') {
                $texto = Get-ResumoPassagem
                Send-Json $ctx 200 @{texto=$texto}

            } elseif ($method -eq 'POST' -and $url -eq '/api/handoff') {
                $texto = Get-TextoPassagem
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='passagem'; texto=$texto}
                Send-Json $ctx 200 @{ok=$true; texto=$texto}

            } elseif ($method -eq 'POST' -and $url -eq '/api/exclusivo') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.id) { Send-Json $ctx 400 @{erro='id obrigatório'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='exclusivo'; id=$body.id}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/aviso') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.texto) { Send-Json $ctx 400 @{erro='texto obrigatório'}; continue }
                $avisoId = [System.Guid]::NewGuid().ToString('N').Substring(0, 8)
                Add-Linha (Get-AvisosPath) @{tipo='aviso_criado'; avisoId=$avisoId; texto=$body.texto; plantonista=$env:USERNAME}
                Send-Json $ctx 200 @{ok=$true; avisoId=$avisoId}

            } elseif ($method -eq 'POST' -and $url -eq '/api/arquivar-aviso') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.avisoId) { Send-Json $ctx 400 @{erro='avisoId obrigatório'}; continue }
                Add-Linha (Get-AvisosPath) @{tipo='aviso_arquivado'; avisoId=$body.avisoId; plantonista=$env:USERNAME}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/encerrar-repasse') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.repasseId) { Send-Json $ctx 400 @{erro='repasseId obrigatorio'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='repasse_concluido'; repasseId=$body.repasseId}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/apagar-nota') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.notaId) { Send-Json $ctx 400 @{erro='notaId obrigatorio'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='anotacao_apagada'; notaId=[string]$body.notaId}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/editar-nota') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.notaId -or -not $body.desc) { Send-Json $ctx 400 @{erro='notaId e desc obrigatorios'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='anotacao_editada'; notaId=[string]$body.notaId; desc=[string]$body.desc}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/editar-informativo') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.repasseId -or -not $body.desc) { Send-Json $ctx 400 @{erro='repasseId e desc obrigatorios'}; continue }
                $turno = Get-TurnoAtual
                $path  = Get-CaminhoArquivo $turno
                Add-Linha $path @{tipo='informativo_editado'; repasseId=[string]$body.repasseId; desc=[string]$body.desc}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/nao-feito-repasse') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.repasseId) { Send-Json $ctx 400 @{erro='repasseId obrigatorio'}; continue }
                $turno  = Get-TurnoAtual
                $path   = Get-CaminhoArquivo $turno
                $motivo = ''
                if ($body.PSObject.Properties['motivo'] -and $body.motivo) { $motivo = [string]$body.motivo }
                Add-Linha $path @{tipo='repasse_nao_feito'; repasseId=[string]$body.repasseId; motivo=$motivo}
                Send-Json $ctx 200 @{ok=$true}

            } elseif ($method -eq 'POST' -and $url -eq '/api/abrir-email') {
                $body = Read-Body $ctx
                if (-not $body -or -not $body.para) { Send-Json $ctx 400 @{erro='campo "para" obrigatorio'}; continue }
                try {
                    $outlook = New-Object -ComObject Outlook.Application -ErrorAction Stop
                    $mail    = $outlook.CreateItem(0)
                    $mail.To = [string]$body.para
                    if ($body.PSObject.Properties['cc'] -and $body.cc) { $mail.CC = [string]$body.cc }
                    if ($body.PSObject.Properties['assunto'] -and $body.assunto) { $mail.Subject = [string]$body.assunto }
                    if ($body.PSObject.Properties['htmlBody'] -and $body.htmlBody) { $mail.HTMLBody = [string]$body.htmlBody }
                    $mail.Display()
                    Send-Json $ctx 200 @{ok=$true}
                } catch {
                    Send-Json $ctx 500 @{erro="Não foi possível abrir o Outlook: $_"}
                }

            } else {
                Send-Json $ctx 404 @{erro='não encontrado'; url=$url}
            }

        } catch {
            $errMsg = "$_  |  $($_.ScriptStackTrace -replace '\n',' | ')"
            Write-Warning "Erro em $method $url : $errMsg"
            try { Send-Json $ctx 500 @{erro=$_.ToString()} } catch { }
        }
    }
} finally {
    $listener.Stop()
    Write-Host 'Servidor encerrado.' -ForegroundColor Red
}
