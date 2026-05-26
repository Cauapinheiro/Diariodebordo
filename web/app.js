"use strict";

const $ = (id) => document.getElementById(id);
const asArray = (x) => {
  if (Array.isArray(x)) return x;
  if (x == null || x === "") return [];
  if (typeof x === "object" && Object.keys(x).length === 0) return []; // PS serializa @() como {}
  return [x];
};

const api = async (path, method = "GET", body) => {
  const opt = { method };
  if (body !== undefined) {
    opt.headers = { "Content-Type": "application/json" };
    opt.body = JSON.stringify(body);
  }
  const r = await fetch(path, opt);
  return r.json();
};

let estado = null;
let _diarioFiltro   = "tudo";
let _diarioFiltroId = null;
let _diarioLimit    = 60;

const GRACE_MIN = 5; // tolerância antes de marcar como atrasado

// ── Helpers visuais ────────────────────────────────────────────────────────────
function critClass(c) {
  if (c === "alto" || c === "critico") return "crit-alto";
  if (c === "medio") return "crit-medio";
  return "crit-leve";
}
function critLabel(c) {
  if (c === "alto" || c === "critico") return "Crítico";
  if (c === "medio") return "Médio";
  return "Leve";
}
function hhmm(iso) {
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? "—" : d.toTimeString().slice(0, 5);
  } catch { return "—"; }
}
function agoraHHMM() {
  return new Date().toTimeString().slice(0, 5);
}
function nomeRotina(id) {
  const r = asArray(estado && estado.rotinas).find(x => x.id === id);
  return r ? r.nome : id;
}

// ── Carregar ──────────────────────────────────────────────────────────────────
async function carregar() {
  estado = await api("/api/state");
  _diarioLimit = Math.max(_diarioLimit, 60); // preserva expansão manual mas não deixa cair abaixo do mínimo
  renderTopo();
  renderHandoff();
  renderAvisos();
  renderInformativos();
  renderExclusivos();
  renderBloco();
  renderPendente();
  renderAndamento();
  renderDiario();
  verificarAlertas();
  $("sec-prazos").classList.add("hidden");
}

// ── Topo ──────────────────────────────────────────────────────────────────────
function renderTopo() {
  const t = (estado && estado.turno) || {};
  $("turno-info").textContent = "Turno " + (t.nome || "—") + "  ·  " + (t.plantonista || "—");
  $("hora").textContent = agoraHHMM();
  $("fim-turno").textContent = t.fim ? ("TERMINA " + t.fim) : "—";
  const elAssuncao = $("topo-assuncao");
  if (elAssuncao) elAssuncao.textContent = t.horaAssuncao ? "assumido às " + t.horaAssuncao : "";

  const bar = $("progress-bar");
  const pct = t.inicio && t.fim ? pctTurno(t.inicio, t.fim) : 0;
  if (bar) bar.style.width = pct + "%";
  const elPct = $("topo-pct");
  if (elPct) elPct.textContent = pct + "%";

  const elIni = $("topo-inicio");
  const elFim = $("topo-fim");
  if (elIni) elIni.textContent = t.inicio || "—";
  if (elFim) elFim.textContent = t.fim    || "—";

  if (t.inicio && t.fim) {
    const { decorrido, faltam } = calcTempos(t.inicio, t.fim);
    const elDec = $("topo-decorrido");
    const elFal = $("topo-faltam");
    if (elDec) elDec.textContent = decorrido;
    if (elFal) elFal.textContent = faltam;
  }

  const pend = asArray(estado && estado.rotinas).filter(r => r.pendente).length;
  const conc = asArray(estado && estado.log).filter(e => e.tipo === "ronda" && e.status === "ok").length;
  const elPend = $("stat-pendencias");
  const elConc = $("stat-concluidos");
  if (elPend) elPend.textContent = pend;
  if (elConc) elConc.textContent = conc;
  const elSub = $("stat-pendencias-sub");
  if (elSub) elSub.textContent = pend === 1 ? "item em aberto" : "itens em aberto";
}

function calcTempos(inicio, fim) {
  try {
    const [hi, mi] = inicio.split(":").map(Number);
    const [hf, mf] = fim.split(":").map(Number);
    const now = new Date();
    let ini = hi * 60 + mi, end = hf * 60 + mf, cur = now.getHours() * 60 + now.getMinutes();
    if (end <= ini) { end += 1440; if (cur < ini) cur += 1440; }
    const totalMin = end - ini;
    const decMin   = Math.max(0, Math.min(totalMin, cur - ini));
    const falMin   = Math.max(0, totalMin - decMin);
    const fmt = m => `${String(Math.floor(m / 60)).padStart(2, "0")}h${String(m % 60).padStart(2, "0")}`;
    return { decorrido: fmt(decMin) + " decorridos", faltam: "faltam " + fmt(falMin) };
  } catch { return { decorrido: "—", faltam: "—" }; }
}

function calcShiftDurMin(inicio, fim) {
  if (!inicio || !fim) return 480;
  try {
    const [hi, mi] = inicio.split(":").map(Number);
    const [hf, mf] = fim.split(":").map(Number);
    let ini = hi * 60 + mi, end = hf * 60 + mf;
    if (end <= ini) end += 1440;
    return end - ini;
  } catch { return 480; }
}

function pctTurno(inicio, fim) {
  try {
    const [hi, mi] = inicio.split(":").map(Number);
    const [hf, mf] = fim.split(":").map(Number);
    const now = new Date();
    let ini = hi * 60 + mi, end = hf * 60 + mf, cur = now.getHours() * 60 + now.getMinutes();
    if (end <= ini) { end += 1440; if (cur < ini) cur += 1440; }
    return Math.max(0, Math.min(100, Math.round((cur - ini) / (end - ini) * 100)));
  } catch { return 0; }
}

// ── Avisos ────────────────────────────────────────────────────────────────────
function renderAvisos() {
  const avisos = asArray(estado.avisos);
  const sec = $("sec-avisos");
  $("avisos-count").textContent = avisos.length;
  if (avisos.length === 0) { sec.classList.add("hidden"); return; }
  sec.classList.remove("hidden");
  $("lista-avisos").innerHTML = avisos.map(a => `
    <div class="aviso-item">
      <div class="aviso-texto">${a.texto || ""}</div>
      <div class="row">
        <span class="muted small">${a.plantonista || "—"} · ${hhmm(a.ts)}</span>
        <button class="btn btn-sm push" onclick="arquivarAviso('${a.avisoId}')">Remover</button>
      </div>
    </div>`).join("");
}

// ── Passagem recebida (handoff completo) ──────────────────────────────────────
function renderHandoff() {
  const t   = (estado && estado.turno) || {};
  const box = $("handoff");
  if (t.aberto) { box.classList.add("hidden"); document.body.classList.remove("pre-turno"); return; }
  box.classList.remove("hidden");
  document.body.classList.add("pre-turno");

  const ant            = estado.turnoAnterior || {};
  const itAb           = asArray(ant.itensAbertos);
  const exclPend       = asArray(ant.exclusivosPendentes);
  const rondasAtrasadas = asArray(ant.rondasAtrasadas);
  const repAb          = asArray(estado.repasses);
  const pendencias     = repAb.filter(r => r.tipoRepasse === "pendencia");
  const informativos   = repAb.filter(r => r.tipoRepasse !== "pendencia");

  const quem = ant.plantonista
    ? `Turno ${ant.turnoNome || "—"} · ${ant.plantonista}`
    : `Turno ${t.nome || "—"} sem histórico anterior`;
  $("handoff-meta").textContent = quem;

  // Métricas
  const metricas = [
    { label: "Itens abertos",   valor: itAb.length,       alerta: itAb.length > 0 },
    { label: "Pendências",      valor: pendencias.length, alerta: pendencias.length > 0 },
    { label: "Checklist pend.", valor: exclPend.length,   alerta: exclPend.length > 0 }
  ];
  const metricasHtml = `<div class="metrics-row">${metricas.map(m => `
    <div class="metric-card${m.alerta ? " metric-alert" : ""}">
      <div class="metric-valor">${m.valor}</div>
      <div class="metric-label">${m.label}</div>
    </div>`).join("")}</div>`;

  // Pendências como checkboxes
  let pendenciasHtml = "";
  if (pendencias.length > 0) {
    pendenciasHtml = `<div class="handoff-section-title">Pendências para resolver</div>
      <div class="pend-handoff-lista">` +
      pendencias.map(p => `
        <div class="pend-handoff-row" id="prow-${p.repasseId}">
          <div class="pend-handoff-main">
            <div class="pend-handoff-desc">${p.desc || "—"}</div>
            <div id="prow-acoes-${p.repasseId}" class="pend-handoff-acoes">
              <button class="btn btn-sm btn-check-rep" onclick="marcarPendenciaFeita('${p.repasseId}')">✓ Feito</button>
              <button class="btn btn-sm" onclick="abrirNaoFiz('${p.repasseId}')">Não consegui</button>
            </div>
          </div>
          <div id="prow-form-${p.repasseId}" class="pend-nao-fiz-form hidden">
            <textarea id="prow-motivo-${p.repasseId}" rows="2" placeholder="Qual o motivo? (obrigatório)"></textarea>
            <div class="row">
              <button class="btn btn-sm" onclick="cancelarNaoFiz('${p.repasseId}')">Cancelar</button>
              <button class="btn btn-sm btn-primary" onclick="confirmarNaoFiz('${p.repasseId}')">Confirmar</button>
            </div>
          </div>
        </div>`).join("") +
      `</div>`;
  }

  // Itens herdados
  let itensHtml = "";
  if (itAb.length > 0) {
    const ord = { critico: 0, alto: 0, medio: 1, leve: 2 };
    const sorted = [...itAb].sort((a, b) => (ord[a.criticidade] ?? 1) - (ord[b.criticidade] ?? 1));
    itensHtml = `<div class="handoff-section-title">Itens em aberto</div>` +
      sorted.map(i => `
        <div class="item-bloco item-herdado">
          <div class="row gap">
            <span class="tag ${critClass(i.criticidade)}">${critLabel(i.criticidade)}</span>
            ${i.categoria ? `<span class="tag">${i.categoria}</span>` : ""}
            ${i.escalada ? `<span class="tag crit-alto">ESCALADO</span>` : ""}
            <span class="item-nome">${i.linha || "—"}${i.km ? " · km " + i.km : ""}</span>
          </div>
          <div class="muted small">${i.desc || ""}</div>
        </div>`).join("");
  }

  // Informativos repassados com contagem de turnos restantes
  let informativosHtml = "";
  if (informativos.length > 0) {
    informativosHtml = `<div class="handoff-section-title">Informativos repassados</div>` +
      informativos.map(r => {
        const restam = r.turnoTotal - r.turnoAtual;
        return `
          <div class="handoff-info-row">
            <div class="handoff-info-desc">${r.desc || "—"}</div>
            <div class="handoff-info-meta">
              <span class="muted small">${hhmm(r.ts)}</span>
              <span class="rep-badge">turno ${r.turnoAtual} de ${r.turnoTotal}</span>
              <span class="muted small">${restam > 0 ? `· restam ${restam}` : "· último repasse"}</span>
            </div>
          </div>`;
      }).join("");
  }

  // Rondas feitas em atraso
  let rondasHtml = "";
  if (rondasAtrasadas.length > 0) {
    rondasHtml = `<div class="handoff-section-title">Rondas feitas em atraso (turno anterior)</div>
      <div class="handoff-rondas-lista">` +
      rondasAtrasadas.map(r => `
        <div class="handoff-ronda-row">
          <span class="muted mono">${r.hora}</span>
          <span class="handoff-ronda-nome">${r.nome}</span>
          <span class="dtag dtag-warn">+${r.atrasoMin}min</span>
          ${r.status !== "ok" ? `<span class="dtag dtag-erro">PROBLEMA</span>` : ""}
        </div>`).join("") +
      `</div>`;
  }

  // Checklist pendente
  let exclHtml = "";
  if (exclPend.length > 0) {
    exclHtml = `<div class="handoff-section-title">Checklist não realizado</div>` +
      exclPend.map(e => `
        <div class="linha">
          <span class="muted mono">—</span><span>${e.nome}</span>
        </div>`).join("");
  }

  const semPend = itAb.length === 0 && pendencias.length === 0 && informativos.length === 0 && rondasAtrasadas.length === 0 && exclPend.length === 0;
  $("handoff-body").innerHTML = metricasHtml + pendenciasHtml + informativosHtml + rondasHtml + itensHtml + exclHtml +
    (semPend ? `<div class="muted small" style="margin-top:8px">Turno anterior sem pendências.</div>` : "");
}

