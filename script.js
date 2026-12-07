const PRESETS = {
  1: { ir: 95, is: 42, it: 68, lengthM: 350, areaMm2: 50 },
  2: { ir: 115, is: 55, it: 80, lengthM: 500, areaMm2: 35 },
};

let activePresetId = 1;
let baselineState = null;
let latestMetrics = null;
let rafPending = false;

function formatNum(val, digits = 1) {
  return val.toLocaleString("id-ID", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatRupiah(val) {
  return "Rp " + Math.round(val).toLocaleString("id-ID");
}

function calculateMetrics(inp) {
  const rho = 0.0282; // Ohm.mm2/m (Aluminium NFA2X)
  const rOhms = (rho * inp.lengthM) / inp.areaMm2;

  const iAvg = (inp.ir + inp.is + inp.it) / 3;
  const maxDev = Math.max(
    Math.abs(inp.ir - iAvg),
    Math.abs(inp.is - iAvg),
    Math.abs(inp.it - iAvg),
  );
  const unbalancePct = iAvg > 0 ? (maxDev / iAvg) * 100 : 0;

  const inSquared = Math.max(
    0,
    inp.ir * inp.ir +
      inp.is * inp.is +
      inp.it * inp.it -
      inp.ir * inp.is -
      inp.is * inp.it -
      inp.ir * inp.it,
  );
  const iNeutral = Math.sqrt(inSquared);

  const phaseLossKw =
    ((inp.ir * inp.ir + inp.is * inp.is + inp.it * inp.it) * rOhms) / 1000;
  const neutralLossKw = (inSquared * rOhms) / 1000;
  const totalLossKw = phaseLossKw + neutralLossKw;
  const monthlyKwh = totalLossKw * inp.hoursPerDay * 30;
  const monthlyCost = monthlyKwh * inp.tariff;

  return {
    ...inp,
    iNeutral,
    unbalancePct,
    phaseLossKw,
    neutralLossKw,
    totalLossKw,
    monthlyKwh,
    monthlyCost,
  };
}

function readInputs() {
  return {
    ir: parseFloat(document.getElementById("sliderR").value),
    is: parseFloat(document.getElementById("sliderS").value),
    it: parseFloat(document.getElementById("sliderT").value),
    lengthM: Math.max(
      10,
      parseFloat(document.getElementById("feederLength").value) || 350,
    ),
    areaMm2: parseFloat(document.getElementById("cableArea").value) || 50,
    hoursPerDay: Math.min(
      24,
      Math.max(
        1,
        parseFloat(document.getElementById("hoursPerDay").value) || 12,
      ),
    ),
    tariff: Math.max(
      100,
      parseFloat(document.getElementById("tariff").value) || 1445,
    ),
  };
}

function scheduleUpdate() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderAll();
  });
}

function applyPreset(id) {
  const p = PRESETS[id];
  if (!p) return;
  activePresetId = id;

  document.getElementById("sliderR").value = p.ir;
  document.getElementById("sliderS").value = p.is;
  document.getElementById("sliderT").value = p.it;
  document.getElementById("feederLength").value = p.lengthM;
  document.getElementById("cableArea").value = p.areaMm2;

  document.querySelectorAll(".preset-card").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.preset) === id);
  });

  baselineState = calculateMetrics(readInputs());
  scheduleUpdate();
}

function autoBalance() {
  const inp = readInputs();
  const total = inp.ir + inp.is + inp.it;
  const base = Math.floor(total / 3);
  const rem = Math.round(total - base * 3);

  document.getElementById("sliderR").value = base + (rem >= 1 ? 1 : 0);
  document.getElementById("sliderS").value = base + (rem >= 2 ? 1 : 0);
  document.getElementById("sliderT").value = base;

  scheduleUpdate();
}

function prepareHiDPICanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width: rect.width, height: rect.height };
}

