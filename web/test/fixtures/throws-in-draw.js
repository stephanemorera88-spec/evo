export default function createCreature(canvas) {
  const ctx = canvas.getContext("2d");
  let disposed = false;

  function draw(signals) {
    if (disposed || !ctx) return;
    if (signals.level > 0.05) throw new Error("planted draw error");
    const w = canvas.width, h = canvas.height;
    const cx = w * 0.5, cy = h * 0.5, unit = Math.min(w, h);
    ctx.fillStyle = "#05070c";
    ctx.fillRect(0, 0, w, h);

    const idle = (1 - signals.awake) * 0.018 * Math.sin(signals.time * 1.5);
    const lfoVal = signals.lfoLead >= 0 ? signals.lfo[signals.lfoLead] : 0;
    const radius = unit * (0.14 + idle + signals.level * 0.16 + lfoVal * 0.025);
    const split = signals.phase * unit * 0.045;

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI * 0.5;
      const reach = radius + signals.bands[i] * unit * 0.22;
      ctx.strokeStyle = `hsla(${195 + i * 24}, 82%, 64%, ${0.35 + signals.bands[i] * 0.6})`;
      ctx.lineWidth = Math.max(2, unit * 0.012);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * radius * 0.55, cy + Math.sin(a) * radius * 0.55);
      ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
      ctx.stroke();
    }

    const drawRing = (ox, color) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1.5, unit * (0.004 + signals.drive * 0.01));
      ctx.beginPath();
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        const r = radius * (i % 2 === 0 ? 1 + signals.drive * 0.16 : 1 - signals.drive * 0.08);
        if (i === 0) ctx.moveTo(cx + ox + Math.cos(a) * r, cy + Math.sin(a) * r);
        else ctx.lineTo(cx + ox + Math.cos(a) * r, cy + Math.sin(a) * r);
      }
      ctx.stroke();
    };

    if (split > 0.5) {
      drawRing(-split, "rgba(255, 110, 120, 0.55)");
      drawRing(split, "rgba(95, 220, 255, 0.55)");
    }
    drawRing(0, `rgba(255, ${Math.round(215 - signals.drive * 95)}, 130, 0.92)`);

    if (signals.strain > 0.05) {
      ctx.strokeStyle = `rgba(240, 248, 255, ${signals.strain * 0.85})`;
      ctx.lineWidth = Math.max(1, unit * 0.003);
      for (let i = 0; i < 8; i++) {
        const a = i * 0.7854 + 0.2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * radius * 0.2, cy + Math.sin(a) * radius * 0.2);
        ctx.lineTo(cx + Math.cos(a + 0.14) * radius * (0.55 + signals.strain * 0.45), cy + Math.sin(a + 0.14) * radius * (0.55 + signals.strain * 0.45));
        ctx.stroke();
      }
    }

    if (signals.mud > 0.02) {
      const fogH = h * (0.12 + signals.mud * 0.26);
      ctx.fillStyle = `rgba(62, 68, 76, ${signals.mud * 0.65})`;
      ctx.fillRect(0, h - fogH, w, fogH);
    }
  }

  return { draw, dispose() { disposed = true; } };
}
