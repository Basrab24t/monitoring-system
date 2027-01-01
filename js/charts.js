window.BudgetCharts = (function () {
  function drawBar(canvas, labels, expData, revData) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width = canvas.parentElement.clientWidth || 500;
    const h = canvas.height = canvas.parentElement.clientHeight || 280;
    ctx.clearRect(0, 0, w, h);

    const maxVal = Math.max(1, ...expData, ...revData);
    const pad = { top: 24, right: 16, bottom: 34, left: 50 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;
    const step = plotW / labels.length;

    ctx.strokeStyle = "#cbd5e1";
    ctx.beginPath();
    ctx.moveTo(pad.left, pad.top);
    ctx.lineTo(pad.left, h - pad.bottom);
    ctx.lineTo(w - pad.right, h - pad.bottom);
    ctx.stroke();

    labels.forEach((lbl, i) => {
      const x = pad.left + i * step;
      const barW = Math.max(6, step * 0.32);
      const eh = (expData[i] / maxVal) * plotH;
      const rh = (revData[i] / maxVal) * plotH;

      ctx.fillStyle = "#0f766e";
      ctx.fillRect(x + step * 0.12, h - pad.bottom - eh, barW, eh);

      ctx.fillStyle = "#10b981";
      ctx.fillRect(x + step * 0.12 + barW + 2, h - pad.bottom - rh, barW, rh);

      ctx.fillStyle = "#334155";
      ctx.font = "11px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(lbl, x + step * 0.5, h - 12);
    });
  }

  function drawLine(canvas, labels, expData, revData) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width = canvas.parentElement.clientWidth || 500;
    const h = canvas.height = canvas.parentElement.clientHeight || 280;
    ctx.clearRect(0, 0, w, h);

    const maxVal = Math.max(1, ...expData, ...revData);
    const pad = { top: 24, right: 16, bottom: 34, left: 50 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    function plotSeries(series, color) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      series.forEach((v, i) => {
        const x = pad.left + (i / Math.max(1, series.length - 1)) * plotW;
        const y = h - pad.bottom - (v / maxVal) * plotH;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    plotSeries(expData, "#0f766e");
    plotSeries(revData, "#10b981");

    labels.forEach((lbl, i) => {
      const x = pad.left + (i / Math.max(1, labels.length - 1)) * plotW;
      ctx.fillStyle = "#334155";
      ctx.font = "11px Cairo, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(lbl, x, h - 12);
    });
  }

  function drawDoughnut(canvas, labels, values) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width = canvas.parentElement.clientWidth || 500;
    const h = canvas.height = canvas.parentElement.clientHeight || 280;
    ctx.clearRect(0, 0, w, h);

    const palette = ["#064e3b","#065f46","#047857","#059669","#10b981","#34d399","#0f766e","#0d9488","#14b8a6","#15803d","#4ade80"];
    const total = values.reduce((a, b) => a + Math.max(0, b), 0);
    const cx = Math.min(w * 0.35, 220);
    const cy = h * 0.5;
    const r = Math.min(cx, cy) - 18;

    let start = -Math.PI / 2;
    values.forEach((v, i) => {
      const val = Math.max(0, v);
      const slice = total > 0 ? (val / total) * Math.PI * 2 : (Math.PI * 2) / values.length;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, start, start + slice);
      ctx.closePath();
      ctx.fillStyle = palette[i % palette.length];
      ctx.fill();
      start += slice;

      const ly = 24 + i * 21;
      if (ly < h - 10) {
        ctx.fillStyle = palette[i % palette.length];
        ctx.fillRect(cx + r + 26, ly - 9, 11, 11);
        ctx.fillStyle = "#0f172a";
        ctx.font = "11px Cairo, sans-serif";
        ctx.textAlign = "right";
        ctx.fillText(labels[i], w - 10, ly);
      }
    });
  }

  return { drawBar, drawLine, drawDoughnut };
})();
