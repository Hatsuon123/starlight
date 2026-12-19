// Canvas drawing: the "voice pattern" strip and the share image.

const LOW = [255, 180, 74]; // warm: vowels
const HIGH = [95, 212, 230]; // cool: hissing consonants

function colour(c, alpha = 1) {
  const m = (i) => Math.round(LOW[i] + (HIGH[i] - LOW[i]) * c);
  return `rgba(${m(0)},${m(1)},${m(2)},${alpha})`;
}

/** Draw the seven words as mirrored bars. Coordinates are in canvas pixels. */
export function paintPrint(g, meas, words, x, y, w, h, { labels = true, font = '12px system-ui, sans-serif', dim = '#9aa6c4' } = {}) {
  const gap = w * 0.02;
  const slot = (w - gap * (words.length - 1)) / words.length;
  const labelH = labels ? h * 0.2 : 0;
  const mid = y + (h - labelH) / 2;
  const amp = (h - labelH) / 2;
  words.forEach((word, i) => {
    const x0 = x + i * (slot + gap);
    const m = meas[word];
    const cols = m && m.print ? m.print : null;
    if (cols && cols.length) {
      const bw = slot / cols.length;
      cols.forEach(([hh, c], k) => {
        const bh = Math.max(1, hh * amp);
        g.fillStyle = colour(c, 0.35 + 0.65 * hh);
        g.fillRect(x0 + k * bw, mid - bh, Math.max(1, bw * 0.72), bh * 2);
      });
    } else {
      g.fillStyle = 'rgba(154,166,196,.35)';
      g.fillRect(x0, mid - 1, slot, 2);
    }
    if (labels) {
      g.fillStyle = dim;
      g.font = font;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillText(word, x0 + slot / 2, y + h - 2);
    }
  });
}

/** Size a canvas to its CSS box and draw the strip into it. */
export function drawPrint(canvas, meas, words) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = canvas.clientWidth || 320;
  const h = canvas.clientHeight || 96;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  paintPrint(g, meas, words, 0, 0, w, h, { font: '11px ui-monospace, SFMono-Regular, Menlo, monospace' });
}

function wrap(g, text, maxW) {
  const out = [];
  let line = '';
  // Japanese has no spaces, so break per character but keep Latin words whole.
  const parts = text.match(/[A-Za-z0-9'"“”‘’.,!?%/#-]+|\s+|./gu) || [];
  for (const p of parts) {
    if (g.measureText(line + p).width > maxW && line.trim()) { out.push(line.trimEnd()); line = p.trimStart(); } else line += p;
  }
  if (line.trim()) out.push(line.trimEnd());
  return out;
}

/** 1200x630 image for sharing. Returns the canvas. */
export function shareCard({ title, label, verdictText, flagText, sub, tellLines, meas, words, footer }) {
  const W = 1200, H = 630;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const sans = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0b0f1a');
  bg.addColorStop(1, '#131b30');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  g.fillStyle = '#ffb44a';
  g.font = `700 34px ${sans}`;
  g.fillText(title, 64, 86);
  g.fillStyle = '#9aa6c4';
  g.font = `600 26px ${sans}`;
  g.fillText(label, 64, 150);

  g.fillStyle = '#e8ecf6';
  let size = 92;
  const full = (flagText ? flagText + ' ' : '') + verdictText;
  do { g.font = `800 ${size}px ${sans}`; size -= 4; } while (g.measureText(full).width > W - 128 && size > 40);
  g.fillText(full, 64, 256);

  g.fillStyle = '#5fd4e6';
  g.font = `700 32px ${sans}`;
  g.fillText(sub, 64, 312);

  g.font = `500 27px ${sans}`;
  let y = 372;
  for (const line of tellLines.slice(0, 3)) {
    g.fillStyle = '#ffb44a';
    g.beginPath(); g.arc(74, y - 9, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c9d2e8';
    const ls = wrap(g, line, W - 64 - 96 - 40);
    g.fillText(ls[0] + (ls.length > 1 ? '…' : ''), 96, y);
    y += 40;
  }

  paintPrint(g, meas, words, 64, 482, W - 128, 96, { font: `500 18px ui-monospace, SFMono-Regular, Menlo, monospace`, dim: '#7f8bab' });

  g.fillStyle = '#7f8bab';
  g.font = `500 20px ${sans}`;
  g.textAlign = 'right';
  g.fillText(footer, W - 64, 612);
  return c;
}