// ── Informativos a repassar (herdados + criados neste turno) ──────────────────
function renderInformativos() {
  const sec = $("sec-informativos");
  if (!sec) return;

  const log = asArray(estado.log);

  // cancelados e edições aplicadas
  const cancelados = new Set(
    log.filter(e => e.tipo === "repasse_concluido" && e.repasseId).map(e => e.repasseId)
  );
  const edicoes = {};
  log.filter(e => e.tipo === "informativo_editado" && e.repasseId && e.desc)
     .forEach(e => { edicoes[e.repasseId] = e.desc; });

  // Bug 1: pendências herdadas separadas (não filtrar mais)
  const herdadosPend = asArray(estado.repasses).filter(r => r.tipoRepasse === "pendencia");
  const herdados     = asArray(estado.repasses).filter(r => r.tipoRepasse !== "pendencia");
  // Pendências criadas NESTE turno — criador pode cancelar se resolver
  const doTurnoPend  = log.filter(e =>
    e.tipo === "informativo" && e.repasse === true && e.tipoRepasse === "pendencia" &&
    e.repasseId && !cancelados.has(e.repasseId)
  ).map(e => ({ ...e, desc: edicoes[e.repasseId] || e.desc }));
  const doTurno      = log.filter(e =>
    e.tipo === "informativo" && e.repasse === true && e.tipoRepasse !== "pendencia" &&
    e.repasseId && !cancelados.has(e.repasseId)
  ).map(e => ({ ...e, desc: edicoes[e.repasseId] || e.desc }));

  const total = herdadosPend.length + herdados.length + doTurno.length + doTurnoPend.length;
  sec.classList.remove("hidden");
  $("informativos-count").textContent = total;

  if (total === 0) {
    $("lista-informativos").innerHTML = `<div class="rep-vazio muted small">Nenhum informativo para repassar.</div>`;
    return;
  }

  // Bug 1: pendências com checkbox (✓ Feito / Não consegui)
  const pendenciasHtml = herdadosPend.map(p => `
    <div class="rep-pendencia-herd" id="pinf-row-${p.repasseId}">
      <div class="row gap" style="margin-bottom:4px">
        <span class="rep-badge rep-badge-pend">⌛ Pendência herdada</span>
        <span class="muted small push">${hhmm(p.ts)}</span>
      </div>
      <div class="pend-handoff-desc" style="font-size:13px">${p.desc || "—"}</div>
      <div id="pinf-acoes-${p.repasseId}" class="pend-handoff-acoes">
        <button class="btn btn-sm btn-check-rep" onclick="marcarPendInf('${p.repasseId}')">✓ Feito</button>
        <button class="btn btn-sm" onclick="abrirNaoFizInf('${p.repasseId}')">Não consegui</button>
      </div>
      <div id="pinf-form-${p.repasseId}" class="pend-nao-fiz-form hidden">
        <textarea id="pinf-motivo-${p.repasseId}" rows="2" placeholder="Qual o motivo? (obrigatório)"></textarea>
        <div class="row">
          <button class="btn btn-sm" onclick="cancelarNaoFizInf('${p.repasseId}')">Cancelar</button>
          <button class="btn btn-sm btn-primary" onclick="confirmarNaoFizInf('${p.repasseId}')">Confirmar</button>
        </div>
      </div>
    </div>`).join("");

  // Bug 5: herdados informativos com botão editar
  const herdadosHtml = herdados.map(r => {
    const descEsc = (r.desc || "").replace(/"/g, "&quot;");
    return `
    <div class="repasse-item rep-informativo" id="inf-herd-row-${r.repasseId}">
      <div class="row gap">
        <span class="rep-badge">Herdado · turno ${r.turnoAtual} de ${r.turnoTotal}</span>
        <span class="muted small push">${hhmm(r.ts)}</span>
      </div>
      <div id="inf-herd-desc-${r.repasseId}" class="repasse-desc">${r.desc}</div>
      <div id="inf-herd-form-${r.repasseId}" class="hidden" style="margin-top:6px">
        <textarea id="inf-herd-txt-${r.repasseId}" rows="2">${descEsc}</textarea>
        <div class="row" style="gap:6px;margin-top:4px;border:none;padding:0">
          <button class="btn btn-sm" onclick="cancelarEditHerd('${r.repasseId}')">Cancelar</button>
          <button class="btn btn-sm btn-primary" onclick="confirmarEditHerd('${r.repasseId}')">Salvar</button>
        </div>
      </div>
      <div class="inf-acoes">
        <button class="btn-icon-nota" onclick="abrirEditHerd('${r.repasseId}')">✏ Editar</button>
        <button class="btn btn-sm btn-check-rep push" onclick="encerrarRepasse('${r.repasseId}')">✓ Lido</button>
      </div>
    </div>`;
  }).join("");

  const doTurnoHtml = doTurno.map(e => {
    const n      = e.repassarN || 1;
    const descEsc = (e.desc || "").replace(/"/g, "&quot;");
    return `
    <div class="repasse-item rep-informativo rep-novo" id="inf-row-${e.repasseId}">
      <div class="row gap">
        <span class="rep-badge rep-badge-novo">Novo · ${n} turno${n !== 1 ? "s" : ""}</span>
        <span class="muted small push">${hhmm(e.ts)}</span>
      </div>
      <div id="inf-desc-${e.repasseId}" class="repasse-desc">${e.desc || "—"}</div>
      <div id="inf-form-${e.repasseId}" class="hidden" style="margin-top:6px">
        <textarea id="inf-txt-${e.repasseId}" rows="2">${descEsc}</textarea>
        <div class="row" style="gap:6px;margin-top:4px;border:none;padding:0">
          <button class="btn btn-sm" onclick="cancelarEditInformativo('${e.repasseId}')">Cancelar</button>
          <button class="btn btn-sm btn-primary" onclick="confirmarEditInformativo('${e.repasseId}')">Salvar</button>
        </div>
      </div>
      <div class="inf-acoes">
        <button class="btn-icon-nota" onclick="abrirEditInformativo('${e.repasseId}')">✏ Editar</button>
        <button class="btn-icon-nota inf-btn-cancel" onclick="cancelarInformativo('${e.repasseId}')">× Remover</button>
      </div>
    </div>`;
  }).join("");

  // Pendências criadas neste turno com opção de cancelar
  const doTurnoPendHtml = doTurnoPend.map(e => {
    const n = e.repassarN || 1;
    return `
    <div class="repasse-item rep-pendencia" id="pturn-row-${e.repasseId}">
      <div class="row gap" style="margin-bottom:4px">
        <span class="rep-badge rep-badge-pend">⌛ Pendência criada · ${n} turno${n !== 1 ? "s" : ""}</span>
        <span class="muted small push">${hhmm(e.ts)}</span>
      </div>
      <div class="repasse-desc">${e.desc || "—"}</div>
      <div class="inf-acoes">
        <span class="muted small" style="flex:1">Criada por você — cancele se resolver</span>
        <button class="btn-icon-nota inf-btn-cancel" onclick="cancelarInformativo('${e.repasseId}')">× Cancelar</button>
      </div>
    </div>`;
  }).join("");

  $("lista-informativos").innerHTML = pendenciasHtml + doTurnoPendHtml + doTurnoHtml + herdadosHtml;
}

// ── Edição de informativos herdados (Bug 5) ───────────────────────────────────
function abrirEditHerd(repasseId) {
  document.getElementById("inf-herd-desc-" + repasseId)?.classList.add("hidden");
  const form = document.getElementById("inf-herd-form-" + repasseId);
  if (form) { form.classList.remove("hidden"); document.getElementById("inf-herd-txt-" + repasseId)?.focus(); }
}
function cancelarEditHerd(repasseId) {
  document.getElementById("inf-herd-desc-" + repasseId)?.classList.remove("hidden");
  document.getElementById("inf-herd-form-" + repasseId)?.classList.add("hidden");
}
async function confirmarEditHerd(repasseId) {
  const desc = (document.getElementById("inf-herd-txt-" + repasseId)?.value || "").trim();
  if (!desc) return;
  await api("/api/editar-informativo", "POST", { repasseId, desc });
  carregar();
}

// ── Pendências herdadas na seção Informativos (Bug 1) ─────────────────────────
async function marcarPendInf(repasseId) {
  await api("/api/encerrar-repasse", "POST", { repasseId });
  carregar();
}
function abrirNaoFizInf(repasseId) {
  document.getElementById("pinf-acoes-" + repasseId)?.classList.add("hidden");
  const form = document.getElementById("pinf-form-"  + repasseId);
  if (form) { form.classList.remove("hidden"); form.querySelector("textarea")?.focus(); }
}
function cancelarNaoFizInf(repasseId) {
  document.getElementById("pinf-acoes-" + repasseId)?.classList.remove("hidden");
  document.getElementById("pinf-form-"  + repasseId)?.classList.add("hidden");
}
async function confirmarNaoFizInf(repasseId) {
  const ta     = document.getElementById("pinf-motivo-" + repasseId);
  const motivo = (ta?.value || "").trim();
  if (!motivo) { ta?.focus(); return; }
  await api("/api/nao-feito-repasse", "POST", { repasseId, motivo });
  carregar();
}

function abrirEditInformativo(repasseId) {
  document.getElementById("inf-desc-" + repasseId)?.classList.add("hidden");
  const form = document.getElementById("inf-form-" + repasseId);
  if (form) { form.classList.remove("hidden"); document.getElementById("inf-txt-" + repasseId)?.focus(); }
}

function cancelarEditInformativo(repasseId) {
  document.getElementById("inf-desc-" + repasseId)?.classList.remove("hidden");
  document.getElementById("inf-form-" + repasseId)?.classList.add("hidden");
}

async function confirmarEditInformativo(repasseId) {
  const desc = (document.getElementById("inf-txt-" + repasseId)?.value || "").trim();
  if (!desc) return;
  await api("/api/editar-informativo", "POST", { repasseId, desc });
  carregar();
}

async function cancelarInformativo(repasseId) {
  await api("/api/encerrar-repasse", "POST", { repasseId });
  carregar();
}

async function encerrarRepasse(repasseId) {
  await api("/api/encerrar-repasse", "POST", { repasseId });
  carregar();
}

// ── Pendências do handoff ─────────────────────────────────────────────────────
async function marcarPendenciaFeita(repasseId) {
  await api("/api/encerrar-repasse", "POST", { repasseId });
  const row = document.getElementById("prow-" + repasseId);
  if (row) row.innerHTML = `<div class="pend-resolvida-msg pend-resolvida-feito">✓ Realizado</div>`;
  carregar();
}

function abrirNaoFiz(repasseId) {
  const acoes = document.getElementById("prow-acoes-" + repasseId);
  const form  = document.getElementById("prow-form-"  + repasseId);
  if (acoes) acoes.classList.add("hidden");
  if (form)  { form.classList.remove("hidden"); form.querySelector("textarea")?.focus(); }
}

function cancelarNaoFiz(repasseId) {
  const acoes = document.getElementById("prow-acoes-" + repasseId);
  const form  = document.getElementById("prow-form-"  + repasseId);
  if (acoes) acoes.classList.remove("hidden");
  if (form)  form.classList.add("hidden");
}

async function confirmarNaoFiz(repasseId) {
  const ta     = document.getElementById("prow-motivo-" + repasseId);
  const motivo = (ta?.value || "").trim();
  if (!motivo) { ta?.focus(); return; }
  await api("/api/nao-feito-repasse", "POST", { repasseId, motivo });
  const row = document.getElementById("prow-" + repasseId);
  if (row) row.innerHTML = `<div class="pend-resolvida-msg pend-resolvida-nao-feito">✗ Não realizado — ${motivo}</div>`;
  carregar();
}

// ── Criar pendência para o próximo turno ──────────────────────────────────────
function criarPendencia() {
  abrirModal("Deixar pendência para o próximo turno", `
    <p class="muted small" style="margin-bottom:12px">Aparece como checkbox na tela de passagem do próximo plantonista.</p>
    <label class="form-label">Descrição da pendência</label>
    <textarea id="pend-nova-desc" rows="4" placeholder="O que o próximo plantonista precisa fazer?"></textarea>
    <div id="pend-nova-erro" class="erro-txt hidden">Descreva a atividade antes de criar.</div>
    <label class="form-label">Repassar para</label>
    <select id="pend-nova-n">
      <option value="1">Próximo turno apenas</option>
      <option value="2">Próximos 2 turnos</option>
      <option value="3">Próximos 3 turnos</option>
    </select>
    <div class="modal-acao-row">
      <button class="btn" onclick="fecharModal()">Cancelar</button>
      <button class="btn btn-primary" onclick="enviarPendencia()">Criar pendência</button>
    </div>`);
}

async function enviarPendencia() {
  const desc = ($("pend-nova-desc")?.value || "").trim();
  if (!desc) { $("pend-nova-erro")?.classList.remove("hidden"); return; }
  const n = parseInt($("pend-nova-n")?.value || "1") || 1;
  await api("/api/evento", "POST", {
    tipo:        "informativo",
    desc,
    repasse:     true,
    repassarN:   n,
    tipoRepasse: "pendencia"
  });
  fecharModal(); carregar();
}

// ── Checklist exclusivos ──────────────────────────────────────────────────────
function renderExclusivos() {
  const exs = asArray(estado.exclusivos);
  const sec = $("sec-exclusivos");
  if (exs.length === 0) { sec.classList.add("hidden"); return; }
  sec.classList.remove("hidden");
  const feitos = exs.filter(e => e.feito).length;
  $("exclusivos-count").textContent = feitos + "/" + exs.length;
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();

  // verifica se prazo passou considerando cruzamento de meia-noite (turno Noite)
  function prazoPassou(prazoStr) {
    const [ph, pm] = prazoStr.split(":").map(Number);
    const prazoMin = ph * 60 + pm;
    // prazo após meia-noite (00:00–06:00) e agora ainda antes da meia-noite (22:00+): não passou
    if (prazoMin < 360 && nowMin >= 1320) return false;
    return nowMin > prazoMin;
  }

  $("lista-exclusivos").innerHTML = exs.map(ex => {
    let prazoHtml = "";
    if (ex.prazo && !ex.feito) {
      const isTipo = ex.tipoPrazo === "ate";
      const passou = isTipo && prazoPassou(ex.prazo);
      const label  = isTipo ? `antes das ${ex.prazo}` : `a partir das ${ex.prazo}`;
      const cls    = passou ? "excl-prazo-late" : "excl-prazo";
      prazoHtml = `<span class="${cls} push">${label}</span>`;
    } else if (ex.feito) {
      prazoHtml = `<span class="ok-tag push">feito</span>`;
    }

    const urgente = ex.prazo && !ex.feito && ex.tipoPrazo === "ate" && prazoPassou(ex.prazo);

    return `<div class="item-excl${ex.feito ? " feito" : ""}${urgente ? " excl-urgente" : ""}">
      <button class="btn-check${ex.feito ? " done" : ""}"
              onclick="${ex.feito ? "" : `marcarExclusivo('${ex.id}')`}"
              ${ex.feito ? "disabled" : ""}>${ex.feito ? "✓" : ""}</button>
      <div class="excl-info">
        <div class="item-nome">${ex.nome}</div>
      </div>
      ${prazoHtml}
    </div>`;
  }).join("");
}

async function marcarExclusivo(id) {
  await api("/api/exclusivo", "POST", { id });
  carregar();
}

// ── Rotinas pendentes ─────────────────────────────────────────────────────────
function renderPendente() {
  const t     = (estado && estado.turno) || {};
  const todas = asArray(estado.rotinas);
  const pend  = todas.filter(r => r.pendente);
  $("pendente-count").textContent = pend.length;

  const footer = $("pendente-footer");
  if (footer) footer.textContent = pend.length + (pend.length === 1 ? " tarefa" : " tarefas") + " aguardando";

  const now      = new Date();
  const nowMin   = now.getHours() * 60 + now.getMinutes();
  const shiftDur = calcShiftDurMin(t.inicio, t.fim);

  // SLA badge
  const slaBadge = $("sla-badge");
  if (slaBadge) {
    const atrasadas = pend.filter(r => {
      if (!r.ultimaVez || !r.intervaloMin) return true;
      const [h, m] = r.ultimaVez.split(":").map(Number);
      return (nowMin - (h * 60 + m) + 1440) % 1440 >= r.intervaloMin + GRACE_MIN;
    });
    slaBadge.className   = atrasadas.length > 0 ? "sla-badge sla-vermelho push" : "sla-badge sla-verde push";
    slaBadge.textContent = atrasadas.length > 0 ? "● SLA vermelho" : "● SLA verde";
  }

  if (todas.length === 0) {
    $("lista-pendente").innerHTML = `<div class="pend-vazio">Sem rotinas no catálogo.</div>`;
    return;
  }

  const sorted = [...todas].sort((a, b) => {
    if (a.pendente !== b.pendente) return a.pendente ? -1 : 1;
    return _proximoMin(a, nowMin) - _proximoMin(b, nowMin);
  });

  // Estado vazio — modo monitoramento
  const footerActions = $("pendente-footer-actions");
  if (pend.length === 0) {
    const proxima = sorted[0];
    const proxMin = proxima ? _proximoMin(proxima, nowMin) : null;

    const listaMonitor = sorted.map(r => {
      const proximo = _proximoMin(r, nowMin);
      const cls     = proximo <= 5 ? "pend-status-grace" : "pend-monitor-next";
      const label   = proximo <= 5 ? `vence em ${proximo}min` : `em ${proximo}min`;
      const etaStr  = r.intervaloMin >= 60
        ? `~${(r.intervaloMin / 60).toFixed(1).replace(".0","")}h`
        : `~${r.intervaloMin}min`;
      return `<div class="pend-item pend-item-monitor" onclick="verificarDeNovo('${r.id}')">
        <span class="pend-monitor-check">✓</span>
        <div class="pend-item-info">
          <div class="pend-item-nome">${r.nome}</div>
          <div class="pend-item-sub">${r.ultimaVez ? `última ${r.ultimaVez} · ` : ""}⊙ ${etaStr}</div>
        </div>
        <div class="pend-item-right">
          <span class="pend-item-status ${cls}">${label}</span>
          <button class="pend-warn-btn pend-warn-emdia" onclick="event.stopPropagation();problema('${r.id}')" title="Relatar problema">⚠</button>
        </div>
      </div>`;
    }).join("");

    $("lista-pendente").innerHTML = `
      <div class="pend-tudo-ok pend-tudo-ok-compact">
        <div class="pend-ok-check">✓</div>
        <div>
          <div class="pend-ok-title">Tudo em dia</div>
          ${proxima ? `<div class="pend-ok-proxima">próxima: <strong>${proxima.nome}</strong> em ${proxMin}min</div>` : ""}
        </div>
      </div>
      ${listaMonitor}`;
    if (footerActions) footerActions.classList.add("hidden");
    return;
  }
  if (footerActions) footerActions.classList.remove("hidden");

  $("lista-pendente").innerHTML = sorted.map(r => {
    const feitas = asArray(estado.log)
      .filter(e => e.tipo === "ronda" && e.id === r.id && e.status === "ok").length;
    const total  = r.intervaloMin ? Math.max(1, Math.ceil(shiftDur / r.intervaloMin)) : 1;

    let statusLabel, statusClass, urgClass = "", isDone = !r.pendente;

    if (r.pendente) {
      if (!r.ultimaVez) {
        statusLabel = "ainda não feita";
        statusClass = "pend-status-late";
        urgClass    = " pend-item-late";
      } else {
        const [lh, lm] = r.ultimaVez.split(":").map(Number);
        const elapsed  = (nowMin - (lh * 60 + lm) + 1440) % 1440;
        const diff     = r.intervaloMin - elapsed;
        if (diff <= -GRACE_MIN) {
          statusLabel = `atrasado ${-diff}min`;
          statusClass = "pend-status-late";
          urgClass    = " pend-item-late";
        } else {
          statusLabel = "verificar agora";
          statusClass = "pend-status-grace";
          urgClass    = " pend-item-grace";
        }
      }
    } else {
      const proximo = _proximoMin(r, nowMin);
      if (proximo <= 5) {
        statusLabel = `vence em ${proximo}min`;
        statusClass = "pend-status-grace";
        urgClass    = " pend-item-soon";
      } else {
        statusLabel = `próxima em ${proximo}min`;
        statusClass = "pend-status-next";
      }
    }

    const left = isDone
      ? `<button class="pend-chk pend-chk-done" onclick="verificarDeNovo('${r.id}')" title="Verificar de novo">✓</button>`
      : `<button class="pend-chk" onclick="marcar('${r.id}','ok')" title="Marcar OK"></button>`;

    const etaStr  = r.intervaloMin >= 60
      ? `~${(r.intervaloMin / 60).toFixed(1).replace(".0","")}h`
      : `~${r.intervaloMin} min`;
    const subInfo = `${r.ultimaVez ? `última ${r.ultimaVez} · ` : ""}⊙ ${etaStr}`;

    let badgeClass, badgeLabel;
    if (isDone) {
      badgeClass = "pend-badge-ok";   badgeLabel = "● em dia";
    } else if (urgClass.includes("late")) {
      badgeClass = "pend-badge-late";
      if (!r.ultimaVez) {
        badgeLabel = "● não feita";
      } else {
        const [lhb, lmb] = r.ultimaVez.split(":").map(Number);
        const elapsedB   = (nowMin - (lhb * 60 + lmb) + 1440) % 1440;
        badgeLabel = `● atrasado ${elapsedB - r.intervaloMin}min`;
      }
    } else if (urgClass.includes("grace")) {
      badgeClass = "pend-badge-warn"; badgeLabel = "● verificar";
    } else if (urgClass.includes("soon")) {
      badgeClass = "pend-badge-warn"; badgeLabel = `● vence em ${_proximoMin(r, nowMin)}min`;
    } else {
      badgeClass = "pend-badge-ok";   badgeLabel = "● em dia";
    }

    return `<div class="pend-item${isDone ? " pend-item-done" : ""}${urgClass}">
      ${left}
      <div class="pend-item-info">
        <div class="pend-item-nome">
          <span class="pend-nome-link" onclick="verHistoricoRotina('${r.id}')">${r.nome}</span>
        </div>
        <div class="pend-item-sub">${subInfo}</div>
      </div>
      <div class="pend-item-right">
        <span class="pend-badge ${badgeClass}">${badgeLabel}</span>
        <button class="pend-warn-btn${isDone ? " pend-warn-emdia" : ""}" onclick="problema('${r.id}')" title="Relatar problema">⚠</button>
      </div>
    </div>`;
  }).join("");
}

function _proximoMin(r, nowMin) {
  if (!r.ultimaVez || !r.intervaloMin) return r.intervaloMin || 999;
  const [h, m] = r.ultimaVez.split(":").map(Number);
  const elapsed = (nowMin - (h * 60 + m) + 1440) % 1440;
  return Math.max(0, r.intervaloMin - elapsed);
}

// ── Em andamento ──────────────────────────────────────────────────────────────
function renderAndamento() {
  const itens = asArray(estado.itens).filter(i => !i.encerrado);
  $("andamento-count").textContent = itens.length;
  const ordem = { critico: 0, alto: 0, medio: 1, baixo: 2, leve: 2 };
  itens.sort((a, b) => (ordem[a.criticidade] ?? 1) - (ordem[b.criticidade] ?? 1));
  if (itens.length === 0) {
    $("lista-andamento").innerHTML = `
      <div class="andamento-empty">
        <div class="andamento-empty-icon">⚡</div>
        <div class="andamento-empty-title">Nada em andamento</div>
        <div class="andamento-empty-sub">Acionamentos e tarefas iniciadas aparecem aqui.</div>
        <button class="btn" onclick="acionamento()" style="margin-top:10px">⚡ Iniciar acionamento</button>
      </div>`;
    return;
  }
  $("lista-andamento").innerHTML = itens.map(it => {
    const notas = it.notas || [];
    let notasHtml = "";
    if (notas.length > 0) {
      const ultima     = notas[notas.length - 1];
      const anteriores = notas.slice(0, -1);
      const linhaUltima = `<div class="nota-linha nota-ultima">
        <span class="muted mono">${hhmm(ultima.ts)}</span>
        <span>${ultima.nota}</span>
      </div>`;
      const linhasAnteriores = anteriores
        .map(n => `<div class="nota-linha">
          <span class="muted mono">${hhmm(n.ts)}</span>
          <span>${n.nota}</span>
        </div>`).join("");
      const toggleBtn = anteriores.length > 0
        ? `<button class="btn-historico" onclick="toggleHistorico('${it.itemId}')">
             ver histórico (${anteriores.length}) ▾
           </button>
           <div id="hist-${it.itemId}" class="aciona-historico hidden">${linhasAnteriores}</div>`
        : "";
      notasHtml = `<div class="aciona-updates">
        <div class="aciona-updates-header">
          <span class="aciona-updates-title">Última atualização</span>
        </div>
        ${linhaUltima}
        ${toggleBtn}
      </div>`;
    }
    return `
    <div class="item-bloco">
      <div class="row gap">
        <span class="tag ${critClass(it.criticidade)}">${critLabel(it.criticidade)}</span>
        ${it.escalada ? `<span class="tag crit-alto">ESCALADO</span>` : ""}
        ${it.categoria ? `<span class="tag">${it.categoria}</span>` : ""}
        <span class="item-nome">${it.linha || "—"}${it.km ? " · km " + it.km : ""}</span>
        <span class="muted small push">desde ${hhmm(it.ts)}</span>
      </div>
      ${it.desc ? `
      <div id="desc-${it.itemId}" class="aciona-desc">${it.desc}</div>
      <button id="desc-btn-${it.itemId}" class="btn-desc-toggle"
              onclick="toggleDescAciona('${it.itemId}')">ver mais ▾</button>` : ""}
      ${notasHtml}
      <div class="row">
        <button class="btn btn-sm" onclick="atualizarAcionamento('${it.itemId}')">Atualizar</button>
        <button class="btn btn-sm" onclick="encerrar('${it.itemId}')">Encerrar</button>
      </div>
    </div>`;
  }).join("");
  // esconde o botão "ver mais" quando o texto cabe sem truncar
  requestAnimationFrame(() => {
    document.querySelectorAll(".aciona-desc").forEach(el => {
      const btn = document.getElementById("desc-btn-" + el.id.replace("desc-", ""));
      if (btn) btn.style.display = el.scrollHeight > el.clientHeight + 2 ? "" : "none";
    });
  });
}

// ── Enriquece log com atraso calculado no cliente (fallback para eventos antigos) ──
function enrichLogWithAtraso(log) {
  const t       = (estado && estado.turno) || {};
  const rotinas = asArray(estado.rotinas);
  const lastTs  = {}; // último timestamp OK por rotina

  return log.map(e => {
    if (e.tipo !== "ronda" || e.status !== "ok") return e;

    // backend já marcou corretamente — usa como está
    if (e.emAtraso === true || e.emAtraso === false) {
      lastTs[e.id] = e.ts;
      return e;
    }

    const rotina = rotinas.find(r => r.id === e.id);
    if (!rotina || !rotina.intervaloMin) { lastTs[e.id] = e.ts; return e; }

    const eTs = new Date(e.ts);
    let diff;

    if (lastTs[e.id]) {
      diff = (eTs - new Date(lastTs[e.id])) / 60000;
    } else {
      // Bug 4: primeira ronda — usa hora de assunção se disponível
      if (t.assuncaoIso) {
        diff = (eTs - new Date(t.assuncaoIso)) / 60000;
      } else {
        const [hi, mi] = (t.inicio || "00:00").split(":").map(Number);
        const turnoIni = new Date(eTs);
        turnoIni.setHours(hi, mi, 0, 0);
        if (turnoIni > eTs) turnoIni.setDate(turnoIni.getDate() - 1);
        diff = (eTs - turnoIni) / 60000;
      }
    }

    lastTs[e.id] = e.ts;

    if (diff > rotina.intervaloMin) {
      return { ...e, emAtraso: true, atrasoMin: Math.round(diff - rotina.intervaloMin) };
    }
    return { ...e, emAtraso: false };
  });
}

// ── Diário ────────────────────────────────────────────────────────────────────
function renderDiario() {
  const todosLog = enrichLogWithAtraso(asArray(estado.log));
  $("diario-count").textContent = todosLog.length + " eventos";

  // aplica filtro
  let filtrado = todosLog;
  if (_diarioFiltro === "ronda") {
    filtrado = todosLog.filter(e => e.tipo === "ronda" || e.tipo === "ronda_perdida");
  } else if (_diarioFiltro === "acionamento") {
    filtrado = todosLog.filter(e =>
      e.tipo === "acionamento" || e.tipo === "atualizar_acionamento" || e.tipo === "item_encerrado"
    );
  } else if (_diarioFiltro === "informativo") {
    filtrado = todosLog.filter(e => e.tipo === "informativo" || e.tipo === "repasse_concluido");
  } else if (_diarioFiltro === "rotina" && _diarioFiltroId) {
    filtrado = todosLog.filter(e => e.tipo === "ronda" && e.id === _diarioFiltroId);
  }

  const total = filtrado.length;
  const log   = filtrado.slice(-_diarioLimit); // últimos N, cronológico

  // agrupa por hora
  const byHour = new Map();
  log.forEach(e => {
    const h = hhmm(e.ts).slice(0, 2) + ":00";
    if (!byHour.has(h)) byHour.set(h, []);
    byHour.get(h).push(e);
  });

  let html = "";

  // botão "ver mais" no topo se houver eventos anteriores escondidos
  const escondidos = total - log.length;
  if (escondidos > 0) {
    html += `<button class="diario-ver-mais" onclick="diarioVerMais()">
      ↑ Ver mais ${escondidos} evento${escondidos !== 1 ? "s" : ""} anteriores
    </button>`;
  }

  byHour.forEach((evts, hora) => {
    html += `<div class="diario-hora-sep">${hora} <span class="diario-hora-count">${evts.length} evento${evts.length !== 1 ? "s" : ""}</span></div>`;
    html += evts.map(diarioLinhaHtml).join("");
  });

  const el = $("lista-diario");
  el.innerHTML = html || `<div class="muted small" style="padding:8px 0">Sem eventos para este filtro.</div>`;
  if (escondidos === 0) el.scrollTop = el.scrollHeight; // só rola pro fim se não está expandindo
}

function diarioVerMais() {
  _diarioLimit += 50;
  renderDiario();
}

function setDiarioFiltro(tipo, id = null) {
  _diarioFiltro   = tipo;
  _diarioFiltroId = id;
  _diarioLimit    = 60;

  // atualiza botões
  document.querySelectorAll(".filtro-btn[data-filtro]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.filtro === tipo);
  });

  // botão de rotina específica
  const rotinaBtn = $("filtro-rotina-btn");
  if (rotinaBtn) {
    if (tipo === "rotina" && id) {
      rotinaBtn.textContent = "× " + nomeRotina(id);
      rotinaBtn.classList.remove("hidden");
      rotinaBtn.classList.add("active");
    } else {
      rotinaBtn.classList.add("hidden");
      rotinaBtn.classList.remove("active");
    }
  }

  renderDiario();
}

function verHistoricoRotina(id) {
  setDiarioFiltro("rotina", id);
  const el = $("sec-diario");
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
}

function diarioLinhaHtml(e) {
  let txt = e.tipo, tags = "", evClass = "ev-sistema", icon = "·";

  if (e.tipo === "ronda") {
    const ok = e.status === "ok";
    txt     = nomeRotina(e.id);
    evClass = ok ? "ev-ronda-ok" : "ev-ronda-problema";
    icon    = ok ? "✓" : "✕";
    tags    = ok
      ? `<span class="dtag dtag-ok">OK</span>`
      : `<span class="dtag dtag-erro">Problema</span><span class="dtag dtag-sla">SLA</span>`;
    if (ok && e.emAtraso) {
      tags += `<span class="dtag dtag-warn">ATRASO ${e.atrasoMin}min</span>`;
    }
  } else if (e.tipo === "acionamento") {
    txt     = "Acionamento";
    evClass = "ev-acionamento";
    icon    = "⚡";
    if (e.categoria) tags += `<span class="dtag">${e.categoria}</span>`;
    if (e.linha)     tags += `<span class="dtag">${e.linha}</span>`;
    if (e.km)        tags += `<span class="dtag">km ${e.km}</span>`;
  } else if (e.tipo === "informativo") {
    const isPend = e.tipoRepasse === "pendencia";
    txt     = isPend ? "Pendência" : "Informativo";
    evClass = "ev-informativo";
    icon    = isPend ? "⌛" : "✎";
    if (e.desc) tags += `<span class="dtag">${e.desc.slice(0, 24)}</span>`;
  } else if (e.tipo === "atualizar_acionamento") {
    txt     = "Atualização";
    evClass = "ev-acionamento";
    icon    = "⚡";
    if (e.nota) tags += `<span class="dtag">${e.nota.slice(0, 24)}</span>`;
  } else if (e.tipo === "adiamento") {
    const adi = e.adiMinutos || 15;
    txt     = `${nomeRotina(e.id)} · Adiado ${adi}min`;
    evClass = "ev-adiamento";
    icon    = "⊙";
    if (e.motivo) tags += `<span class="dtag">${e.motivo.slice(0, 30)}</span>`;
  } else if (e.tipo === "ronda_perdida") {
    txt     = nomeRotina(e.id) + " · Ronda perdida";
    evClass = "ev-ronda-problema";
    icon    = "✕";
    tags    = `<span class="dtag dtag-sla">PERDIDA</span>`;
    if (e.atrasoMin) tags += `<span class="dtag dtag-warn">+${e.atrasoMin}min</span>`;
  } else if (e.tipo === "anotacao") {
    txt     = e.desc ? e.desc.slice(0, 60) : "Nota";
    evClass = "ev-informativo";
    icon    = "✎";
    tags    = `<span class="dtag">nota</span>`;
  } else if (e.tipo === "anotacao_apagada") {
    return "";
  } else if (e.tipo === "repasse_nao_feito") {
    txt     = "Pendência não realizada";
    evClass = "ev-ronda-problema";
    icon    = "✕";
    tags    = `<span class="dtag dtag-erro">NÃO FEITO</span>`;
    if (e.motivo) tags += `<span class="dtag dtag-warn">${e.motivo.slice(0, 40)}</span>`;
  } else if (e.tipo === "item_encerrado")  { txt = "item encerrado";    }
  else if (e.tipo === "turno_aberto")      { txt = "turno aberto";      }
  else if (e.tipo === "passagem")          { txt = "passagem gerada";   }
  else if (e.tipo === "exclusivo")         { txt = `checklist · ${nomeRotina(e.id) || e.id}`; }
  else if (e.tipo === "repasse_concluido") { txt = "repasse encerrado"; }

  return `<div class="diario-linha ${evClass}">
    <span class="diario-hora">${hhmm(e.ts)}</span>
    <span class="ev-icon">${icon}</span>
    <span class="diario-txt">${txt}</span>
    ${tags ? `<span class="diario-tags">${tags}</span>` : ""}
  </div>`;
}

// ── Alertas com escalonamento ─────────────────────────────────────────────────
// firstSeen por rotina — rastreia quando cada rotina ficou pendente pela 1ª vez
const _alertFirstSeen    = {};
// rondas perdidas já registradas nesta sessão (rotinaId_data)
const _rondasPerdidasReg = new Set();
let   _alertLevel        = 0;   // nível atual do banner
let   _alertLastSoundAt  = 0;   // timestamp do último som
let   _alertSnoozeUntil  = 0;   // timestamp até quando o banner está em soneca
let   _alertSnoozeLevel  = 0;   // nível que foi colocado em soneca
let   _alertSnoozeKey    = "";  // conjunto de pendentes quando a soneca foi ativada
let   _tituloInterval      = null;  // intervalo do título piscando
let   _cardAlertaRotinaId  = null;  // rotina atualmente no card
const _cardSnooze          = {};    // rotinaId → timestamp de snooze do card
let   _alertLastNotifAt    = 0;     // timestamp da última notificação OS enviada

function abrirCardAlerta(rotina) {
  if (_cardAlertaRotinaId === rotina.id) return;            // já mostrando esta rotina
  if ((_cardSnooze[rotina.id] || 0) > Date.now()) return;  // snoozada pelo Adiar

  _cardAlertaRotinaId = rotina.id;

  const t        = (estado && estado.turno) || {};
  const feitas   = asArray(estado.log)
    .filter(e => e.tipo === "ronda" && e.id === rotina.id && e.status === "ok").length;
  const total    = rotina.intervaloMin
    ? Math.max(1, Math.ceil(calcShiftDurMin(t.inicio, t.fim) / rotina.intervaloMin)) : 1;
  const isCrit   = rotina.criticidade === "critico" || rotina.criticidade === "alto";
  const intervStr = rotina.intervaloMin < 60
    ? rotina.intervaloMin + " min"
    : Math.round(rotina.intervaloMin / 60 * 10) / 10 + "h";

  const critEl = $("card-alerta-crit");
  critEl.textContent = isCrit ? "Criticidade alta" : "Criticidade média";
  critEl.className   = `card-alerta-crit ${isCrit ? "crit-badge-alto" : "crit-badge-medio"}`;

  $("card-alerta-nome").textContent  = rotina.nome;
  $("card-alerta-hora").textContent  = rotina.ultimaVez || "—";
  $("card-alerta-ronda").textContent = `${feitas} de ${total}`;
  $("card-alerta-tempo").textContent = intervStr;

  $("card-btn-ok").onclick       = async () => { fecharCardAlerta(); await marcar(rotina.id, "ok"); };
  $("card-btn-problema").onclick  = () => { fecharCardAlerta(); problema(rotina.id); };

  // Adiar: mostra formulário inline
  $("card-btn-adiar").onclick = () => {
    $("card-acoes-principal").classList.add("hidden");
    $("card-adiar-form").classList.remove("hidden");
    $("card-adiar-motivo").value = "";
    $("card-adiar-motivo").focus();
  };
  $("card-adiar-cancelar").onclick = () => {
    $("card-adiar-form").classList.add("hidden");
    $("card-acoes-principal").classList.remove("hidden");
  };
  $("card-adiar-confirmar").onclick = async () => {
    const motivo = ($("card-adiar-motivo").value || "").trim();
    _cardSnooze[rotina.id] = Date.now() + 15 * 60000;
    fecharCardAlerta();
    await api("/api/evento", "POST", {
      tipo:       "adiamento",
      id:         rotina.id,
      adiMinutos: 15,
      motivo:     motivo || "Sem motivo informado"
    });
    carregar();
  };

  $("card-alerta").classList.remove("hidden");
}

function fecharCardAlerta() {
  $("card-alerta").classList.add("hidden");
  $("card-adiar-form").classList.add("hidden");
  $("card-acoes-principal").classList.remove("hidden");
  _cardAlertaRotinaId = null;
}

function pedirPermissaoNotificacao() {
  if (!("Notification" in window)) return;

  const prompt = $("notif-prompt");
  if (!prompt) return;

  if (Notification.permission === "granted") {
    prompt.classList.add("hidden");
    return;
  }

  // mostra o prompt para o usuário clicar (exige gesto)
  if (Notification.permission === "default") {
    prompt.classList.remove("hidden");
  }

  if (Notification.permission === "denied") {
    prompt.classList.remove("hidden");
    prompt.innerHTML = `🔕 Notificações bloqueadas. Clique no 🔒 da barra de endereço e permita notificações para este site.
      <button id="btn-fechar-notif-prompt" class="btn-x" style="font-size:14px;margin-left:auto">×</button>`;
    const btn = $("btn-fechar-notif-prompt");
    if (btn) btn.onclick = () => prompt.classList.add("hidden");
    return;
  }

  const btnAtivar = $("btn-ativar-notif");
  if (btnAtivar) {
    btnAtivar.onclick = async () => {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        prompt.classList.add("hidden");
        new Notification("✓ Plantão CCM", { body: "Notificações ativadas! Você será avisado de rotinas pendentes.", tag: "plantao-ccm-teste" });
      } else {
        prompt.innerHTML = `🔕 Permissão negada. Clique no 🔒 da barra de endereço para permitir.
          <button class="btn-x" style="font-size:14px;margin-left:auto" onclick="this.parentElement.classList.add('hidden')">×</button>`;
      }
    };
  }

  const btnFechar = $("btn-fechar-notif-prompt");
  if (btnFechar) btnFechar.onclick = () => prompt.classList.add("hidden");
}

