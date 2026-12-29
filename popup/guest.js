// 손님 화면: 설문, 쿠폰, 상점 QR 촬영, 인증샷
import { guest, links } from "./api.js";
import { h, icn, time, clock, day, load, pass, cut, vert, three, outline, paintLight, COUPON, ASK } from "./ui.js";

const app = document.getElementById("app");
const COUNT = ["", "한\u00a0장", "두\u00a0장", "세\u00a0장"];
const put = {
  get(k, or = null) { try { return JSON.parse(localStorage.getItem(k)) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 저장이 막힌 브라우저 */ } }
};
const shots = {};                                    // 저장 공간이 없을 때를 위한 사진
const shot = id => shots[id] ?? put.get("popup-shot-" + id);

let slug, S, draft = {}, arrived = false, tick = 0, stopCam = () => {};

const size = t => "name" + (t.length > 24 ? " small" : t.length > 11 ? " mid" : "");
const title = (t, cls) => h("h1", { class: cls ?? size(t), tabIndex: -1 }, t);
function show(...parts) {
  stopCam(); clearInterval(tick);
  app.className = "";
  app.replaceChildren(...parts.flat().filter(Boolean));
  scrollTo(0, 0);
  app.querySelector("h1")?.focus({ preventScroll: true });
}
const btn = (label, onclick, props = {}) => h("button", { type: "button", class: "btn", onclick, ...props }, label);
// 입장권 한 장으로 된 화면: 위는 내용, 절취선 아래는 할 일
const ticket = (pal, cls, top, stub) => pass("article", { pal, class: "full " + cls }, h("div", { class: "sec" }, top), cut(), h("div", { class: "stub" }, stub));

// ---------- 안내와 오류 ----------

const TELL = {
  no_event: ["행사를 찾지 못했습니다", "입구에 있는 QR을 다시 찍어 주세요."],
  closed: ["설문이 끝났습니다", "이 행사는 지금 새 설문을 받지 않습니다."],
  not_ready: ["쿠폰을 준비하고 있습니다", "잠시 뒤에 다시 눌러 주세요. 답은 그대로 남아 있습니다."],
  offline: ["인터넷이 끊겼습니다", "연결을 확인하고 다시 눌러 주세요."],
  server: ["화면을 열지 못했습니다", "잠시 뒤에 다시 눌러 주세요."],
  not_store_qr: ["알 수 없는 QR입니다", "입구나 상점에 놓인 QR을 찍어 주세요."],
  home: ["입구의 QR을 찍어 주세요", "설문에 답하면 쿠폰을 바로 드립니다."]
};
function tell(code, again) {
  const [t, p] = TELL[code] ?? TELL.server;
  show(ticket("dawn", "reveal", [vert("CHECK-IN"), title(t, "q"), h("div", { class: "rule" }), h("p", { class: "lead" }, p)],
    again ? btn("다시 열기", again) : h("p", { class: "go", style: "margin: 0" }, "기다리고 있겠습니다.")));
}

// ---------- 들어오기 ----------

async function open() {
  const at = links.parse(location.hash);
  show(h("p", { class: "wait", role: "status" }, "여는 중"));
  try {
    if (at?.store) return await arrive(at.store);
    slug = at?.event ?? put.get("popup-last");
    if (!slug) return tell("home");
    S = await guest.start(slug);
    put.set("popup-last", slug);
    draft = put.get("popup-draft-" + slug, {});
    document.title = S.event.name;
    route(history.state);
  } catch (e) { tell(e.code, ["no_event", "closed", "not_store_qr"].includes(e.code) ? null : open); }
}