function renderAll() {
  const inp = readInputs();
  document.getElementById("valR").textContent = inp.ir + " A";
  document.getElementById("valS").textContent = inp.is + " A";
  document.getElementById("valT").textContent = inp.it + " A";

  const m = calculateMetrics(inp);
  latestMetrics = m;

  if (!baselineState) {
    baselineState = m;
  }

  // Update Sticky HUD (untuk HP)
  const hudStatus = document.getElementById("hudStatus");
  if (m.unbalancePct <= 10) {
    hudStatus.textContent = "Seimbang";
    hudStatus.style.color = "#059669";
  } else if (m.unbalancePct <= 20) {
    hudStatus.textContent = "Kurang Rata";
    hudStatus.style.color = "#d97706";
  } else {
    hudStatus.textContent = "Tak Seimbang";
    hudStatus.style.color = "#dc2626";
  }
  m.baseLoss = baselineState.totalLossKw;
  tweenTo(m);

  // Update Status Banner
  const banner = document.getElementById("statusBanner");
  if (m.unbalancePct <= 10) {
    banner.textContent = `Status: Beban Seimbang (${formatNum(m.unbalancePct, 1)}% — Aman <= 10%)`;
    banner.style.background = "var(--good-bg)";
    banner.style.color = "#065f46";
  } else if (m.unbalancePct <= 20) {
    banner.textContent = `Status: Kurang Seimbang (${formatNum(m.unbalancePct, 1)}% — Perlu Penataan)`;
    banner.style.background = "var(--warn-bg)";
    banner.style.color = "#92400e";
  } else {
    banner.textContent = `Status: Ketidakseimbangan Tinggi (${formatNum(m.unbalancePct, 1)}%)`;
    banner.style.background = "var(--bad-bg)";
    banner.style.color = "#991b1b";
  }

  // Update Plain-Language Insight
  const insightEl = document.getElementById("insightBox");
  const savedKw = baselineState.totalLossKw - m.totalLossKw;
  const savedPct =
    baselineState.totalLossKw > 0
      ? (savedKw / baselineState.totalLossKw) * 100
      : 0;
  const savedKwh = baselineState.monthlyKwh - m.monthlyKwh;
  const savedRp = savedKwh * inp.tariff;

  if (Math.abs(savedKw) < 0.005) {
    insightEl.innerHTML = `Kondisi awal aktif. Arus netral sebesar <strong>${formatNum(m.iNeutral, 1)} A</strong> ikut memanaskan kabel dan menambah rugi daya bulanan sebesar <strong>${formatRupiah(m.monthlyCost)}</strong>.`;
  } else if (savedKw > 0) {
    insightEl.innerHTML = `<strong>Efisiensi Meningkat:</strong> Rugi daya turun <strong>${formatNum(savedPct, 1)}%</strong> karena arus netral menyusut dari ${formatNum(baselineState.iNeutral, 1)} A menjadi <strong>${formatNum(m.iNeutral, 1)} A</strong>. Penghematan mencapai <strong>${Math.round(savedKwh).toLocaleString("id-ID")} kWh</strong> (${formatRupiah(savedRp)}/bulan).`;
  } else {
    insightEl.innerHTML = `<strong>Peringatan:</strong> Ketimpangan beban meningkat sehingga rugi daya naik <strong>${formatNum(Math.abs(savedPct), 1)}%</strong> dibanding kondisi awal kasus.`;
  }

}

function drawArrow(ctx, x1, y1, x2, y2, color, width, label) {
  const headLen = 8;
  const angle = Math.atan2(y2 - y1, x2 - x1);

  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;

  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - headLen * Math.cos(angle - Math.PI / 6),
    y2 - headLen * Math.sin(angle - Math.PI / 6),
  );
  ctx.lineTo(
    x2 - headLen * Math.cos(angle + Math.PI / 6),
    y2 - headLen * Math.sin(angle + Math.PI / 6),
  );
  ctx.closePath();
  ctx.fill();

  if (label) {
    ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
    const offsetX = Math.cos(angle) * 8;
    const offsetY = Math.sin(angle) * 8;
    ctx.textAlign = Math.cos(angle) >= 0 ? "left" : "right";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x2 + offsetX, y2 + offsetY);
  }
}