function dispararNotificacaoOS(rotina, nivel) {
  if (!("Notification" in window)) return;
  if (Notification.permission !== "granted") return;
  if (document.visibilityState === "visible") return; // aba em foco — card já aparece

  const agora    = Date.now();
  const intervMs = nivel >= 3 ? 3 * 60000 : 999 * 60000; // nível 3: repete a cada 3 min; nível 2: só 1x
  if (agora - _alertLastNotifAt < intervMs) return;

  _alertLastNotifAt = agora;

  const prefixo = nivel >= 3 ? "🔴 CRÍTICO" : "⚠ Rotina pendente";
  const notif   = new Notification(`${prefixo} — ${rotina.nome}`, {
    body:    nivel >= 3
      ? `Mais de 10 min sem verificação · clique para agir`
      : `${rotina.nome} aguardando verificação · clique para abrir`,
    icon:    "/favicon.ico",
    tag:     "plantao-ccm-alerta",   // sobrepõe notificação anterior do mesmo app
    renotify: nivel >= 3             // faz barulho mesmo que seja a mesma tag
  });

  notif.onclick = () => {
    window.focus();
    notif.close();
  };
}

function iniciarTituloPiscando(nomeRotina, nivel) {
  if (_tituloInterval) return; // já piscando — não recria
  const prefixo = nivel >= 3 ? "🔴" : "⚠";
  const alerta  = `${prefixo} ${nomeRotina.toUpperCase()}!`;
  let   vez     = false;
  _tituloInterval = setInterval(() => {
    document.title = vez ? alerta : "Plantão CCM";
    vez = !vez;
  }, 900);
}