// 휴대폰 기본 카메라로 상점 QR을 찍어 들어온 경우
async function arrive(token) {
  const s = await guest.store(token);
  const last = put.get("popup-last");
  if (last !== s.slug) {
    return show(ticket("dawn", "reveal", [h("span", { class: "tag" }, s.store), vert("COUPON"), title("설문이 먼저입니다", "q"), h("div", { class: "rule" }),
      h("p", { class: "lead" }, `입구의 QR을 찍고 설문에 답하면 쿠폰을 드립니다. 이미 받으셨다면 그 화면에서 ${s.store} 쿠폰을 눌러 이 QR을 찍어 주세요.`)], h("p", { class: "go", style: "margin: 0" }, "입구에서 기다리고 있겠습니다.")));
  }
  slug = s.slug; S = await guest.start(slug);
  draft = put.get("popup-draft-" + slug, {});
  history.replaceState(null, "", "#e=" + slug);
  const c = S.coupons.find(x => x.store_id === s.store_id);
  if (!c || c.used_at) return route(null);
  const go = btn("지금 쿠폰 쓰기", async () => {
    if (go.disabled) return;
    go.disabled = true; msg.hidden = true;
    try { finish(c, await guest.useQr(c.id, token)); }
    catch (e) {
      if (e.code === "used") return finish(c, { used_at: e.info.used_at, used_by: "qr" });
      go.disabled = false; msg.hidden = false; msg.textContent = e.code === "offline" ? "인터넷이 끊겼습니다. 다시 눌러 주세요." : "쓰지 못했습니다. 다시 눌러 주세요.";
    }
  });
  const msg = h("p", { class: "say", role: "alert", hidden: true });
  show(ticket(COUPON[S.coupons.indexOf(c) % 3], "reveal", [h("span", { class: "tag" }, "No." + three(S.no)), vert("COUPON"), h("p", { class: "hello" }, c.store), title(c.coupon), h("div", { class: "rule" }), h("p", { class: "ttl" }, S.event.name + "*"),
    h("p", { class: "lead" }, "한 번 쓰면 다시 쓸 수 없습니다. 인증샷도 남기려면 카메라로 찍어 주세요.")],
    [msg, go, btn("카메라로 찍으며 쓰기", () => go2({ v: "c", id: c.id }), { class: "btn white", style: "margin-top: 8px" })]));
}

// 뒤로 가기 단추가 앱처럼 움직이도록 화면마다 기록을 남김
function go2(state) { history.pushState(state, ""); route(state); }
function route(state) {
  if (!S) return;
  if (!S.answered) {
    if (!S.event.open) return tell("closed");
    if (!S.given) return tell("not_ready", open);
    return state?.v === "q" && S.event.questions[state.i] ? ask(state.i) : start();
  }
  const c = state?.v === "c" && S.coupons.find(x => x.id === state.id);
  if (!c) return list();
  c.used_at ? used(c) : camera(c);
}
addEventListener("popstate", e => { document.querySelector("dialog")?.remove(); route(e.state); });
addEventListener("hashchange", () => { if (links.parse(location.hash)?.event !== slug) open(); });

// ---------- 설문 ----------

function start() {
  const n = Math.min(S.given, 3), qs = S.event.questions.length;
  show(ticket("dawn", "reveal", [h("span", { class: "tag" }, "No." + three(S.no)), vert("CHECK-IN"), h("p", { class: "hello" }, "환영합니다,"), title(S.event.name), h("div", { class: "rule" }),
      h("div", { class: "grid" }, h("div", {}, h("span", {}, "질문"), h("b", {}, `${qs}개`)), h("div", { class: "r" }, h("span", {}, "할인쿠폰"), h("b", {}, COUNT[n]))),
      h("p", { class: "lead" }, `당신은 ${S.event.name}의 ${S.no}번째 손님입니다.`)],
      [h("p", { class: "go" }, qs ? "몇 가지 질문에 답하면\n쿠폰을 드립니다." : "준비한 쿠폰을 드립니다."), qs ? btn("설문 시작하기", () => go2({ v: "q", i: 0 })) : btn("쿠폰 받기", send)]),
    h("p", { class: "foot" }, "이름과 전화번호는 묻지 않습니다. 답은 행사를 준비하는 데만 씁니다."));
}