function drawPhasor(m) {
  const canvas = document.getElementById("phasorCanvas");
  const { ctx, width: w, height: h } = prepareHiDPICanvas(canvas);

  const cx = w / 2;
  const cy = h / 2;
  const maxRadius = Math.min(w, h) * 0.34;
  const scale = maxRadius / 130;

  ctx.clearRect(0, 0, w, h);

  // Lingkaran bantu
  ctx.strokeStyle = "rgba(15, 23, 42, 0.09)";
  ctx.lineWidth = 1;
  [0.33, 0.66, 1].forEach((ratio) => {
    ctx.beginPath();
    ctx.arc(cx, cy, maxRadius * ratio, 0, Math.PI * 2);
    ctx.stroke();
  });

  // Garis sumbu
  ctx.beginPath();
  ctx.moveTo(cx - maxRadius - 8, cy);
  ctx.lineTo(cx + maxRadius + 8, cy);
  ctx.moveTo(cx, cy - maxRadius - 8);
  ctx.lineTo(cx, cy + maxRadius + 8);
  ctx.stroke();

  const rx = m.ir * scale * Math.cos(0);
  const ry = m.ir * scale * Math.sin(0);

  const radS = (120 * Math.PI) / 180;
  const sx = m.is * scale * Math.cos(radS);
  const sy = m.is * scale * Math.sin(radS);

  const radT = (-120 * Math.PI) / 180;
  const tx = m.it * scale * Math.cos(radT);
  const ty = m.it * scale * Math.sin(radT);

  const nx = rx + sx + tx;
  const ny = ry + sy + ty;

  drawArrow(ctx, cx, cy, cx + rx, cy + ry, "#dc2626", 2.4, `R ${Math.round(m.ir)}A`);
  drawArrow(ctx, cx, cy, cx + sx, cy + sy, "#eab308", 2.4, `S ${Math.round(m.is)}A`);
  drawArrow(ctx, cx, cy, cx + tx, cy + ty, "#111827", 2.4, `T ${Math.round(m.it)}A`);

  if (m.iNeutral > 1.5) {
    drawArrow(
      ctx,
      cx,
      cy,
      cx + nx,
      cy + ny,
      "#2563eb",
      3,
      `IN ${formatNum(m.iNeutral, 1)}A`,
    );
  }
}

function drawBarChart(m) {
  const canvas = document.getElementById("barCanvas");
  const { ctx, width: w, height: h } = prepareHiDPICanvas(canvas);

  ctx.clearRect(0, 0, w, h);

  const baseVal = m.baseLoss ?? m.totalLossKw;
  const currVal = m.totalLossKw;
  const maxVal = Math.max(baseVal, currVal, 0.5) * 1.28;

  const barW = Math.min(68, w * 0.22);
  const bottomY = h - 32;
  const topY = 26;
  const chartH = bottomY - topY;

  ctx.strokeStyle = "rgba(15, 23, 42, 0.16)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(24, bottomY);
  ctx.lineTo(w - 24, bottomY);
  ctx.stroke();

  // Batang 1: Kondisi Awal
  const hBase = (baseVal / maxVal) * chartH;
  const x1 = w * 0.3 - barW / 2;
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(x1, bottomY - hBase, barW, hBase);

  // Batang 2: Kondisi Saat Ini (Rugi Fasa + Rugi Netral)
  const hPhase = (m.phaseLossKw / maxVal) * chartH;
  const hNeutral = (m.neutralLossKw / maxVal) * chartH;
  const x2 = w * 0.7 - barW / 2;

  ctx.fillStyle = "#ea580c";
  ctx.fillRect(x2, bottomY - hPhase, barW, hPhase);

  ctx.fillStyle = "#0d9488";
  ctx.fillRect(x2, bottomY - hPhase - hNeutral, barW, hNeutral);

  // Nilai di atas batang
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";

  ctx.fillText(
    formatNum(baseVal, 2) + " kW",
    x1 + barW / 2,
    bottomY - hBase - 5,
  );
  ctx.fillText(
    formatNum(currVal, 2) + " kW",
    x2 + barW / 2,
    bottomY - hPhase - hNeutral - 5,
  );

  // Label bawah
  ctx.fillStyle = "#475569";
  ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
  ctx.textBaseline = "top";
  ctx.fillText("Awal Kasus", x1 + barW / 2, bottomY + 8);
  ctx.fillText("Saat Ini", x2 + barW / 2, bottomY + 8);
}

const KEYS = ["ir","is","it","iNeutral","unbalancePct","phaseLossKw","neutralLossKw","totalLossKw","monthlyKwh","monthlyCost","baseLoss"];
const WIRES = [["R","ir","#dc2626"],["S","is","#eab308"],["T","it","#111827"],["N","iNeutral","#2563eb"]];
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
let disp = null, target = null, tweenOn = false;

function buildWires() {
  const g = document.getElementById("wires");
  g.innerHTML = WIRES.map(([n, , col], i) => {
    const y = 34 + i * 44;
    return `<line id="wb${n}" class="wb" x1="64" x2="440" y1="${y}" y2="${y}" stroke="${col}"/>
      <line id="wf${n}" class="wf" x1="64" x2="440" y1="${y}" y2="${y}"/>
      <text id="wt${n}" class="wt" x="504" y="${y + 5}"></text>`;
  }).join("");
}