function pararTituloPiscando() {
  if (!_tituloInterval) return;
  clearInterval(_tituloInterval);
  _tituloInterval = null;
  document.title  = "Plantão CCM";
}

function atualizarBordaAlerta(nivel) {
  document.body.classList.remove("alerta-borda-2", "alerta-borda-3");
  if (nivel >= 3) document.body.classList.add("alerta-borda-3");
  else if (nivel >= 2) document.body.classList.add("alerta-borda-2");
}

function verificarAlertas() {
  const pend  = asArray(estado.rotinas).filter(r => r.pendente);
  const agora = Date.now();

  // remove rotinas que saíram de pendente
  for (const id of Object.keys(_alertFirstSeen)) {
    if (!pend.find(r => r.id === id)) delete _alertFirstSeen[id];
  }

  if (pend.length === 0) {
    _alertLevel = 0;
    pararTituloPiscando();
    atualizarBordaAlerta(0);
    fecharCardAlerta();
    esconderBannerAlerta();
    return;
  }

  // registra firstSeen para novas rotinas pendentes
  // usa o atraso real (ultimaVez + intervalo) para não perder tempo já decorrido
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  pend.forEach(r => {
    if (_alertFirstSeen[r.id]) return;
    if (r.ultimaVez && r.intervaloMin) {
      const [h, m]    = r.ultimaVez.split(":").map(Number);
      const elapsed   = (nowMin - (h * 60 + m) + 1440) % 1440;
      const overdueMs = Math.max(0, elapsed - r.intervaloMin - GRACE_MIN) * 60000;
      _alertFirstSeen[r.id] = agora - overdueMs; // retroage o firstSeen, descontando tolerância
    } else {
      _alertFirstSeen[r.id] = agora;
    }
  });

  // calcula nível máximo — por rotina individualmente
  let maxNivel = 0;
  pend.forEach(r => {
    const mins   = (agora - (_alertFirstSeen[r.id] || agora)) / 60000;
    const isCrit = r.criticidade === "critico" || r.criticidade === "alto";
    if      (mins >= 10 && isCrit) maxNivel = Math.max(maxNivel, 3);
    else if (mins >= 5)            maxNivel = Math.max(maxNivel, 2);
    else                           maxNivel = Math.max(maxNivel, 1);
  });

  // som: toca quando sobe de nível, ou repete a cada 2 min no nível 3
  const subiu   = maxNivel > _alertLevel;
  const repete3 = maxNivel >= 3 && (agora - _alertLastSoundAt) > 120000;
  if (subiu || repete3) {
    tocarAlerta(maxNivel);
    _alertLastSoundAt = agora;
  }
  _alertLevel = maxNivel;

  // rotina mais urgente (a que ficou pendente há mais tempo)
  const maisUrgente = pend.reduce((a, b) =>
    (_alertFirstSeen[a.id] || 0) < (_alertFirstSeen[b.id] || 0) ? a : b
  );

  // título da aba + borda: ativam a partir do nível 2
  if (maxNivel >= 2) {
    iniciarTituloPiscando(maisUrgente.nome, maxNivel);
    atualizarBordaAlerta(maxNivel);
  } else {
    pararTituloPiscando();
    atualizarBordaAlerta(0);
  }

  // verifica e registra rondas perdidas (assíncrono)
  verificarRondasPerdidas(pend);

  // soneca: esconde banner se ainda não expirou E o conjunto de pendentes não mudou
  const pendKey = pend.map(r => r.id).sort().join(",");
  if (_alertSnoozeKey !== pendKey) {
    // novo conjunto de pendentes — invalida soneca de nível 1
    if (_alertSnoozeLevel <= 1) { _alertSnoozeUntil = 0; _alertSnoozeKey = pendKey; }
    else                        { _alertSnoozeKey = pendKey; }
  }
  if (agora < _alertSnoozeUntil && maxNivel <= _alertSnoozeLevel) {
    esconderBannerAlerta();
    return;
  }

  mostrarBannerAlerta(pend, maxNivel);

  // card de ação: aparece automaticamente no nível 2+
  if (maxNivel >= 2) abrirCardAlerta(maisUrgente);

  // notificação nativa do Edge (quando aba não está em foco)
  if (maxNivel >= 2) dispararNotificacaoOS(maisUrgente, maxNivel);
}

async function verificarRondasPerdidas(pend) {
  const agora  = new Date();
  const nowMin = agora.getHours() * 60 + agora.getMinutes();
  const t      = (estado && estado.turno) || {};
  const dataKey = (t.data || agora.toDateString()).toString();

  for (const r of pend) {
    if (!r.intervaloMin) continue;
    let elapsed;
    if (r.ultimaVez) {
      const [h, m] = r.ultimaVez.split(":").map(Number);
      elapsed = (nowMin - (h * 60 + m) + 1440) % 1440;
    } else {
      // Bug 4: usa hora de assunção para o elapsed da primeira verificação
      if (t.assuncaoIso) {
        const ass    = new Date(t.assuncaoIso);
        const assMin = ass.getHours() * 60 + ass.getMinutes();
        elapsed = (nowMin - assMin + 1440) % 1440;
      } else {
        if (!t.inicio) continue;
        const [hi, mi] = t.inicio.split(":").map(Number);
        elapsed = (nowMin - (hi * 60 + mi) + 1440) % 1440;
      }
    }
    // ronda perdida: passou 2× o intervalo sem nenhuma marcação
    if (elapsed >= r.intervaloMin * 2) {
      const key = `${r.id}_${dataKey}`;
      if (!_rondasPerdidasReg.has(key)) {
        _rondasPerdidasReg.add(key);
        try {
          await api("/api/evento", "POST", {
            tipo:      "ronda_perdida",
            id:        r.id,
            atrasoMin: Math.round(elapsed - r.intervaloMin)
          });
        } catch (_) {}
      }
    }
  }
}

function tocarAlerta(nivel) {
  try {
    const ctx  = new (window.AudioContext || window.webkitAudioContext)();
    const freq = nivel >= 3 ? 880 : nivel === 2 ? 660 : 440;
    for (let i = 0; i < nivel; i++) {
      const osc = ctx.createOscillator();
      const g   = ctx.createGain();
      osc.connect(g); g.connect(ctx.destination);
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.3, ctx.currentTime + i * 0.4);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.4 + 0.3);
      osc.start(ctx.currentTime + i * 0.4);
      osc.stop(ctx.currentTime  + i * 0.4 + 0.3);
    }
  } catch (_) {}
}

function mostrarBannerAlerta(pend, nivel) {
  const banner = $("alerta-banner");
  if (!banner) return;

  const criticas = pend.filter(r => r.criticidade === "critico" || r.criticidade === "alto");
  const nomes    = pend.slice(0, 3).map(r => r.nome).join(" · ") + (pend.length > 3 ? " ···" : "");

  let cls, titulo, btn;
  if (nivel >= 3) {
    cls    = "banner-critico";
    titulo = `${criticas.length} rotina(s) CRÍTICA(S) sem verificação`;
    btn    = ""; // nível crítico — não dispensável
  } else if (nivel === 2) {
    cls    = "banner-escalado";
    titulo = `${pend.length} rotina(s) pendente(s) há mais de 5 min`;
    btn    = `<button class="btn btn-sm" onclick="snoozeAlerta(2,5)">Soneca 5min</button>`;
  } else {
    cls    = "banner-normal";
    titulo = `${pend.length} rotina(s) pendente(s)`;
    btn    = `<button class="btn btn-sm" onclick="dispensarAlerta()">OK</button>`;
  }

  banner.className = `alerta-banner ${cls}`;
  banner.innerHTML = `
    <div>
      <strong>${titulo}</strong>
      <div class="banner-nomes">${nomes}</div>
    </div>
    ${btn}`;
  banner.classList.remove("hidden");
}