let shownAt = 0;
function ask(i, warn) {
  const Q = S.event.questions, q = Q[i], last = i === Q.length - 1;
  const has = () => (draft[q.id] ?? []).some(x => x.trim());
  const save = v => { draft[q.id] = v; put.set("popup-draft-" + slug, draft); label(); };
  const next = () => {
    if (q.required && !has() && (q.type === "text" || q.options.length)) {
      say.textContent = q.type === "text" ? "답을 적어 주세요" : q.type === "many" ? "하나 이상 골라 주세요" : "하나를 골라 주세요"; say.hidden = false; return;
    }
    last ? send() : go2({ v: "q", i: i + 1 });
  };
  const go = btn("", next), say = h("p", { class: "say", role: "alert", hidden: !warn }, warn ?? "");
  const label = () => {
    say.hidden = true;
    go.textContent = !has() && !q.required ? "건너뛰기" : last ? "쿠폰 받기" : "다음 질문";
  };
  let body;
  if (q.type === "text") {
    body = h("textarea", { class: "write", maxLength: 200, "aria-label": q.q, placeholder: "여기에 적어 주세요", oninput: e => save([e.target.value]) });
    body.value = draft[q.id]?.[0] ?? "";
  } else {
    const many = q.type === "many";
    draft[q.id] = (draft[q.id] ?? []).filter(x => q.options.includes(x));
    const rows = q.options.map(o => h("button", { type: "button", class: "opt", role: many ? "checkbox" : "radio", "aria-checked": String(draft[q.id].includes(o)), onclick: () => {
      if (Date.now() - shownAt < 300) return;            // 앞 질문을 두 번 누른 손가락이 다음 질문까지 고르지 않게
      const now = draft[q.id];
      save(many ? (now.includes(o) ? now.filter(x => x !== o) : [...now, o]) : [o]);
      rows.forEach((r, k) => r.setAttribute("aria-checked", String(draft[q.id].includes(q.options[k]))));
      if (!many && !last) { const from = history.state; setTimeout(() => { if (history.state === from || history.state?.i === i) next(); }, 260); shownAt = Date.now(); }
    } }, h("span", {}, o)));
    body = h("div", { class: "opts", role: many ? "group" : "radiogroup", "aria-label": q.q }, rows);
  }
  const tip = q.type === "many" ? "여러 개 골라도 됩니다" : !q.required ? "답하지 않아도 됩니다" : "";
  show(ticket(ASK[i % ASK.length], "ask", [h("span", { class: "tag", role: "img", "aria-label": `질문 ${Q.length}개 가운데 ${i + 1}번째` }, `${i + 1} / ${Q.length}`), vert("CHECK-IN"), title(q.q, "q" + (q.q.length > 26 ? " small" : "")), tip && h("p", { class: "tip" }, tip), h("div", { class: "rule" }), body],
    [say, h("div", { class: "nav" }, h("button", { type: "button", class: "prev", "aria-label": "앞으로 돌아가기", onclick: () => history.back() }, icn("back")), go)]));
  label(); if (warn) say.hidden = false;
  shownAt = Date.now();
}

let sending = false;
async function send() {
  if (sending) return;
  sending = true;
  const b = app.querySelector(".nav .btn") ?? app.querySelector(".btn"); if (b) b.textContent = "쿠폰 받는 중";
  try {
    S = await guest.submit(slug, draft);
    put.del("popup-draft-" + slug);
    arrived = true;
    history.pushState(null, "");
    list();
  } catch (e) {
    const Q = S.event.questions, i = Q.length - 1;
    if (e.code === "missing") { const k = Q.findIndex(q => e.info.missing.includes(q.id)); if (k < 0) open(); else { history.replaceState({ v: "q", i: k }, ""); ask(k, "이 질문이 비어 있습니다"); } }
    else if (e.code === "closed") tell("closed");
    else if (e.code === "no_guest") open();
    else if (e.code === "not_ready") tell("not_ready", open);
    else if (i < 0) tell(e.code, open);
    else ask(i, e.code === "offline" ? "인터넷이 끊겼습니다. 다시 눌러 주세요." : "보내지 못했습니다. 다시 눌러 주세요.");
  } finally { sending = false; }
}

// ---------- 쿠폰 ----------

