// Each WebP is a 3 × 2 strip of 600 px Cycles renders. Keep only the
// neighbourhood of the playhead decoded, even when scrolling backwards.
function sequence(canvas, base, onReady) {
  const ctx = canvas.getContext("2d");
  const tiles = new Map();
  let last = -1;
  let wanted = 0;
  let disposed = false;
  function paint() {
    const sheet = tiles.get(Math.floor(wanted / 6));
    if (disposed || wanted === 0 || !sheet?.naturalWidth || !sheet.complete || last === wanted) return;
    ctx.clearRect(0, 0, 600, 600);
    ctx.drawImage(sheet, (wanted % 3) * 600, (Math.floor(wanted / 3) % 2) * 600,
      600, 600, 0, 0, 600, 600);
    last = wanted;
    onReady(true);
  }
  function load(n) {
    if (n < 0 || n >= 24 || tiles.has(n)) return;
    const image = new Image();
    tiles.set(n, image);
    image.decoding = "async";
    image.onload = paint;
    image.onerror = () => { if (tiles.get(n) === image) tiles.delete(n); };
    image.src = base + n + ".webp";
  }
  return {
    seek(frame, still = false) {
      const direction = frame < wanted ? -1 : 1;
      wanted = frame;
      const n = Math.floor(frame / 6);
      if (frame === 0) { onReady(false); last = -1; }
      if (still) return;
      for (const k of tiles.keys()) {
        if (Math.abs(k - n) > 3) tiles.delete(k);
      }
      load(n);
      load(n + direction);
      load(n - direction);
      load(n + direction * 2);
      if (wanted) paint();
    },
    close() { disposed = true; tiles.clear(); }
  };
}

// A deterministic sky. Only repaint on resize, not on every scroll event.
function sky(canvas) {
  const g = canvas.getContext("2d");
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const dpr = Math.min(devicePixelRatio, 2);
  canvas.width = w * dpr; canvas.height = h * dpr;
  g.scale(dpr, dpr);
  let seed = 924;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < w * h / 1320; i++) {
    const x = random() * w, y = random() * h, r = random() ** 5 + .32;
    g.globalAlpha = (.18 + .78 * random()) * (x < w * .46 ? .45 : 1);
    g.fillStyle = i % 4 ? "#dad6ff" : "#b1a0ff";
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
    if (i % 40 === 0 && x > w * .42) {
      const glow = g.createRadialGradient(x, y, 0, x, y, 13);
      glow.addColorStop(0, "#efeaff");
      glow.addColorStop(.15, "#b896ff99"); glow.addColorStop(1, "#7b42ff00");
      g.fillStyle = glow; g.fillRect(x - 13, y - 13, 26, 26);
      g.fillStyle = "#fff"; g.fillRect(x - 5, y, 10, .7); g.fillRect(x, y - 5, .7, 10);
    }
  }
}

const clamp = v => Math.max(0, Math.min(1, v));
const ease = t => t * t * (3 - 2 * t);
// Hold the face near each stop. Cross behind the headset between the
// purchase and capital, then pull out to reveal the whole system.
function path(t, values) {
  const n = Math.min(values.length - 2, Math.floor(t * (values.length - 1)));
  const f = t * (values.length - 1) - n;
  return values[n] + (values[n + 1] - values[n]) * (.36 * f + .64 * ease(f));
}

export function mountFlight(root, base) {
  const one = selector => root.querySelector(selector);
  const all = selector => Array.from(root.querySelectorAll(selector));
  const stage = one("[data-stage]");
  const chapters = all("[data-chapter]");
  const stops = all("[data-stop]");
  const satellites = all("[data-satellite]");
  const model = one("[data-model]");
  const tracks = one("[data-tracks]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const frames = sequence(model.querySelector("canvas"), base,
    show => model.toggleAttribute("data-playing", show));
  let current = -1, target = 0, progress = 0, raf = 0, previous = 0;
  let travel = 0, shown = false, compact = false;
  const off = new AbortController();
  const options = { signal: off.signal };

  function chapter(n) {
    if (current === n) return;
    current = n;
    chapters.forEach((element, i) => {
      element.inert = !compact && i !== n;
      element.toggleAttribute("data-current", i === n);
      if (i === n) stops[i].setAttribute("aria-current", "step");
      else stops[i].removeAttribute("aria-current");
    });
    stage.dataset.scene = String(n);
  }

  function draw(t) {
    chapter(Math.round(t * 3));
    const a = motion.matches ? 0 : t;
    const frame = Math.round(path(a, [0, 15, 114, 144]));
    if (!motion.matches) frames.seek(frame % 144);
    else frames.seek(0, true);
    model.style.setProperty("--zoom", String(path(a, [1, 1.24, .82, 1.03])));
    tracks.style.transform = "rotate(" + (a * 115) + "deg)";
    // Counter-rotate the objects with the camera. Project each inclined
    // orbit in perspective to send the objects behind and in front of the head.
    satellites.forEach((el, i) => {
      const theta = ([3.85, 5.57, 2.45, .68][i] - a * 2 * Math.PI);
      const depth = Math.sin(theta + .48);
      const scale = 1 + .21 * depth;
      const radius = 43 + 1.8 * Math.sin(a * Math.PI * 3);
      el.style.left = (50 + radius * Math.cos(theta)) + "%";
      el.style.top = (50 + .94 * radius * Math.sin(theta)) + "%";
      el.style.zIndex = depth > 0 ? 3 : 1;
      el.style.transform = "translate(-50%, -50%) scale(" + scale + ") rotate(" +
        ([-14, 14, -12, 12][i] + 13 * Math.sin(a * 6.28)) + "deg)";
    });
    stage.style.setProperty("--progress", (t * 100) + "%");
  }
  function tick(now) {
    raf = 0;
    const dt = Math.min(56, now - previous);
    previous = now;
    progress += (target - progress) * (1 - Math.exp(-dt / 90));
    if (Math.abs(target - progress) < .0008) progress = target;
    draw(progress);
    if (progress !== target) raf = requestAnimationFrame(tick);
  }
  function scroll() {
    const rect = root.getBoundingClientRect();
    const visible = rect.bottom > 0 && rect.top < innerHeight;
    if (!visible) { shown = false; return; }
    target = clamp(-rect.top / travel);
    if (!shown || motion.matches) {
      progress = target; draw(target); shown = true;
    } else if (!raf && target !== progress) {
      previous = performance.now(); raf = requestAnimationFrame(tick);
    }
  }
  function resize() {
    compact = getComputedStyle(stage).display === "block";
    current = -1;
    travel = Math.max(1, root.offsetHeight - (compact ? innerHeight : stage.offsetHeight));
    sky(one("[data-stars]")); shown = false; scroll();
  }
  function go(n) {
    const scroller = root.closest("#top");
    const parent = getComputedStyle(scroller).overflowY === "auto" ? scroller : window;
    const offset = parent === window ? 0 : scroller.getBoundingClientRect().top;
    parent.scrollBy({top: root.getBoundingClientRect().top - offset + travel * n / 3,
      behavior: motion.matches ? "instant" : "smooth"});
  }
  stops.forEach((button, i) => button.addEventListener("click", () => go(i), options));
  all("[data-next]").forEach(el => el.addEventListener("click", () => {
    stops[current + 1]?.focus({ preventScroll: true });
    go(Math.min(current + 1, 3));
  }, options));
  window.addEventListener("scroll", scroll, { ...options, capture: true, passive: true });
  motion.addEventListener("change", resize, options);
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();
  return () => {
    cancelAnimationFrame(raf); off.abort(); frames.close(); resizeObserver.disconnect();
  };
}