function snoozeAlerta(nivel, minutos) {
  _alertSnoozeUntil = Date.now() + minutos * 60000;
  _alertSnoozeLevel = nivel;
  _alertSnoozeKey   = asArray(estado && estado.rotinas)
    .filter(r => r.pendente).map(r => r.id).sort().join(",");
  esconderBannerAlerta();
}

function dispensarAlerta() {
  // nível 1: some até que o conjunto de pendentes mude
  snoozeAlerta(1, 120); // 2h — efetivamente permanente até novo item entrar
}

function esconderBannerAlerta() {
  const b = $("alerta-banner");
  if (b) b.classList.add("hidden");
}

// ── Ações de rotina ───────────────────────────────────────────────────────────
function verificarDeNovo(id) {
  const nome = nomeRotina(id);
  abrirModal(null, `
    <div class="prob-header">
      <span class="prob-header-icon" style="font-size:18px">🔍</span>
      <div class="prob-header-texto">
        <span class="prob-header-label">VERIFICAÇÃO PROATIVA</span>
        <span class="prob-header-nome">${nome}</span>
      </div>
      <button class="btn-x" style="margin-left:auto" onclick="fecharModal()">×</button>
    </div>
    <p class="muted small" style="margin:14px 0 16px">Registre o resultado desta verificação.</p>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
      <button class="btn-verif-ok"  onclick="fecharModal();marcar('${id}','ok')">✓ Tudo OK</button>
      <button class="btn-verif-prob" onclick="fecharModal();problema('${id}')">⚠ Problema</button>
    </div>`);
}

async function marcar(id, status) {
  await api("/api/evento", "POST", { tipo: "ronda", id, status, obs: "" });
  carregar();
}

const _catDeRotina = {
  saf: "SAF", mdw: "MDW",
  telecom: "Telecom", alarme_telecom: "Telecom",
  pn_bodoco: "PN", pn_trem: "PN",
  wayside: "Outros", zbx_wayside: "Outros"
};
function catDeRotina(id) { return _catDeRotina[id] || "Outros"; }

let _probSeveridade = "problema";

const _motivoChips = [
  "Falha de comunicação", "Falha link",
  "Falha", "Leitura zerada",
  "Leitura parcial", "Outro"
];

function problema(id) {
  _probSeveridade = "problema";
  const rotina  = asArray(estado && estado.rotinas).find(r => r.id === id) || {};
  const nome    = nomeRotina(id);
  const cat     = catDeRotina(id);
  const crit    = rotina.criticidade || "medio";
  const cats    = ["SAF","MDW","DTQ","DDC","Telecom","PN","Falha","Falha Chave","Outros"];
  const catOpts = cats.map(c => `<option value="${c}"${c === cat ? " selected" : ""}>${c}</option>`).join("");

  abrirModal(null, `
    <div class="prob-header">
      <span class="prob-header-icon">⚠</span>
      <div class="prob-header-texto">
        <span class="prob-header-label">RELATAR PROBLEMA</span>
        <span class="prob-header-nome">${nome}</span>
      </div>
      <button class="btn-x" style="margin-left:auto" onclick="fecharModal()">×</button>
    </div>

    <label class="form-label" style="margin-top:14px">Severidade</label>
    <div class="prob-sev-row" id="prob-sev-row">
      <button class="prob-sev-btn prob-sev-obs" data-sev="observacao" onclick="setSeveridade('observacao')">● Observação</button>
      <button class="prob-sev-btn prob-sev-prob prob-sev-ativo" data-sev="problema" onclick="setSeveridade('problema')">● Problema</button>
      <button class="prob-sev-btn prob-sev-crit" data-sev="critico" onclick="setSeveridade('critico')">● Crítico</button>
    </div>

    <label class="form-label" style="margin-top:12px">Motivo</label>
    <div class="prob-motivos">
      ${_motivoChips.map(m =>
        `<button class="prob-chip" onclick="selecionarMotivo(this,'${m}')">${m}</button>`
      ).join("")}
    </div>

    <label class="form-label" style="margin-top:12px">Descrição <span class="muted small">(opcional)</span></label>
    <textarea id="obs-txt" rows="3" placeholder="Detalhe o ocorrido, identificação do equipamento, etc."></textarea>

    <div class="prob-acio-card" style="margin-top:12px">
      <label class="prob-acio-toggle" style="cursor:pointer">
        <input type="checkbox" id="obs-acomp" checked style="width:auto;margin:0" onchange="toggleAcioFields()" />
        <span>Abrir item de acompanhamento</span>
      </label>
      <div id="acio-fields">
        <div class="prob-acio-grid">
          <div>
            <label class="form-label">Categoria</label>
            <select id="obs-cat">${catOpts}</select>
          </div>
          <div>
            <label class="form-label">Criticidade</label>
            <select id="obs-crit">
              <option value="critico"${crit === "critico" ? " selected" : ""}>Crítico</option>
              <option value="medio"${crit === "medio"    ? " selected" : ""}>Médio</option>
              <option value="leve"${crit === "leve"      ? " selected" : ""}>Leve</option>
            </select>
          </div>
        </div>
        <label class="form-label">Descrição do acionamento</label>
        <input id="obs-desc-acio" value="${nome}" placeholder="Descrição" />
      </div>
    </div>

    <div class="modal-acao-row" style="margin-top:16px">
      <button class="btn" onclick="fecharModal()">Cancelar</button>
      <button class="btn btn-prob-enviar" onclick="enviarProblema('${id}')">↗ Enviar relato</button>
    </div>`);
}

function setSeveridade(sev) {
  _probSeveridade = sev;
  document.querySelectorAll(".prob-sev-btn").forEach(btn => {
    btn.classList.toggle("prob-sev-ativo", btn.dataset.sev === sev);
  });
  const critSel = $("obs-crit");
  if (critSel && sev === "critico") critSel.value = "critico";
}

function selecionarMotivo(btn, motivo) {
  document.querySelectorAll(".prob-chip").forEach(c => c.classList.remove("active"));
  btn.classList.add("active");
  const txt = $("obs-txt");
  if (txt && motivo !== "Outro motivo") { txt.value = motivo; }
  else if (txt) txt.focus();
}

function toggleAcioFields() {
  const fields = $("acio-fields");
  if (fields) fields.classList.toggle("hidden", !$("obs-acomp")?.checked);
}

async function enviarProblema(id) {
  const obs    = ($("obs-txt").value || "").trim();
  const rotina = asArray(estado && estado.rotinas).find(r => r.id === id) || {};
  const isObs  = _probSeveridade === "observacao";

  const motivoSel = document.querySelector(".prob-chip.active")?.textContent?.trim() || "";
  await api("/api/evento", "POST", {
    tipo:   "ronda", id,
    status: isObs ? "ok" : "problema",
    obs:    obs    || undefined,
    motivo: (!isObs && motivoSel) ? motivoSel : undefined
  });

  if (!isObs) {
    const acomp = $("obs-acomp");
    if (acomp && acomp.checked) {
      const descAcio = ($("obs-desc-acio")?.value || nomeRotina(id)).trim();
      const cat      = $("obs-cat")?.value  || catDeRotina(id);
      const crit     = $("obs-crit")?.value || (_probSeveridade === "critico" ? "critico" : rotina.criticidade || "medio");
      await api("/api/evento", "POST", {
        tipo: "acionamento",
        desc: descAcio + (obs ? " — " + obs : ""),
        linha: "", categoria: cat, criticidade: crit
      });
    }
  }

  fecharModal(); carregar();
}

async function todasOk() {
  const pend = asArray(estado.rotinas).filter(r => r.pendente);
  for (const r of pend) await api("/api/evento", "POST", { tipo: "ronda", id: r.id, status: "ok", obs: "" });
  carregar();
}

// ── Anotar informativo (modal unificado) ──────────────────────────────────────
let _modalTipo = "informativo";

function novoInformativo() {
  _modalTipo = "informativo";
  abrirModal("Novo informativo", _corpoAnotar());
}

function setTipoModal(tipo) {
  _modalTipo = tipo;
  const labels = { informativo: "Novo informativo", acionamento: "Novo acionamento" };
  $("modal-titulo").textContent = labels[tipo] || tipo;
  $("modal-corpo").innerHTML = _corpoAnotar();
}

function _corpoAnotar() {
  const isAcio = _modalTipo === "acionamento";
  const repVal = 1;

  const repSec = `
    <div class="repasse-modal-card">
      <div class="repasse-modal-header">
        <span>🔄 Repassar nas próximas passagens</span>
        <span id="rep-badge" class="badge">${repVal === 0 ? "não repassar" : "1 turno"}</span>
      </div>
      <div id="rep-sub" class="muted small repasse-modal-sub">
        ${repVal === 0 ? "Não será repassado para os próximos turnos." : "Aparece na próxima 1 passagem, depois some sozinho."}
      </div>
      <input type="range" id="an-rep" min="0" max="6" value="${repVal}"
             class="rep-range" oninput="atualizarRepasse(this.value)" />
    </div>`;

  const acioSec = isAcio ? `
    <label class="form-label">Linha / trecho</label>
    <input id="an-linha" placeholder="Ex: Linha 7 · km 42" />
    <label class="form-label">Categoria</label>
    <select id="an-cat">
      <option value="">— opcional —</option>
      <option>SAF</option><option>MDW</option><option>DTQ</option>
      <option>DDC</option><option>Telecom</option><option>PN</option>
      <option>Falha</option><option>Falha Chave</option><option>Outros</option>
    </select>
    <label class="form-label">Criticidade</label>
    <select id="an-crit">
      <option value="critico">Crítico</option>
      <option value="medio" selected>Médio</option>
      <option value="leve">Leve</option>
    </select>` : "";

  const btnLabels = { anotacao: "Salvar anotação", informativo: "Salvar informativo", acionamento: "Registrar acionamento" };
  const onSave    = isAcio ? "enviarAcionamentoNovo()" : "enviarInformativoNovo()";

  return `
    <div class="modal-tipo-tabs">
      <button class="tipo-tab${_modalTipo === "informativo" ? " active" : ""}" onclick="setTipoModal('informativo')">Informativo</button>
      <button class="tipo-tab${_modalTipo === "acionamento" ? " active" : ""}" onclick="setTipoModal('acionamento')">Acionamento</button>
    </div>
    <label class="form-label">Título curto</label>
    <input id="an-titulo" placeholder="Resumo em uma linha" />
    <label class="form-label">Descrição</label>
    <textarea id="an-desc" rows="4" placeholder="Detalhes, contatos, procedimentos..."></textarea>
    ${acioSec}
    ${!isAcio ? repSec : `<input type="hidden" id="an-rep" value="0" />`}
    <div class="modal-acao-row">
      <button class="btn" onclick="fecharModal()">Cancelar</button>
      <button class="btn btn-primary" onclick="${onSave}">${btnLabels[_modalTipo]}</button>
    </div>`;
}

function atualizarRepasse(val) {
  const n = parseInt(val) || 0;
  const badge = $("rep-badge");
  const sub   = $("rep-sub");
  if (badge) badge.textContent = n === 0 ? "não repassar" : `${n} turno${n !== 1 ? "s" : ""}`;
  if (sub)   sub.textContent   = n === 0
    ? "Não será repassado para os próximos turnos."
    : `Aparece ${n === 1 ? "na próxima" : "nas próximas"} ${n} passagem${n !== 1 ? "s" : ""}, depois some sozinho.`;
}

async function enviarInformativoNovo() {
  const titulo   = ($("an-titulo") ? $("an-titulo").value : "").trim();
  const descBody = ($("an-desc")   ? $("an-desc").value   : "").trim();
  const desc     = titulo && descBody ? `${titulo}\n${descBody}` : (titulo || descBody);
  if (!desc) { fecharModal(); return; }
  const repassarN = parseInt($("an-rep") ? $("an-rep").value : "0") || 0;
  await api("/api/evento", "POST", {
    tipo: "informativo", desc,
    repasse:     repassarN > 0,
    repassarN:   repassarN > 0 ? repassarN : 0,
    tipoRepasse: repassarN > 0 ? "informativo" : undefined
  });
  fecharModal(); carregar();
}

async function enviarAcionamentoNovo() {
  const titulo   = ($("an-titulo") ? $("an-titulo").value : "").trim();
  const descBody = ($("an-desc")   ? $("an-desc").value   : "").trim();
  const desc     = titulo && descBody ? `${titulo}: ${descBody}` : (titulo || descBody);
  await api("/api/evento", "POST", {
    tipo:        "acionamento",
    linha:       ($("an-linha") ? $("an-linha").value : "").trim(),
    desc,
    categoria:   ($("an-cat")  ? $("an-cat").value  : "").trim() || null,
    criticidade: ($("an-crit") ? $("an-crit").value : "medio")
  });
  fecharModal(); carregar();
}

// compatibilidade com chamadas antigas
async function enviarInformativo() { await enviarInformativoNovo(); }

// ── Acionamento ───────────────────────────────────────────────────────────────
function acionamento() {
  _modalTipo = "acionamento";
  abrirModal("Novo acionamento", _corpoAnotar());
}

// compatibilidade com chamadas antigas
async function enviarAcionamento() { await enviarAcionamentoNovo(); }

// ── Verificar um por um ───────────────────────────────────────────────────────
let _verificarIdx = 0;

function verificarUmPorUm() {
  _verificarIdx = 0;
  _abrirVerificacao();
}

function _abrirVerificacao() {
  const pend = asArray(estado.rotinas).filter(r => r.pendente);
  if (_verificarIdx >= pend.length) { fecharModal(); return; }
  const r  = pend[_verificarIdx];
  const total = pend.length;
  const atual = _verificarIdx + 1;
  abrirModal("Verificar rotina", `
    <div class="verif-progress">${atual} de ${total}</div>
    <div class="verif-nome">${r.nome}</div>
    ${r.ultimaVez ? `<div class="muted small" style="text-align:center">Última vez: ${r.ultimaVez}</div>` : ""}
    <div class="row" style="gap:8px;margin-top:16px">
      <button class="btn btn-primary" style="flex:1" onclick="confirmarVerif('${r.id}','ok')">✓ OK</button>
      <button class="btn" style="flex:1;border-color:var(--ca-tx);color:var(--ca-tx)"
              onclick="fecharModal();problema('${r.id}')">⚠ Problema</button>
    </div>
    ${total > 1 ? `<button class="btn" style="width:100%;margin-top:8px" onclick="pularVerif()">Pular →</button>` : ""}
  `);
}

async function confirmarVerif(id, status) {
  await api("/api/evento", "POST", { tipo: "ronda", id, status, obs: "" });
  await carregar();
  _verificarIdx++;
  _abrirVerificacao();
}

function pularVerif() {
  _verificarIdx++;
  _abrirVerificacao();
}