function list() {
  load("lib/jsqr.js").catch(() => {});
  const left = S.coupons.filter(c => !c.used_at).length, all = S.coupons.length;
  const head = arrived ? `쿠폰 ${COUNT[all]}이 도착했습니다` : !left ? "쿠폰을 모두 쓰셨습니다" : `쓸 수 있는 쿠폰이 ${COUNT[left]} 있습니다`;
  show(h("header", { class: "head reveal" }, title(head, ""), h("p", {}, left ? `당신은 ${S.event.name}의 ${S.no}번째 손님입니다. 상점에 도착하면 그 쿠폰을 눌러 주세요.` : "함께해 주셔서 고맙습니다.")),
    h("ul", { class: "list" }, S.coupons.map((c, i) => h("li", {}, coupon(c, i)))),
    h("p", { class: "foot", style: "margin-top: auto; padding-top: 24px" }, "이 화면에서 언제든 다시 열 수 있습니다. 손님 번호 " + S.no));
  arrived = false;
}
function coupon(c, i) {
  const pic = c.used_at && shot(c.id);
  return pass("button", { pal: COUPON[i % 3], class: "side coupon" + (c.used_at ? " used" : ""), type: "button", "aria-label": `${c.store} ${c.coupon}, ${c.used_at ? "사용 완료" : "쿠폰 열기"}`, onclick: () => go2({ v: "c", id: c.id }) },
    h("span", { class: "l" }, h("span", { class: "store" }, c.store), h("span", { class: "rule" }), h("span", { class: "worth" + (c.coupon.length > 9 ? " long" : "") }, c.coupon), c.used_at && h("small", {}, time(c.used_at) + " 사용")),
    cut(), h("span", { class: "r" }, pic ? h("img", { src: pic, alt: "" }) : vert(c.used_at ? "USED" : "COUPON")));
}

// ---------- 촬영 ----------

function camera(c) {
  const video = h("video", { playsInline: true, muted: true, autoplay: true, "aria-label": "카메라 화면" });
  video.setAttribute("playsinline", ""); video.setAttribute("muted", "");
  const note = h("p", { class: "note", role: "status" }), extra = h("button", { type: "button", class: "link main", hidden: true });
  const lens = h("div", { class: "lens" }, video, 
    h("button", { type: "button", class: "round", "aria-label": "쿠폰으로 돌아가기", onclick: () => history.state?.v === "c" ? history.back() : list() }, icn("back")));
  show(lens, h("div", { class: "panel" }, title(`${c.store}의 QR을 비춰 주세요`, ""), note,
    h("div", { class: "links" }, extra, h("button", { type: "button", class: "link", onclick: () => pin(c) }, "직원 암호로 쓰기"))));
  app.className = "cam";

  let live = true, stream = null, timer = 0, slow = 0, quiet = 0, seen = "";
  const say = (t, alert = false) => { note.textContent = t; note.className = "note" + (alert ? " alert" : ""); };
  const offer = (label, fn) => { extra.hidden = !label; extra.textContent = label ?? ""; extra.onclick = fn; };
  const calm = () => { say("찍히는 순간이 그대로 인증샷이 됩니다."); offer(); };
  const off = () => { clearTimeout(timer); clearTimeout(slow); stream?.getTracks().forEach(t => t.stop()); stream = null; };
  const vis = () => { if (!live) return; if (document.hidden) off(); else if (!stream && !busy) on(); };
  document.addEventListener("visibilitychange", vis);
  stopCam = () => { live = false; off(); document.removeEventListener("visibilitychange", vis); stopCam = () => {}; };
  let busy = false;

  async function on() {
    off(); calm();
    if (!navigator.mediaDevices?.getUserMedia) return say("이 브라우저에서는 카메라를 쓸 수 없습니다. 직원에게 암호를 부탁해 주세요.", true);
    try {
      const [s] = await Promise.all([navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 960 } } }), load("lib/jsqr.js")]);
      if (!live) return s.getTracks().forEach(t => t.stop());
      stream = s; video.srcObject = s; video.play().catch(() => {});
      slow = setTimeout(() => { if (live && !video.videoWidth) { say("화면이 안 나오면 새로 고쳐 주세요. 쿠폰은 그대로 있습니다.", true); offer("새로 고치기", () => location.reload()); } }, 4000);
      loop();
    } catch (e) {
      if (!live) return;
      if (e.name === "NotAllowedError") say("카메라가 꺼져 있습니다. 휴대폰 설정에서 카메라를 허용하거나, 직원에게 암호를 부탁해 주세요.", true);
      else say("카메라를 켜지 못했습니다. 다시 켜거나, 직원에게 암호를 부탁해 주세요.", true);
      offer("카메라 다시 켜기", on);
    }
  }
  const eye = document.createElement("canvas"), pen = eye.getContext("2d", { willReadFrequently: true });
  function loop() {
    if (!live || busy) return;
    if (video.videoWidth && !document.querySelector("dialog")) {
      if (extra.textContent === "새로 고치기") calm();
      const k = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
      eye.width = video.videoWidth * k; eye.height = video.videoHeight * k;
      pen.drawImage(video, 0, 0, eye.width, eye.height);
      const hit = globalThis.jsQR(pen.getImageData(0, 0, eye.width, eye.height).data, eye.width, eye.height, { inversionAttempts: "dontInvert" });
      if (hit?.data) return found(hit, k);
    }
    timer = setTimeout(loop, 110);
  }
  function found(hit, k) {
    if (hit.data === seen && Date.now() < quiet) { timer = setTimeout(loop, 110); return; }
    seen = hit.data; quiet = Date.now() + 2500;
    const at = links.parse(hit.data);
    if (!at?.store) {
      say(at ? `입구 QR입니다. ${c.store}에 놓인 QR을 찍어 주세요.` : "다른 QR입니다. 상점에 놓인 쿠폰 QR을 찍어 주세요.", true);
      timer = setTimeout(loop, 110); return;
    }
    busy = true;
    // 찍힌 순간의 화면을 그대로 멈춤
    const still = document.createElement("canvas"); still.width = video.videoWidth; still.height = video.videoHeight;
    still.getContext("2d").drawImage(video, 0, 0);
    const view = { w: lens.clientWidth, h: lens.clientHeight };
    const L = hit.location, pts = [L.topLeftCorner, L.topRightCorner, L.bottomRightCorner, L.bottomLeftCorner].map(p => ({ x: p.x / k, y: p.y / k }));
    video.after(still); off();
    navigator.vibrate?.(60);
    pay(at.store, still, pts, view, false);
  }
  async function pay(token, still, pts, view, retry) {
    say("쿠폰을 쓰는 중"); offer();
    try {
      const r = await guest.useQr(c.id, token);
      await keepShot(c, still, pts, view, r.used_at);
      finish(c, r);
    } catch (e) {
      if (e.code === "used") {
        if (retry) await keepShot(c, still, pts, view, e.info.used_at);     // 처리는 됐는데 답만 못 받았던 경우
        return finish(c, { used_at: e.info.used_at, used_by: "qr" });
      }
      if (!live) return;
      if (e.code === "wrong_store" || e.code === "not_store_qr") {
        still.remove(); busy = false; await on(); quiet = Date.now() + 2500;
        return say(e.code === "wrong_store" ? `${e.info.store}의 QR입니다. 이 쿠폰은 ${c.store}에서 쓸 수 있습니다.` : "지금은 쓰지 않는 QR입니다. 상점 직원에게 알려 주세요.", true);
      }
      if (e.code === "no_coupon") return open();
      say(e.code === "offline" ? "인터넷이 끊겼습니다. 사진은 그대로 있으니 다시 보내 주세요." : "쿠폰을 쓰지 못했습니다. 다시 보내 주세요.", true);
      offer("다시 보내기", () => pay(token, still, pts, view, true));
    }
  }
  on();
}