function paintFlow(d) {
  WIRES.forEach(([n, key]) => {
    const i = d[key], w = 4 + (Math.min(i, 130) / 130) * 10;
    const base = document.getElementById("wb" + n), flow = document.getElementById("wf" + n);
    base.style.strokeWidth = w;
    flow.style.strokeWidth = w * 0.45;
    flow.style.animationDuration = (2.4 - 1.9 * Math.min(i, 130) / 130).toFixed(2) + "s";
    const off = n === "N" && i < 1.5;
    base.style.opacity = off ? 0.25 : 1;
    flow.style.opacity = off ? 0 : 1;
    document.getElementById("wt" + n).textContent = n + " " + (n === "N" ? formatNum(i, 1) : Math.round(i)) + " A";
  });
  document.getElementById("wbN").classList.toggle("hot", d.unbalancePct > 20 && d.iNeutral > 1.5);
}

function paint(d) {
  document.getElementById("hudNeutral").textContent = formatNum(d.iNeutral, 1) + " A";
  document.getElementById("hudLoss").textContent = formatNum(d.totalLossKw, 2) + " kW";
  document.getElementById("kpiUnbalance").textContent = formatNum(d.unbalancePct, 1) + "%";
  document.getElementById("kpiNeutral").textContent = formatNum(d.iNeutral, 1) + " A";
  document.getElementById("kpiLossKw").textContent = formatNum(d.totalLossKw, 2) + " kW";
  document.getElementById("kpiLossKwh").textContent = Math.round(d.monthlyKwh).toLocaleString("id-ID") + " kWh";
  document.getElementById("kpiCostSub").textContent = formatRupiah(d.monthlyCost);
  paintFlow(d);
  drawPhasor(d);
  drawBarChart(d);
}

function tweenTo(t) {
  target = t;
  if (!disp || reduceMotion) { disp = { ...t }; paint(disp); return; }
  if (tweenOn) return;
  tweenOn = true;
  requestAnimationFrame(function step() {
    let moving = false;
    KEYS.forEach((k) => {
      const d = target[k] - disp[k];
      if (Math.abs(d) > Math.max(0.002, Math.abs(target[k]) * 0.002)) { disp[k] += d * 0.2; moving = true; }
      else disp[k] = target[k];
    });
    paint(disp);
    if (moving) requestAnimationFrame(step); else tweenOn = false;
  });
}

document.addEventListener("DOMContentLoaded", () => {
  buildWires();
  // Toggle panduan singkat
  const guideBtn = document.getElementById("toggleGuideBtn");
  const guideBox = document.getElementById("guideBox");
  guideBtn.addEventListener("click", () => {
    const isHidden = guideBox.classList.toggle("hidden");
    guideBtn.setAttribute("aria-expanded", String(!isHidden));
  });

  // Preset buttons
  document
    .getElementById("preset1Btn")
    .addEventListener("click", () => applyPreset(1));
  document
    .getElementById("preset2Btn")
    .addEventListener("click", () => applyPreset(2));
  document
    .getElementById("resetBtn")
    .addEventListener("click", () => applyPreset(activePresetId));
  document.getElementById("balanceBtn").addEventListener("click", autoBalance);

  // Tombol stepper (- / +) untuk kemudahan sentuh di HP
  document.querySelectorAll(".step-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const slider = document.getElementById(btn.dataset.target);
      const delta = Number(btn.dataset.delta);
      const nextVal = Math.min(
        Number(slider.max),
        Math.max(Number(slider.min), Number(slider.value) + delta),
      );
      slider.value = nextVal;
      scheduleUpdate();
    });
  });

  // Sliders & Advanced Inputs
  ["sliderR", "sliderS", "sliderT"].forEach((id) => {
    document.getElementById(id).addEventListener("input", scheduleUpdate);
  });

  ["feederLength", "cableArea", "hoursPerDay", "tariff"].forEach((id) => {
    document.getElementById(id).addEventListener("input", scheduleUpdate);
    document.getElementById(id).addEventListener("change", scheduleUpdate);
  });

  // Render ulang kanvas saat ukuran layar HP / rotasi berubah
  window.addEventListener("resize", () => {
    if (disp) {
      drawPhasor(disp);
      drawBarChart(disp);
    }
  });

  applyPreset(1);
});