function atualizarAcionamento(itemId) {
  const it = asArray(estado.itens).find(i => i.itemId === itemId);
  if (!it) return;
  const cats    = ["SAF","MDW","DTQ","DDC","Telecom","PN","Falha","Falha Chave","Outros"];
  const catOpts = `<option value="">—</option>` + cats.map(c =>
    `<option value="${c}"${it.categoria === c ? " selected" : ""}>${c}</option>`
  ).join("");
  abrirModal("Atualizar acionamento", `
    <input id="ed-linha" value="${it.linha || ""}" placeholder="Linha / trecho" />
    <input id="ed-desc"  value="${it.desc  || ""}" placeholder="Descrição" />
    <select id="ed-cat">${catOpts}</select>
    <select id="ed-crit">
      <option value="critico"${it.criticidade === "critico" ? " selected" : ""}>Crítico</option>
      <option value="medio"${it.criticidade   === "medio"   ? " selected" : ""}>Médio</option>
      <option value="leve"${it.criticidade    === "leve"    ? " selected" : ""}>Leve</option>
    </select>
    <textarea id="ed-nota" rows="3" placeholder="Nota de atualização (opcional)"></textarea>
    <div class="row">
      <button class="btn btn-primary" onclick="enviarAtualizacao('${itemId}')">Salvar</button>
    </div>`);
}

async function enviarAtualizacao(itemId) {
  const nota = ($("ed-nota").value || "").trim();
  await api("/api/evento", "POST", {
    tipo:        "atualizar_acionamento", itemId,
    linha:       ($("ed-linha").value || "").trim(),
    desc:        ($("ed-desc").value  || "").trim(),
    categoria:   ($("ed-cat").value   || "").trim() || null,
    criticidade: $("ed-crit").value,
    nota:        nota || null
  });
  fecharModal(); carregar();
}

function encerrar(itemId) {
  const it = asArray(estado && estado.itens).find(i => i.itemId === itemId);
  if (!it) return;
  abrirModal(null, `
    <div class="prob-header">
      <span class="prob-header-icon" style="font-size:18px;color:#22c55e">✓</span>
      <div class="prob-header-texto">
        <span class="prob-header-label">ENCERRAR ACIONAMENTO</span>
        <span class="prob-header-nome">${it.desc || it.linha || "—"}</span>
      </div>
      <button class="btn-x" style="margin-left:auto" onclick="fecharModal()">×</button>
    </div>
    <label class="form-label" style="margin-top:14px">Observação final <span class="muted small">(opcional)</span></label>
    <textarea id="enc-obs" rows="3" placeholder="Como foi resolvido? Status final do ocorrido..."></textarea>
    <div class="modal-acao-row" style="margin-top:14px">
      <button class="btn" onclick="fecharModal()">Cancelar</button>
      <button class="btn btn-primary" onclick="confirmarEncerrar('${itemId}')">✓ Encerrar</button>
    </div>`);
  setTimeout(() => $("enc-obs")?.focus(), 100);
}

async function confirmarEncerrar(itemId) {
  const obs = ($("enc-obs")?.value || "").trim();
  await api("/api/encerrar-item", "POST", { itemId, obs });
  fecharModal(); carregar();
}

// ── Passagem ──────────────────────────────────────────────────────────────────
let _abaPassagem = "completa";

async function verPassagem() {
  await api("/api/handoff", "POST", {});   // salva automaticamente ao abrir
  abrirPassagemVisual();
  carregar();
}

function _renderPassagemModal() {
  abrirModal("Passagem do turno", `
    <div class="modal-tipo-tabs" style="margin-bottom:10px">
      <button class="tipo-tab${_abaPassagem === "completa" ? " active" : ""}"
              onclick="switchPassagemTab('completa')">📄 Completa</button>
      <button class="tipo-tab${_abaPassagem === "resumo"   ? " active" : ""}"
              onclick="switchPassagemTab('resumo')">💬 WhatsApp / Email</button>
    </div>
    <pre class="passagem" id="passagem-txt">${
      (_abaPassagem === "resumo"
        ? (window._resumoPassagem || "⏳ Carregando...")
        : window._passagem
      ).replace(/</g, "&lt;")
    }</pre>
    <div class="row">
      <button class="btn" onclick="copiarPassagem()">Copiar</button>
      <button class="btn btn-primary" onclick="abrirPassagemVisual()">📋 Visual / Imprimir</button>
    </div>`);
}

async function switchPassagemTab(tab) {
  _abaPassagem = tab;
  if (tab === "resumo" && !window._resumoPassagem) {
    try {
      const r = await api("/api/resumo-passagem", "GET");
      window._resumoPassagem = r.texto || "(sem conteúdo)";
    } catch (_) {
      window._resumoPassagem = "Erro ao gerar resumo. Reinicie o servidor.";
    }
  }
  _renderPassagemModal();
}

function copiarPassagem() {
  const txt = _abaPassagem === "resumo" ? (window._resumoPassagem || "") : (window._passagem || "");
  navigator.clipboard.writeText(txt);
}
function copiar() { copiarPassagem(); }

// ── Passagem Visual HTML (abre em nova aba, imprimível) ───────────────────────
function abrirPassagemVisual() {
  const html = gerarPassagemHtmlDoc();
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  window.open(URL.createObjectURL(blob), "_blank");
}