function finish(c, r) {
  c.used_at = r.used_at; c.used_by = r.used_by;
  history.state?.v === "c" ? 0 : history.pushState({ v: "c", id: c.id }, "");
  used(c, true);
}

// ---------- 직원 암호 ----------

function pin(c) {
  const err = h("p", { class: "err", role: "alert" });
  const inp = h("input", { id: "pin", inputMode: "numeric", autocomplete: "off", maxLength: 4, pattern: "[0-9]*", oninput: async () => {
    inp.value = inp.value.replace(/\D/g, ""); if (inp.value) err.textContent = "";
    if (inp.value.length < 4) return;
    inp.readOnly = true; err.textContent = "확인하는 중";
    try { const r = await guest.usePin(c.id, inp.value); d.close(); finish(c, r); return; }
    catch (e) {
      if (e.code === "used") { d.close(); return finish(c, { used_at: e.info.used_at, used_by: "pin" }); }
      if (e.code === "locked") { c.locked = true; lock(); return; }
      err.textContent = e.code === "wrong_pin" ? `암호가 다릅니다. ${e.info.left}번 더 누를 수 있습니다.` : e.code === "offline" ? "인터넷이 끊겼습니다. 다시 눌러 주세요." : "확인하지 못했습니다. 다시 눌러 주세요.";
    }
    inp.readOnly = false; inp.value = ""; inp.focus();
  } });
  const lock = () => { inp.hidden = true; err.textContent = "여러 번 틀려서 암호로는 쓸 수 없습니다. 상점에 놓인 QR을 찍어 주세요."; };
  const d = h("dialog", { "aria-labelledby": "pin-t", onclose: () => d.remove(), onclick: e => { if (e.target === d) d.close(); } },
    h("div", { class: "pin" }, h("h2", { id: "pin-t" }, c.coupon), h("label", { for: "pin" }, `${c.store} 직원이 암호 네 자리를 눌러 주세요. 누르면 바로 쓴 쿠폰이 됩니다.`), inp, err,
      h("button", { type: "button", onclick: () => d.close() }, "닫기")));
  if (c.locked) lock();
  document.body.append(d); d.showModal(); inp.focus();
}

