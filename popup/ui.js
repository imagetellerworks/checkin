// 두 화면이 같이 쓰는 작은 도구와 그림
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;          // 우리가 만든 그림에만 씀. 입력받은 글자는 넣지 않음
    else if (k in e && typeof v !== "string") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const svg = (box, inner, cls = "") => `<svg class="${cls}" viewBox="${box}" aria-hidden="true" focusable="false">${inner}</svg>`;
const line = (d, w = 3) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}"/>`;
export const icon = {
  back: svg("0 0 24 24", line("M15 5l-7 7 7 7", 1.6), "i"),
  up: svg("0 0 24 24", line("M6 14.5l6-6 6 6", 1.5), "i"),
  down: svg("0 0 24 24", line("M6 9.5l6 6 6-6", 1.5), "i"),
  bin: svg("0 0 24 24", line("M5 7.5h14M9.5 7.5V5h5v2.5M7 7.5l.8 12h8.4l.8-12", 1.5), "i")
};
export const icn = name => h("span", { class: "icn", html: icon[name] });

export const time = t => new Date(t).toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" });
export const clock = () => new Date().toLocaleTimeString("ko-KR");
export const day = t => { const d = new Date(t); return d.getMonth() + 1 + "." + d.getDate(); };
export const load = src => new Promise((ok, no) => {
  if (document.querySelector(`script[data-src="${src}"]`)?.dataset.done) return ok();
  const s = h("script", { src, "data-src": src });
  s.onload = () => { s.dataset.done = 1; ok(); };
  s.onerror = () => { s.remove(); no(new Error("load " + src)); };
  document.head.append(s);
});

// ---------- 입장권 ----------
// 색과 모양은 체크인시스템 소개 화면의 입장권 그대로. 빛망울 색은 [바탕, 빛 1, 빛 2, 빛 3]
const LIGHT = {
  dawn: null,                                         // 원래 모바일 입장권의 그라데이션 (base.css의 .pass)
  timeless: [[204, 214, 239], [133, 161, 230], [74, 96, 213], [250, 250, 250]],
  gentle: [[246, 203, 168], [225, 245, 168], [168, 183, 245], [246, 203, 168]],
  tender: [[240, 194, 211], [220, 163, 184], [204, 234, 179], [193, 222, 240]],
  buoyant: [[242, 228, 223], [227, 199, 178], [170, 203, 222], [120, 178, 200]],
  peaceful: [[222, 241, 223], [179, 216, 177], [221, 244, 139], [120, 180, 112]]
};
const SPOT = [["0% 34%", 110, 70], ["100% 12%", 95, 60], ["96% 98%", 90, 58], ["28% 74%", 80, 55]], SPOT_A = [.95, .9, .95, .55];
export const COUPON = ["timeless", "gentle", "tender"], ASK = ["timeless", "tender", "gentle", "buoyant", "peaceful"];
export function light(name) {
  const L = LIGHT[name]; if (!L) return "";
  return SPOT.map(([at, w, hh], i) => { const c = L[(i + 1) % 4].join(","); return `radial-gradient(${w}% ${hh}% at ${at}, rgba(${c},${SPOT_A[i]}) 0%, rgba(${c},0) 70%)`; })
    .concat(`linear-gradient(160deg, rgb(${L[0]}), rgb(${L[2]}) 140%)`).join(",");
}
// 캔버스에 같은 빛을 그림
export function paintLight(g, name, x, y, w, hh) {
  const L = LIGHT[name];
  g.save(); g.beginPath(); g.rect(x, y, w, hh); g.clip();
  const b = g.createLinearGradient(x, y, x + w * .5, y + hh * 1.4); b.addColorStop(0, `rgb(${L[0]})`); b.addColorStop(1, `rgb(${L[2]})`); g.fillStyle = b; g.fillRect(x, y, w, hh);
  SPOT.slice().reverse().forEach(([at, sw, sh], k) => {
    const i = 3 - k, c = L[(i + 1) % 4].join(","), [px, py] = at.split(" ").map(v => parseFloat(v) / 100);
    g.save(); g.translate(x + w * px, y + hh * py); g.scale(w * sw / 100, hh * sh / 100);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1); r.addColorStop(0, `rgba(${c},${SPOT_A[i]})`); r.addColorStop(.7, `rgba(${c},0)`); g.fillStyle = r; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore();
  });
  g.restore();
}
// 위아래 반원 홈과 절취선 높이의 양옆 노치. side면 눕힌 모양(홈은 양옆, 노치는 위아래)
export function outline(w, hh, cut, { r = 16, s = 9, gap = 27, n = 16, side = false } = {}) {
  if (side) [w, hh] = [hh, w];
  const p = side ? (x, y) => `${y} ${x}` : (x, y) => `${x} ${y}`, o = side ? 1 : 0, v = 1 - o;
  const cnt = Math.max(3, Math.floor((w - 2 * r - 12) / gap)), x0 = (w - (cnt - 1) * gap) / 2;
  let d = `M${p(r, 0)}`;
  for (let i = 0; i < cnt; i++) { const x = x0 + i * gap; d += ` L${p(x - s, 0)} A${s} ${s} 0 0 ${o} ${p(x + s, 0)}`; }
  d += ` L${p(w - r, 0)} A${r} ${r} 0 0 ${v} ${p(w, r)}` + (cut ? ` L${p(w, cut - n)} A${n} ${n} 0 0 ${o} ${p(w, cut + n)}` : "") + ` L${p(w, hh - r)} A${r} ${r} 0 0 ${v} ${p(w - r, hh)}`;
  for (let i = cnt - 1; i >= 0; i--) { const x = x0 + i * gap; d += ` L${p(x + s, hh)} A${s} ${s} 0 0 ${o} ${p(x - s, hh)}`; }
  return d + ` L${p(r, hh)} A${r} ${r} 0 0 ${v} ${p(0, hh - r)}` + (cut ? ` L${p(0, cut + n)} A${n} ${n} 0 0 ${o} ${p(0, cut - n)}` : "") + ` L${p(0, r)} A${r} ${r} 0 0 ${v} ${p(r, 0)} Z`;
}
const watch = new ResizeObserver(all => all.forEach(({ target: t }) => {
  const c = t.querySelector(".cut"), side = t.classList.contains("side"), w = t.offsetWidth, hh = t.offsetHeight;
  if (w && hh) t.style.clipPath = `path("${outline(w, hh, c && (side ? c.offsetLeft : c.offsetTop), t.classList.contains("huge") ? { r: 32, s: 17, gap: 52, n: 30 } : side || t.classList.contains("small") ? { r: 12, s: 6, gap: 18, n: 11, side } : {})}")`;
}));
export function pass(tag, { pal = "dawn", class: cls = "", ...props }, ...kids) {
  const e = h(tag, { class: "pass " + cls, ...props }, ...kids);
  if (LIGHT[pal]) e.style.background = light(pal);
  watch.observe(e); return e;
}
export const cut = () => h("div", { class: "cut" });
export const vert = (t, small) => h("span", { class: "vert", "aria-hidden": "true" }, t, small && h("small", {}, small));
export const three = n => String(n).padStart(3, "0");