function gerarPassagemHtmlDoc() {
  const t      = (estado && estado.turno) || {};
  const log    = asArray(estado && estado.log);
  const rots   = asArray(estado && estado.rotinas);
  const itens  = asArray(estado && estado.itens);
  const excls  = asArray(estado && estado.exclusivos);
  const reps   = asArray(estado && estado.repasses);
  const agora  = new Date().toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
  const dataFmt = t.data ? new Date(t.data + "T12:00:00").toLocaleDateString("pt-BR") : "—";

  const esc = s => (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // ── template de seção ──
  function secao(titulo, corpo, cor) {
    return `<div class="sec">
      <div class="sec-head" style="${cor ? "background:" + cor : ""}">
        <span class="sec-titulo">${titulo}</span>
        <button class="btn-copia" onclick="copiarSec(this)" title="Copiar conteúdo desta seção">📋 Copiar</button>
      </div>
      <div class="sec-body">` + (corpo || `<span class="vazio">Sem registros neste turno.</span>`) + `</div>
    </div>`;
  }

  // ── seção por sistema (rondas + acionamentos da categoria) ──
  function secRotina(titulo, ids, cat, cor) {
    const rondas = log.filter(e => e.tipo === "ronda" && ids.includes(e.id));
    const ultima  = [...rondas].reverse()[0];
    const probs   = rondas.filter(r => r.status !== "ok");
    const acs     = itens.filter(i => i.categoria === cat);
    let corpo = "";

    if (!ultima) {
      corpo += `<span class="vazio">⚠ Nenhuma verificação realizada neste turno.</span>`;
    } else {
      const ok = ultima.status === "ok";
      corpo += `<p><strong>Última verificação:</strong> <span class="hora">${hhmm(ultima.ts)}</span>
        <span class="${ok ? "tag-ok" : "tag-err"}">${ok ? "✓ OK" : "✕ PROBLEMA"}</span></p>`;
      corpo += `<p><strong>Verificações no turno:</strong> ${rondas.filter(r => r.status === "ok").length} OK`;
      if (probs.length > 0) corpo += ` · <span class="red">${probs.length} com problema</span>`;
      corpo += `</p>`;
    }

    if (probs.length > 0) {
      corpo += `<div class="subtit">⚠ Ocorrências</div>`;
      probs.forEach(r => {
        const mot = r.motivo ? ` [${esc(r.motivo)}]` : "";
        const ob  = r.obs    ? `: ${esc(r.obs)}`     : "";
        const at  = r.emAtraso ? ` <span class="warn">+${r.atrasoMin}min</span>` : "";
        corpo += `<div class="linha prob"><span class="hora">${hhmm(r.ts)}</span>✕ PROBLEMA${mot}${ob}${at}</div>`;
      });
    }

    if (acs.length > 0) {
      corpo += `<div class="subtit">Acionamentos</div>`;
      acs.forEach(a => {
        const ab = !a.encerrado;
        const nota = a.notas && a.notas.length > 0 ? a.notas[a.notas.length - 1].nota : null;
        corpo += `<div class="acio ${ab ? "acio-ab" : "acio-enc"}">
          <div class="acio-head">
            <span class="${ab ? "tag-ab" : "tag-enc"}">${ab ? "⚡ ABERTO" : "✓ ENC"}</span>
            <span class="hora ml">${hhmm(a.ts)}</span>
          </div>
          <div class="acio-desc">${esc(a.desc || "—")}</div>
          ${nota ? `<div class="acio-nota">↳ ${esc(nota)}</div>` : ""}
        </div>`;
      });
    }
    return secao(titulo, corpo, cor);
  }

  // ── acionamentos gerais ──
  const abertos    = itens.filter(i => !i.encerrado);
  const encerrados = itens.filter(i =>  i.encerrado);
  let acioCorpo = "";
  if (itens.length === 0) {
    acioCorpo = `<span class="vazio">Nenhum acionamento registrado neste turno.</span>`;
  } else {
    if (abertos.length > 0) {
      acioCorpo += `<div class="subtit">⚡ Em aberto (${abertos.length})</div>`;
      abertos.forEach(a => {
        const notas = (a.notas || []).map(n =>
          `<div class="acio-nota">↳ <span class="hora">${hhmm(n.ts)}</span> ${esc(n.nota)}</div>`).join("");
        acioCorpo += `<div class="acio acio-ab">
          <div class="acio-head">
            <span class="tag-ab">⚡ ABERTO</span>
            ${a.categoria ? `<span class="cat">${esc(a.categoria)}</span>` : ""}
            ${a.linha     ? `<span class="cat">${esc(a.linha)}</span>`     : ""}
            <span class="hora ml">${hhmm(a.ts)}</span>
          </div>
          <div class="acio-desc">${esc(a.desc || "—")}</div>
          ${notas}
        </div>`;
      });
    }
    if (encerrados.length > 0) {
      acioCorpo += `<div class="subtit mt">✓ Encerrados (${encerrados.length})</div>`;
      encerrados.forEach(a => {
        const nota = a.notas && a.notas.length > 0 ? a.notas[a.notas.length - 1].nota : null;
        acioCorpo += `<div class="acio acio-enc">
          <div class="acio-head">
            <span class="tag-enc">✓ ENC</span>
            ${a.categoria ? `<span class="cat">${esc(a.categoria)}</span>` : ""}
            <span class="hora ml">${hhmm(a.ts)}</span>
          </div>
          <div class="acio-desc">${esc(a.desc || "—")}</div>
          ${nota ? `<div class="acio-nota">↳ ${esc(nota)}</div>` : ""}
        </div>`;
      });
    }
  }

  // ── informativos e pendências ──
  const infTurno = log.filter(e => e.tipo === "informativo" && e.repasse === true);
  let infCorpo = "";
  if (infTurno.length + reps.length === 0) {
    infCorpo = `<span class="vazio">Nenhum informativo ou pendência para repassar.</span>`;
  } else {
    infTurno.forEach(r => {
      const isPend = r.tipoRepasse === "pendencia";
      const n = r.repassarN || 1;
      infCorpo += `<div class="linha ${isPend ? "prob" : ""}">
        <span class="${isPend ? "red" : "grn"}">${isPend ? "⌛" : "ℹ️"}</span>
        <span><strong>${isPend ? "Pendência" : "Informativo"}:</strong> ${esc(r.desc || "—")}</span>
        <span class="hora ml">${n} turno${n > 1 ? "s" : ""}</span>
      </div>`;
    });
    reps.forEach(r => {
      const isPend = r.tipoRepasse === "pendencia";
      infCorpo += `<div class="linha muted-row">
        <span>${isPend ? "⌛" : "ℹ️"}</span>
        <span><em>Herdado ${r.turnoAtual}/${r.turnoTotal}:</em> ${esc(r.desc || "—")}</span>
      </div>`;
    });
  }

  // ── checklist ──
  let chkCorpo = excls.length === 0 ? "" : excls.map(e => `
    <div class="linha">
      <span class="${e.feito ? "grn" : "red"}">${e.feito ? "✓" : "✕"}</span>
      <span ${!e.feito ? `style="color:#dc2626"` : ""}>${esc(e.nome)}</span>
      ${e.prazo ? `<span class="hora ml">${e.tipoPrazo === "ate" ? "até" : "a partir de"} ${e.prazo}</span>` : ""}
    </div>`).join("");

  // ── pontos de atenção ──
  const rProbs  = log.filter(e => e.tipo === "ronda" && e.status !== "ok");
  const aAlert  = abertos.filter(a => a.criticidade === "critico" || a.escalada);
  let atCorpo = "";
  rProbs.forEach(r => {
    const rot = rots.find(x => x.id === r.id);
    const mot = r.motivo ? ` [${esc(r.motivo)}]` : "";
    const ob  = r.obs    ? `: ${esc(r.obs)}`     : "";
    atCorpo += `<div class="linha prob">⚠ <span class="hora">${hhmm(r.ts)}</span> ${esc(rot ? rot.nome : r.id)}${mot}${ob}</div>`;
  });
  aAlert.forEach(a => {
    atCorpo += `<div class="linha prob">🔴 <span class="hora">${hhmm(a.ts)}</span> [CRÍTICO] ${esc(a.desc || "—")}</div>`;
  });

  // ── css ──
  const css = `
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:"Segoe UI",system-ui,sans-serif;font-size:14px;background:#f0f2f5;color:#111827;max-width:800px;margin:0 auto;padding:24px 16px 48px}
    h1{text-align:center;color:#1e3a6e;font-size:22px;margin-bottom:4px;font-weight:700}
    .meta{text-align:center;color:#6b7280;font-size:12px;margin-bottom:22px}
    .sec{margin-bottom:14px;border-radius:8px;overflow:hidden;box-shadow:0 1px 4px rgba(0,0,0,.14)}
    .sec-head{background:#1e3a6e;color:#fff;padding:10px 16px;font-weight:700;font-size:13px;letter-spacing:.04em}
    .sec-body{background:#fff;padding:12px 16px;line-height:1.75}
    .sec-body p{margin:2px 0}
    .subtit{font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.07em;margin:10px 0 6px;border-top:1px solid #f3f4f6;padding-top:8px}
    .subtit.mt{margin-top:14px}
    .linha{display:flex;align-items:flex-start;gap:8px;padding:3px 0;border-bottom:1px solid #f3f4f6;flex-wrap:wrap;font-size:13px}
    .linha:last-child{border-bottom:none}
    .linha.prob{background:#fff7f7;border-radius:4px;padding:5px 8px;margin-bottom:4px;border-left:3px solid #ef4444;border-bottom:none}
    .linha.muted-row{color:#9ca3af;font-size:12px}
    .hora{color:#6b7280;font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}
    .ml{margin-left:auto}
    .red{color:#dc2626;font-weight:700;white-space:nowrap}
    .grn{color:#16a34a;font-weight:700;white-space:nowrap}
    .warn{color:#d97706;font-size:11px}
    .vazio{color:#9ca3af;font-style:italic}
    .tag-ok{background:#dcfce7;color:#15803d;border-radius:4px;padding:1px 7px;font-size:11px;font-weight:700;margin-left:6px}
    .tag-err{background:#fee2e2;color:#dc2626;border-radius:4px;padding:1px 7px;font-size:11px;font-weight:700;margin-left:6px}
    .tag-ab{color:#b45309;font-weight:700;font-size:11px}
    .tag-enc{color:#15803d;font-weight:700;font-size:11px}
    .cat{background:#e5e7eb;border-radius:4px;padding:1px 7px;font-size:11px;color:#374151;margin-left:4px}
    .acio{border-radius:6px;padding:8px 10px;margin-bottom:8px}
    .acio-ab{background:#fffbeb;border:1px solid #fde68a}
    .acio-enc{background:#f0fdf4;border:1px solid #bbf7d0}
    .acio-head{display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap}
    .acio-desc{font-size:13px;color:#111827}
    .acio-nota{font-size:12px;color:#6b7280;margin-top:3px;font-style:italic}
    .hidden{display:none}
    .sec-head{display:flex;align-items:center;justify-content:space-between}
    .sec-titulo{flex:1}
    .btn-copia{display:none;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.35);color:#fff;padding:3px 10px;border-radius:4px;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap;flex-shrink:0;transition:background .15s}
    .btn-copia:hover{background:rgba(255,255,255,.32)}
    .btn-copia.copiado{background:#22c55e;border-color:#22c55e}
    .modo-form .btn-copia{display:inline-flex;align-items:center;gap:4px}
    .modo-form .sec{box-shadow:0 0 0 2px #a78bfa,0 2px 8px rgba(109,40,217,.18)}
    .editando .sec-body{outline:1.5px dashed #93c5fd;border-radius:0 0 6px 6px;cursor:text}
    .editando .sec-body:focus-within{outline:2px solid #3b82f6;background:#f0f7ff}
    .modo-banner{position:fixed;top:0;left:0;right:0;text-align:center;font-size:12px;font-weight:600;padding:8px 16px;z-index:998;display:none;border-bottom:2px solid transparent}
    .modo-banner-form{background:#f5f3ff;color:#5b21b6;border-bottom-color:#c4b5fd}
    .modo-banner-edit{background:#eff6ff;color:#1e40af;border-bottom-color:#bfdbfe}
    .fab-group{position:fixed;right:18px;bottom:24px;display:flex;flex-direction:column;gap:10px;z-index:999}
    .fab-item{display:flex;align-items:center;justify-content:flex-end;gap:10px}
    .fab-tip{background:#111827;color:#fff;font-size:11px;font-weight:600;padding:5px 10px;border-radius:5px;white-space:nowrap;opacity:0;transform:translateX(4px);transition:opacity .15s,transform .15s;pointer-events:none;box-shadow:0 2px 6px rgba(0,0,0,.25)}
    .fab-item:hover .fab-tip{opacity:1;transform:translateX(0)}
    .fab{width:50px;height:50px;border-radius:50%;border:none;cursor:pointer;font-size:19px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,.28);transition:transform .15s,box-shadow .15s}
    .fab:hover{transform:scale(1.1);box-shadow:0 5px 16px rgba(0,0,0,.36)}
    .fab-print{background:#1e3a6e;color:#fff}
    .fab-print:hover{background:#2d4f9e}
    .fab-edit{background:#374151;color:#fff}
    .fab-edit.ativo{background:#1d4ed8;box-shadow:0 0 0 3px #93c5fd,0 3px 10px rgba(0,0,0,.28)}
    .fab-form{background:#6d28d9;color:#fff}
    .fab-form.ativo{background:#4c1d95;box-shadow:0 0 0 3px #c4b5fd,0 3px 10px rgba(0,0,0,.28)}
    @media print{
      body{background:#fff;padding:0;max-width:none}
      .fab-group,.modo-banner{display:none!important}
      .sec{box-shadow:none;border:1px solid #d1d5db;page-break-inside:avoid}
      .sec-head{display:block}
      .btn-copia{display:none!important}
      .sec-body{outline:none!important;background:#fff!important}
    }`;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width">
<title>Passagem de Turno CCM — ${t.nome || ""} · ${dataFmt}</title>
<style>${css}</style>
</head>
<body>
<h1>Passagem de Turno CCM</h1>
<p class="meta">Turno ${esc(t.nome || "—")} · ${t.inicio || "—"}–${t.fim || "—"} · ${dataFmt} · Plantonista: ${esc(t.plantonista || "—")} · Gerado às ${agora}</p>

${secao("👤 Dados do Plantonista",
  `<p><strong>Plantonista:</strong> ${esc(t.plantonista || "—")}</p>
   <p><strong>Turno:</strong> ${esc(t.nome || "—")} · ${t.inicio || "—"}–${t.fim || "—"} · ${dataFmt}</p>
   ${t.horaAssuncao ? `<p><strong>Assumiu às:</strong> ${t.horaAssuncao}</p>` : ""}
   <p><strong>Passagem gerada às:</strong> ${agora}</p>`)}

${secRotina("📡 Registros do SAF",              ["saf"],                         "SAF",    "#1e3a6e")}
${secRotina("🖥 Alarmes de Disponibilidade MDW", ["mdw", "zbx_wayside"],         "MDW",    "#1e3a6e")}
${secRotina("📶 Alarmes Telecom",               ["telecom", "alarme_telecom"],   "Telecom","#1e3a6e")}
${secRotina("🚦 Passagens de Nível (PN)",        ["pn_bodoco", "pn_trem"],       "PN",     "#1e3a6e")}

${secao("⚡ Acionamentos e Atividades", acioCorpo)}
${secao("📋 Informativos e Pendências para o Próximo Turno", infCorpo)}
${atCorpo  ? secao("⚠ Pontos de Atenção", atCorpo, "#7f1d1d") : ""}
${chkCorpo ? secao("✅ Checklist do Turno", chkCorpo) : ""}

<div class="fab-group">
  <div class="fab-item">
    <span class="fab-tip">Copiar por campo</span>
    <button class="fab fab-form" id="fab-form" onclick="toggleFormulario()">📋</button>
  </div>
  <div class="fab-item">
    <span class="fab-tip">Editar conteúdo</span>
    <button class="fab fab-edit" id="fab-edit" onclick="toggleEditar()">✏</button>
  </div>
  <div class="fab-item">
    <span class="fab-tip">Imprimir / Salvar PDF</span>
    <button class="fab fab-print" onclick="window.print()">🖨</button>
  </div>
</div>
<div class="modo-banner modo-banner-form" id="banner-form">📋 Modo formulário — clique em <b>📋 Copiar</b> em cada seção e cole no campo do Forms</div>
<div class="modo-banner modo-banner-edit" id="banner-edit">✏ Modo edição — clique em qualquer texto para editar. As alterações aparecem apenas na impressão.</div>

<script>
function toggleFormulario() {
  const ativo = document.body.classList.toggle('modo-form');
  const fab   = document.getElementById('fab-form');
  const banner = document.getElementById('banner-form');
  fab.classList.toggle('ativo', ativo);
  fab.title = ativo ? 'Fechar modo formulário' : 'Copiar por campo';
  banner.style.display = ativo ? 'block' : 'none';
  if (ativo) document.body.style.paddingTop = '40px';
  else if (!document.body.classList.contains('editando')) document.body.style.paddingTop = '';
}
function copiarSec(btn) {
  const body = btn.closest('.sec').querySelector('.sec-body');
  navigator.clipboard.writeText(body.innerText.trim()).then(() => {
    const orig = btn.innerHTML;
    btn.innerHTML = '✓ Copiado!';
    btn.classList.add('copiado');
    setTimeout(() => { btn.innerHTML = orig; btn.classList.remove('copiado'); }, 2000);
  }).catch(() => {
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(body);
    sel.removeAllRanges(); sel.addRange(range);
  });
}
function toggleEditar() {
  const ativo = document.body.classList.toggle('editando');
  const fab    = document.getElementById('fab-edit');
  const banner = document.getElementById('banner-edit');
  fab.classList.toggle('ativo', ativo);
  fab.title = ativo ? 'Travar edição' : 'Editar conteúdo';
  banner.style.display = ativo ? 'block' : 'none';
  document.querySelectorAll('.sec-body').forEach(el => {
    el.contentEditable = ativo ? 'true' : 'false';
  });
  if (ativo) { document.body.style.paddingTop = '40px'; document.querySelector('.sec-body')?.focus(); }
  else if (!document.body.classList.contains('modo-form')) document.body.style.paddingTop = '';
}
</script>
</body>
</html>`;
}

async function salvarPassagem() {
  await api("/api/handoff", "POST", {});
  fecharModal(); carregar();
}

// ── Email via Outlook ─────────────────────────────────────────────────────────
function abrirEmailOutlook() {
  const t       = (estado && estado.turno) || {};
  const dataFmt = t.data ? new Date(t.data + "T12:00:00").toLocaleDateString("pt-BR") : new Date().toLocaleDateString("pt-BR");
  const savedPara = localStorage.getItem("email_para") || "";
  const savedCc   = localStorage.getItem("email_cc")   || "";
  const assunto   = `Passagem de Turno CCM — Turno ${t.nome || ""} · ${dataFmt} · ${t.plantonista || ""}`;

  abrirModal("📧 Enviar passagem por e-mail", `
    <div style="display:flex;flex-direction:column;gap:10px">
      <div>
        <label style="display:block;font-size:12px;color:var(--muted);margin-bottom:4px">Para (destinatários)</label>
        <input id="email-para" type="text" placeholder="gerencia@empresa.com; supervisor@empresa.com"
          style="width:100%" value="${savedPara.replace(/"/g,'&quot;')}" />
      </div>
      <div>
        <label style="display:block;font-size:12px;color:var(--muted);margin-bottom:4px">Com cópia (CC)</label>
        <input id="email-cc" type="text" placeholder="cc@empresa.com"
          style="width:100%" value="${savedCc.replace(/"/g,'&quot;')}" />
      </div>
      <div>
        <label style="display:block;font-size:12px;color:var(--muted);margin-bottom:4px">Assunto</label>
        <input id="email-assunto" type="text" value="${assunto.replace(/"/g,'&quot;')}"
          style="width:100%" />
      </div>
      <p class="muted small" style="margin-top:2px">O Outlook abrirá pré-preenchido — você revisa e clica Enviar.</p>
      <div class="row" style="margin-top:4px">
        <button class="btn" onclick="fecharModal()">Cancelar</button>
        <button class="btn btn-primary" onclick="confirmarEmailOutlook()">Abrir no Outlook</button>
      </div>
    </div>`);

  setTimeout(() => document.getElementById("email-para")?.focus(), 100);
}

async function confirmarEmailOutlook() {
  const para    = (document.getElementById("email-para")?.value    || "").trim();
  const cc      = (document.getElementById("email-cc")?.value      || "").trim();
  const assunto = (document.getElementById("email-assunto")?.value || "").trim();

  if (!para) { document.getElementById("email-para")?.focus(); return; }

  localStorage.setItem("email_para", para);
  if (cc) localStorage.setItem("email_cc", cc);

  const htmlBody = gerarEmailHtml();
  const r = await api("/api/abrir-email", "POST", { para, cc, assunto, htmlBody });
  if (r && r.ok) {
    fecharModal();
  } else {
    const msg = (r && r.erro) || "Não foi possível abrir o Outlook. Verifique se está instalado.";
    abrirModal("Erro ao abrir e-mail", `
      <p style="color:var(--danger);margin-bottom:14px">${msg}</p>
      <div class="row"><button class="btn btn-primary" onclick="fecharModal()">OK</button></div>`);
  }
}

function gerarEmailHtml() {
  const t      = (estado && estado.turno) || {};
  const log    = asArray(estado && estado.log);
  const rots   = asArray(estado && estado.rotinas);
  const itens  = asArray(estado && estado.itens);
  const excls  = asArray(estado && estado.exclusivos);
  const reps   = asArray(estado && estado.repasses);
  const agora  = new Date().toLocaleString("pt-BR", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
  const dataFmt = t.data ? new Date(t.data + "T12:00:00").toLocaleDateString("pt-BR") : "—";

  const esc = s => (s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  // Blocos reutilizáveis (table-based para Outlook)
  function secHead(titulo, cor) {
    return `<tr><td colspan="3" style="background:${cor||"#1e3a6e"};color:#ffffff;font-weight:bold;font-size:13px;padding:8px 14px;letter-spacing:0.04em;">${titulo}</td></tr>`;
  }
  function secRow(conteudo) {
    return `<tr><td colspan="3" style="background:#ffffff;padding:10px 14px;font-size:13px;line-height:1.7;color:#111827;">${conteudo}</td></tr>`;
  }
  function spacer() {
    return `<tr><td colspan="3" style="height:10px;background:#f0f2f5;"></td></tr>`;
  }
  function lv(label, val) {
    return `<b style="color:#374151;">${label}:</b>&nbsp;${val}`;
  }

  let tbl = `<table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">`;

  // ── Cabeçalho ──
  tbl += `<tr><td colspan="3" style="background:#f0f2f5;padding:20px 14px 10px;text-align:center;">
    <p style="margin:0;font-family:Segoe UI,Arial,sans-serif;font-size:20px;font-weight:700;color:#1e3a6e;">Passagem de Turno CCM</p>
    <p style="margin:4px 0 0;font-family:Segoe UI,Arial,sans-serif;font-size:12px;color:#6b7280;">Turno ${esc(t.nome||"—")} &middot; ${t.inicio||"—"}–${t.fim||"—"} &middot; ${dataFmt} &middot; Gerado às ${agora}</p>
  </td></tr>`;
  tbl += spacer();

  // ── Dados do plantonista ──
  tbl += secHead("👤 Dados do Plantonista");
  tbl += secRow(
    lv("Plantonista", esc(t.plantonista||"—")) + "<br>" +
    lv("Turno", `${esc(t.nome||"—")} &middot; ${t.inicio||"—"}–${t.fim||"—"} &middot; ${dataFmt}`) + "<br>" +
    (t.horaAssuncao ? lv("Assumiu às", t.horaAssuncao) + "<br>" : "") +
    lv("Passagem gerada às", agora)
  );
  tbl += spacer();

  // ── Pontos de atenção ──
  const rProbs  = log.filter(e => e.tipo === "ronda" && e.status !== "ok");
  const abertos = itens.filter(i => !i.encerrado);
  const aAlert  = abertos.filter(a => a.criticidade === "critico" || a.escalada);
  if (rProbs.length + aAlert.length > 0) {
    tbl += secHead("⚠ Pontos de Atenção", "#7f1d1d");
    let atRows = "";
    rProbs.forEach(r => {
      const rot = rots.find(x => x.id === r.id);
      const mot = r.motivo ? ` [${esc(r.motivo)}]` : "";
      const ob  = r.obs    ? `: ${esc(r.obs)}`     : "";
      const at  = r.emAtraso ? ` <span style="color:#d97706;font-size:11px;">+${r.atrasoMin}min</span>` : "";
      atRows += `<div style="border-left:3px solid #ef4444;padding:4px 8px;margin:3px 0;background:#fff7f7;">
        <span style="color:#dc2626;font-weight:bold;">⚠</span>
        &nbsp;<span style="color:#6b7280;font-size:12px;">${hhmm(r.ts)}</span>
        &nbsp;${esc(rot?rot.nome:r.id)}${mot}${ob}${at}
      </div>`;
    });
    aAlert.forEach(a => {
      atRows += `<div style="border-left:3px solid #ef4444;padding:4px 8px;margin:3px 0;background:#fff7f7;">
        <span style="color:#dc2626;font-weight:bold;">🔴</span>
        &nbsp;<span style="color:#6b7280;font-size:12px;">${hhmm(a.ts)}</span>
        &nbsp;[CRÍTICO] ${esc(a.desc||"—")}
      </div>`;
    });
    tbl += secRow(atRows);
    tbl += spacer();
  }

  // ── Seção por sistema ──
  function sistemaSection(titulo, ids, cat, cor) {
    const rondas = log.filter(e => e.tipo === "ronda" && ids.includes(e.id));
    const ultima  = [...rondas].reverse()[0];
    const probs   = rondas.filter(r => r.status !== "ok");
    const acs     = itens.filter(i => i.categoria === cat);
    let corpo = "";
    if (!ultima) {
      corpo = `<i style="color:#9ca3af;">⚠ Nenhuma verificação realizada neste turno.</i>`;
    } else {
      const ok = ultima.status === "ok";
      corpo += lv("Última verificação", `${hhmm(ultima.ts)}&nbsp;<span style="background:${ok?"#dcfce7":"#fee2e2"};color:${ok?"#15803d":"#dc2626"};padding:1px 7px;border-radius:4px;font-size:11px;font-weight:bold;">${ok?"✓ OK":"✕ PROBLEMA"}</span>`);
      corpo += `<br>${lv("Verificações OK", rondas.filter(r => r.status==="ok").length)}`;
      if (probs.length > 0) corpo += `&nbsp;&bull;&nbsp;<span style="color:#dc2626;"><b>${probs.length} com problema</b></span>`;
    }
    if (probs.length > 0) {
      corpo += `<br><br><b style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.06em;">Ocorrências</b>`;
      probs.forEach(r => {
        const mot = r.motivo ? ` [${esc(r.motivo)}]` : "";
        const ob  = r.obs    ? `: ${esc(r.obs)}`     : "";
        corpo += `<div style="border-left:3px solid #ef4444;padding:3px 8px;margin:3px 0;background:#fff7f7;font-size:13px;">
          <span style="color:#6b7280;font-size:12px;">${hhmm(r.ts)}</span>&nbsp;✕ PROBLEMA${mot}${ob}
          ${r.emAtraso?`<span style="color:#d97706;font-size:11px;">&nbsp;+${r.atrasoMin}min</span>`:""}
        </div>`;
      });
    }
    if (acs.length > 0) {
      corpo += `<br><b style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.06em;">Acionamentos</b>`;
      acs.forEach(a => {
        const ab = !a.encerrado;
        const nota = a.notas && a.notas.length > 0 ? a.notas[a.notas.length-1].nota : null;
        corpo += `<div style="background:${ab?"#fffbeb":"#f0fdf4"};border:1px solid ${ab?"#fde68a":"#bbf7d0"};border-radius:4px;padding:6px 8px;margin:4px 0;">
          <span style="color:${ab?"#b45309":"#15803d"};font-weight:bold;font-size:11px;">${ab?"⚡ ABERTO":"✓ ENC"}</span>
          &nbsp;<span style="color:#6b7280;font-size:12px;">${hhmm(a.ts)}</span>
          &nbsp;${esc(a.desc||"—")}
          ${nota?`<br><span style="color:#6b7280;font-size:12px;padding-left:8px;">↳ ${esc(nota)}</span>`:""}
        </div>`;
      });
    }
    tbl += secHead(titulo, cor);
    tbl += secRow(corpo);
    tbl += spacer();
  }

  sistemaSection("📡 Registros do SAF",              ["saf"],                         "SAF",    "#1e3a6e");
  sistemaSection("🖥 Alarmes de Disponibilidade MDW", ["mdw", "zbx_wayside"],         "MDW",    "#1e3a6e");
  sistemaSection("📶 Alarmes Telecom",               ["telecom", "alarme_telecom"],   "Telecom","#1e3a6e");
  sistemaSection("🚦 Passagens de Nível (PN)",        ["pn_bodoco", "pn_trem"],       "PN",     "#1e3a6e");

  // ── Acionamentos gerais ──
  const encerrados = itens.filter(i => i.encerrado);
  let acioCorpo = "";
  if (itens.length === 0) {
    acioCorpo = `<i style="color:#9ca3af;">Nenhum acionamento registrado neste turno.</i>`;
  } else {
    if (abertos.length > 0) {
      acioCorpo += `<b style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.06em;">Em aberto (${abertos.length})</b>`;
      abertos.forEach(a => {
        const notas = (a.notas||[]).map(n =>
          `<div style="color:#6b7280;font-size:12px;padding-left:10px;">↳ <span>${hhmm(n.ts)}</span> ${esc(n.nota)}</div>`).join("");
        acioCorpo += `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:8px;margin:4px 0;">
          <span style="color:#b45309;font-weight:bold;font-size:11px;">⚡ ABERTO</span>
          ${a.categoria?`<span style="background:#e5e7eb;border-radius:4px;padding:1px 6px;font-size:11px;color:#374151;margin-left:4px;">${esc(a.categoria)}</span>`:""}
          ${a.linha?`<span style="background:#e5e7eb;border-radius:4px;padding:1px 6px;font-size:11px;color:#374151;margin-left:4px;">${esc(a.linha)}</span>`:""}
          <span style="color:#6b7280;font-size:12px;margin-left:6px;">${hhmm(a.ts)}</span>
          <br>${esc(a.desc||"—")}${notas}
        </div>`;
      });
    }
    if (encerrados.length > 0) {
      if (abertos.length > 0) acioCorpo += "<br>";
      acioCorpo += `<b style="font-size:11px;color:#6b7280;text-transform:uppercase;letter-spacing:0.06em;">Encerrados (${encerrados.length})</b>`;
      encerrados.forEach(a => {
        const nota = a.notas && a.notas.length > 0 ? a.notas[a.notas.length-1].nota : null;
        acioCorpo += `<div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:8px;margin:4px 0;">
          <span style="color:#15803d;font-weight:bold;font-size:11px;">✓ ENC</span>
          ${a.categoria?`<span style="background:#e5e7eb;border-radius:4px;padding:1px 6px;font-size:11px;color:#374151;margin-left:4px;">${esc(a.categoria)}</span>`:""}
          <span style="color:#6b7280;font-size:12px;margin-left:6px;">${hhmm(a.ts)}</span>
          <br>${esc(a.desc||"—")}
          ${nota?`<br><span style="color:#6b7280;font-size:12px;">↳ ${esc(nota)}</span>`:""}
        </div>`;
      });
    }
  }
  tbl += secHead("⚡ Acionamentos e Atividades");
  tbl += secRow(acioCorpo);
  tbl += spacer();

  // ── Informativos e pendências ──
  const infTurno = log.filter(e => e.tipo === "informativo" && e.repasse === true);
  let infCorpo = "";
  if (infTurno.length + reps.length === 0) {
    infCorpo = `<i style="color:#9ca3af;">Nenhum informativo ou pendência para repassar.</i>`;
  } else {
    infTurno.forEach(r => {
      const isPend = r.tipoRepasse === "pendencia";
      const n = r.repassarN || 1;
      infCorpo += `<div style="border-left:3px solid ${isPend?"#f59e0b":"#3b82f6"};padding:6px 10px;margin:4px 0;background:${isPend?"#fffbeb":"#eff6ff"};border-radius:0 4px 4px 0;">
        <b style="color:${isPend?"#b45309":"#1d4ed8"};font-size:12px;">${isPend?"⌛ Pendência":"ℹ️ Informativo"}</b>
        &nbsp;<span style="font-size:11px;color:#6b7280;">${n} turno${n>1?"s":""}</span>
        <br>${esc(r.desc||"—")}
      </div>`;
    });
    reps.forEach(r => {
      const isPend = r.tipoRepasse === "pendencia";
      infCorpo += `<div style="border-left:3px solid #d1d5db;padding:6px 10px;margin:4px 0;background:#f9fafb;border-radius:0 4px 4px 0;color:#6b7280;font-size:12px;">
        <i>Herdado ${r.turnoAtual}/${r.turnoTotal}:</i>&nbsp;${isPend?"⌛":"ℹ️"}&nbsp;${esc(r.desc||"—")}
      </div>`;
    });
  }
  tbl += secHead("📋 Informativos e Pendências para o Próximo Turno");
  tbl += secRow(infCorpo);
  tbl += spacer();

  // ── Checklist ──
  if (excls.length > 0) {
    let chkCorpo = "";
    excls.forEach(e => {
      const ok = e.feito;
      chkCorpo += `<div style="padding:4px 0;border-bottom:1px solid #f3f4f6;">
        <span style="color:${ok?"#16a34a":"#dc2626"};font-weight:bold;">${ok?"✓":"✕"}</span>
        &nbsp;<span ${!ok?`style="color:#dc2626;"`:""}>${esc(e.nome)}</span>
        ${e.prazo?`<span style="color:#6b7280;font-size:12px;margin-left:8px;">${e.tipoPrazo==="ate"?"até":"a partir de"} ${e.prazo}</span>`:""}
      </div>`;
    });
    tbl += secHead("✅ Checklist do Turno");
    tbl += secRow(chkCorpo);
    tbl += spacer();
  }

  tbl += `<tr><td colspan="3" style="background:#f0f2f5;padding:12px 14px;text-align:center;color:#9ca3af;font-size:11px;font-family:Segoe UI,Arial,sans-serif;">
    Plantão CCM — Gerado automaticamente pelo sistema de diário de bordo
  </td></tr>`;
  tbl += `</table>`;

  return `<!DOCTYPE html><html><head><meta charset="UTF-8">
<style>body{margin:0;padding:0;background:#f0f2f5;font-family:Segoe UI,Arial,sans-serif;}</style>
</head><body>
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0f2f5;padding:20px 0;">
<tr><td align="center">${tbl}</td></tr>
</table>
</body></html>`;
}