// ---------- 인증샷 ----------

const W = 900, H = 1500, PH = 1010;
function fit(g, text, max, from, min, face) { let s = from; do g.font = `${s}px ${face}`; while (g.measureText(text).width > max && (s -= 2) > min); return s; }
async function keepShot(c, still, pts, view, at) {
  try {
    const at2 = `${day(at)} ${time(at)}`, words = c.coupon + c.store + S.event.name + at2 + "사용 완료회차번째 손님";
    await Promise.race([document.fonts.load('40px "Pretendard"', words), new Promise(r => setTimeout(r, 1500))]);
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d"), X = 52, F = "Pretendard, sans-serif";
    g.fillStyle = "#0c0d10"; g.fillRect(0, 0, W, H);
    g.save(); g.clip(new Path2D(outline(W, H, PH, { r: 36, s: 20, gap: 61, n: 36 })));
    // 화면에 보이던 부분 가운데 QR이 들어오도록 자름
    const sw = still.width, sh = still.height, k = Math.max(view.w / sw, view.h / sh), vw = view.w / k, vh = view.h / k;
    const cw = Math.min(vw, vh * W / PH), ch = cw * PH / W;
    const mid = { x: pts.reduce((a, p) => a + p.x, 0) / 4, y: pts.reduce((a, p) => a + p.y, 0) / 4 };
    const clamp = (v, a, b) => Math.max(a, Math.min(v, b));
    const cx = clamp(mid.x - cw / 2, (sw - vw) / 2, (sw + vw) / 2 - cw), cy = clamp(mid.y - ch / 2, (sh - vh) / 2, (sh + vh) / 2 - ch);
    g.drawImage(still, cx, cy, cw, ch, 0, 0, W, PH);
    // QR은 쿠폰 색 표로 덮음: 사진을 나눠도 상점 QR이 새지 않게
    const z = W / cw, edge = Math.max(...pts.map((p, i) => Math.hypot(p.x - pts[(i + 1) % 4].x, p.y - pts[(i + 1) % 4].y))) * z;
    const s = clamp(edge * 1.16, 200, 620), a = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
    g.save(); g.beginPath(); g.rect(0, 0, W, PH); g.clip(); g.translate((mid.x - cx) * z, (mid.y - cy) * z); g.rotate(a);
    g.beginPath(); g.roundRect ? g.roundRect(-s / 2, -s / 2, s, s, s * .05) : g.rect(-s / 2, -s / 2, s, s); g.clip();
    paintLight(g, COUPON[S.coupons.indexOf(c) % 3], -s / 2, -s / 2, s, s);
    g.fillStyle = "#111214"; g.textAlign = "center"; g.textBaseline = "middle";
    fit(g, "사용 완료", s * .7, s * .16, 14, F); g.fillText("사용 완료", 0, -s * .03);
    g.font = `${s * .075}px ${F}`; g.fillText(time(at), 0, s * .13);
    g.restore();
    // 절취선 아래: 쿠폰과 같은 빛
    paintLight(g, COUPON[S.coupons.indexOf(c) % 3], 0, PH, W, H - PH);
    g.strokeStyle = "rgba(17,18,20,.28)"; g.lineWidth = 4; g.setLineDash([14, 11]); g.beginPath(); g.moveTo(X, PH); g.lineTo(W - X, PH); g.stroke(); g.setLineDash([]);
    g.fillStyle = "#111214"; g.textBaseline = "alphabetic"; g.textAlign = "left";
    fit(g, c.store, W - X * 2, 40, 20, F); g.fillText(c.store, X, PH + 96);
    g.letterSpacing = "-4px"; fit(g, c.coupon, W - X * 2, 104, 36, F); g.fillText(c.coupon, X, PH + 212); g.letterSpacing = "0px";
    g.fillRect(X, PH + 256, W - X * 2, 4);
    g.font = `32px ${F}`; g.textAlign = "right"; g.fillText(at2, W - X, PH + 320); const dw = g.measureText(at2).width;
    g.textAlign = "left"; g.transform(1, 0, -.18, 1, .18 * (PH + 320), 0); fit(g, S.event.name + "*", W - X * 2 - dw - 40, 38, 18, F); g.fillText(S.event.name + "*", X, PH + 320);
    g.restore();
    const url = cv.toDataURL("image/jpeg", .84);
    shots[c.id] = url; put.set("popup-shot-" + c.id, url);
  } catch { /* 사진을 못 만들어도 쿠폰은 정상으로 처리됨 */ }
}

function used(c, fresh = false) {
  const pic = shot(c.id), left = S.coupons.filter(x => !x.used_at).length;
  const now = h("p", {}), leave = () => history.state?.v === "c" ? history.back() : list();
  const top = h("div", { class: "bar" }, h("button", { type: "button", class: "round", "aria-label": "쿠폰으로 돌아가기", onclick: leave }, icn("back")), now);
  const hint = h("p", { class: "hint", role: "status", hidden: true });
  if (pic) show(top, h("h1", { tabIndex: -1, class: "sr" }, `${c.store} 쿠폰 사용 완료`), h("div", { class: "proof" + (fresh ? " fresh" : "") }, h("img", { src: pic, width: W, height: H, alt: `${c.store}에서 찍은 인증샷` })), hint,
      h("div", { class: "two" }, btn("저장하기", () => save(pic, c, hint)), btn("공유하기", () => share(pic, c, hint))));
  else show(top, ticket(COUPON[S.coupons.indexOf(c) % 3], fresh ? "reveal" : "", [h("span", { class: "tag" }, "No." + three(S.no)), vert("COUPON"), h("p", { class: "hello" }, c.store), title(c.coupon), h("div", { class: "rule" }), h("p", { class: "ttl" }, S.event.name + "*"),
      h("div", { class: "grid" }, h("div", {}, h("span", {}, "사용한 때"), h("b", {}, `${day(c.used_at)} ${time(c.used_at)}`)), h("div", { class: "r" }, h("span", {}, "NO."), h("b", { class: "no" }, three(S.no))))],
      [h("p", { class: "go" }, "고맙습니다. 쿠폰을 썼습니다."), btn("사용 완료", null, { disabled: true })]),
      left > 0 && h("div", { style: "padding-top: 14px" }, btn(`남은 쿠폰 ${COUNT[left]} 보기`, leave, { style: "background: #1b1d22" })));
  const run = () => { now.replaceChildren(`${time(c.used_at)} 사용 완료`, h("br"), "지금 " + clock()); }; run(); tick = setInterval(run, 1000);
}

const file = async (pic, c) => new File([await (await fetch(pic)).blob()], `${c.store} 인증샷.jpg`, { type: "image/jpeg" });
const hold = hint => { hint.textContent = "사진을 길게 누르면 저장할 수 있습니다."; hint.hidden = false; };
const inApp = /KAKAOTALK|Instagram|NAVER|FBA[NV]/i.test(navigator.userAgent), apple = /iPhone|iPad/.test(navigator.userAgent);
async function save(pic, c, hint) {
  if (apple && !inApp) return share(pic, c, hint);        // 아이폰은 공유 창의 '이미지 저장'이 사진첩으로 들어감
  if (inApp) return hold(hint);
  const url = URL.createObjectURL(await file(pic, c));
  h("a", { href: url, download: `${c.store} 인증샷.jpg` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  hint.textContent = "사진을 저장했습니다."; hint.hidden = false;
}
async function share(pic, c, hint) {
  try {
    const f = await file(pic, c);
    if (!navigator.canShare?.({ files: [f] })) return hold(hint);
    await navigator.share({ files: [f] });
  } catch (e) { if (e.name !== "AbortError") hold(hint); }
}

open();