// ── Bloco de notas (painel deslizante) ───────────────────────────────────────
function renderBloco() {
  const notas  = asArray(estado.anotacoes);
  const badge  = $("bloco-badge");
  if (badge) {
    badge.textContent = notas.length;
    badge.classList.toggle("hidden", notas.length === 0);
  }

  $("lista-bloco").innerHTML = notas.length === 0
    ? `<div class="bloco-vazio muted small">Sem notas neste turno.</div>`
    : [...notas].reverse().map(n => {
        const descEsc = (n.desc || "").replace(/"/g, "&quot;");
        return `
        <div class="bloco-nota" id="bnota-${n.notaId}" data-desc="${descEsc}">
          <span class="muted mono bloco-nota-hora">${hhmm(n.ts)}</span>
          <span class="bloco-nota-txt">${n.desc || ""}</span>
          <div class="bloco-nota-acoes">
            <button class="btn-icon-nota" onclick="editarNota('${n.notaId}')" title="Editar">✏</button>
            <button class="btn-x" style="font-size:13px" onclick="apagarNota('${n.notaId}')">×</button>
          </div>
        </div>`;
      }).join("");
}

function toggleBloco() {
  const panel    = $("bloco-panel");
  const backdrop = $("bloco-backdrop");
  const abrindo  = !panel.classList.contains("aberto");
  panel.classList.toggle("aberto", abrindo);
  backdrop.classList.toggle("aberto", abrindo);
  if (abrindo) setTimeout(() => $("bloco-txt")?.focus(), 250);
}

function fecharBloco() {
  $("bloco-panel").classList.remove("aberto");
  $("bloco-backdrop").classList.remove("aberto");
}

async function salvarNota() {
  const desc = ($("bloco-txt").value || "").trim();
  if (!desc) { $("bloco-txt")?.focus(); return; }
  await api("/api/evento", "POST", { tipo: "anotacao", desc });
  $("bloco-txt").value = "";
  $("bloco-txt").focus();
  carregar();
}

async function apagarNota(notaId) {
  await api("/api/apagar-nota", "POST", { notaId });
  carregar();
}

function editarNota(notaId) {
  const row = document.getElementById("bnota-" + notaId);
  if (!row) return;
  const textoAtual = row.dataset.desc || "";
  row.innerHTML = `
    <div class="bloco-nota-edit">
      <textarea id="edit-nota-${notaId}" rows="2">${textoAtual}</textarea>
      <div class="row" style="gap:6px;margin-top:5px">
        <button class="btn btn-sm" onclick="carregar()">Cancelar</button>
        <button class="btn btn-sm btn-primary" onclick="confirmarEditNota('${notaId}')">Salvar</button>
      </div>
    </div>`;
  document.getElementById("edit-nota-" + notaId)?.focus();
}

async function confirmarEditNota(notaId) {
  const desc = (document.getElementById("edit-nota-" + notaId)?.value || "").trim();
  if (!desc) return;
  await api("/api/editar-nota", "POST", { notaId, desc });
  carregar();
}

// ── Avisos do posto ───────────────────────────────────────────────────────────
function novoAviso() {
  abrirModal("Novo aviso do posto", `
    <textarea id="av-texto" rows="4" placeholder="Texto do aviso (ex: Rádio 3 com falha até amanhã)"></textarea>
    <div class="row">
      <button class="btn btn-primary" onclick="enviarAviso()">Publicar aviso</button>
    </div>`);
}
async function enviarAviso() {
  const texto = ($("av-texto").value || "").trim();
  if (!texto) { fecharModal(); return; }
  await api("/api/aviso", "POST", { texto });
  fecharModal(); carregar();
}
async function arquivarAviso(avisoId) {
  await api("/api/arquivar-aviso", "POST", { avisoId });
  carregar();
}

// ── Toggle histórico de atualizações ─────────────────────────────────────────
function toggleHistorico(itemId) {
  const hist = document.getElementById("hist-" + itemId);
  if (!hist) return;
  const btn = hist.previousElementSibling;
  const expandido = hist.classList.toggle("hidden");
  if (btn) btn.innerHTML = expandido
    ? `ver histórico (${hist.children.length}) ▾`
    : `ocultar histórico ▴`;
}

// ── Toggle desc ───────────────────────────────────────────────────────────────
function toggleDescAciona(id) {
  const el  = document.getElementById("desc-" + id);
  const btn = document.getElementById("desc-btn-" + id);
  if (!el || !btn) return;
  const expanded = el.classList.toggle("expanded");
  btn.textContent = expanded ? "ver menos ▴" : "ver mais ▾";
}

// ── Modal ─────────────────────────────────────────────────────────────────────
function abrirModal(titulo, html) {
  const tEl = $("modal-titulo");
  if (titulo) { tEl.textContent = titulo; tEl.classList.remove("hidden"); }
  else         { tEl.textContent = ""; tEl.classList.add("hidden"); }
  $("modal-corpo").innerHTML = html;
  $("modal").classList.remove("hidden");
}
function fecharModal() { $("modal").classList.add("hidden"); }

// ── Bindings ──────────────────────────────────────────────────────────────────
$("btn-todas-ok").onclick     = () => {
  const n = asArray(estado && estado.rotinas).filter(r => r.pendente).length;
  if (n === 0) return;
  abrirModal("Confirmar", `
    <p style="margin-bottom:14px">Marcar <strong>${n} rotina${n !== 1 ? "s" : ""}</strong> como OK sem verificar uma a uma?</p>
    <div class="modal-acao-row">
      <button class="btn" onclick="fecharModal()">Cancelar</button>
      <button class="btn btn-primary" onclick="fecharModal();todasOk()">Confirmar</button>
    </div>`);
};
$("btn-verificar-um").onclick = verificarUmPorUm;
$("btn-novo-aviso").onclick   = novoAviso;
$("btn-acionamento").onclick  = acionamento;
$("btn-pendencia").onclick    = criarPendencia;
$("btn-passagem").onclick     = verPassagem;
$("btn-ver-passagem").onclick = verPassagem;
$("modal-x").onclick          = fecharModal;
$("btn-aceitar").onclick      = async () => {
  await api("/api/aceitar-turno", "POST", {});
  carregar();
};

pedirPermissaoNotificacao();
carregar();
setInterval(carregar, 30000);
