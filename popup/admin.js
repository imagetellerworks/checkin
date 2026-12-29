// 클라이언트 관리 화면: 상점과 쿠폰, 설문, QR 인쇄, 결과, 설정
import { client, links } from "./api.js";
import { h, icn, time, day, load, pass, cut, vert, COUPON } from "./ui.js";

const app = document.getElementById("app"), paper = document.getElementById("paper"), toastBox = document.getElementById("toast");
const QUESTIONS = [
  { id: "life", type: "one", required: true, q: "쉬는 날은 주로 어떻게 보내세요?", options: ["집에서 쉬기", "전시나 공연", "쇼핑", "야외 활동"] },
  { id: "visits", type: "one", required: true, q: "이곳은 몇 번째 방문이세요?", options: ["처음", "2~3번째", "4번째 이상"] },
  { id: "likes", type: "many", required: true, q: "요즘 관심사는 무엇인가요?", options: ["패션", "리빙", "음식", "뷰티", "문화예술"] },
  { id: "age", type: "one", required: true, q: "나이대를 알려 주세요", options: ["10대", "20대", "30대", "40대", "50대 이상"] },
  { id: "gender", type: "one", required: true, q: "성별을 알려 주세요", options: ["여성", "남성", "기타", "답하지 않음"] },
  { id: "area", type: "one", required: true, q: "어디에 사세요?", options: ["서울", "경기·인천", "그 외 지역", "해외"] }
];
const TYPES = { one: "하나 고르기", many: "여러 개 고르기", text: "직접 쓰기" };
const TABS = { shops: "상점", survey: "설문", qr: "QR", result: "결과", set: "설정" };
const SAY = {
  offline: "인터넷이 끊겼어요. 연결을 확인해 주세요.", server: "저장하지 못했어요. 잠시 뒤에 다시 해 주세요.",
  bad_login: "이메일이나 비밀번호가 달라요.", in_use: "이미 손님에게 쿠폰을 드린 상점이라 지울 수 없어요. 대신 '손님에게 드리기'를 꺼 주세요."
};
const say = e => SAY[e.code] ?? SAY.server;

let events = [], E = null, stores = [], tab = "shops", R = null, poll = 0;
const btn = (label, onclick, cls = "", props = {}) => h("button", { type: "button", class: "btn " + cls, onclick, ...props }, label);
const later = (fn, ms) => { let t; const f = () => { clearTimeout(t); t = setTimeout(f.now, ms); }; f.now = () => { clearTimeout(t); t = 0; return fn(); }; f.wait = () => t && f.now(); return f; };

let toastT;
function toast(text, label, fn) {
  clearTimeout(toastT);
  toastBox.replaceChildren(h("span", {}, text), h("button", { type: "button", onclick: () => { toastBox.hidden = true; fn?.(); } }, label ?? "닫기"));
  toastBox.hidden = false; toastT = setTimeout(() => { toastBox.hidden = true; }, label ? 9000 : 6000);
}

// 저장 상태를 머리줄에 보여 줌. 로그인이 끝났으면 로그인 화면으로
let saving = 0, failed = false;
const status = t => { const s = app.querySelector(".st"); if (s) s.textContent = t; };
async function save(fn, quiet) {
  saving++; status("저장하는 중");
  try { const v = await fn(); failed = false; return v; }
  catch (e) { failed = true; if (e.code === "login") login("시간이 지나 로그아웃됐어요. 다시 로그인해 주세요."); else if (!quiet) toast(say(e)); throw e; }
  finally { saving--; if (!saving) status(failed ? "저장 안 됨" : "모두 저장됨"); }
}
const tried = p => p.catch(() => {});
let pending = null;                                   // 아직 저장하지 않은 설문
addEventListener("beforeunload", e => { if (saving || pending) { pending?.now(); e.preventDefault(); } });

function ask(title, text, label, fn) {
  const d = h("dialog", { "aria-labelledby": "ask-t", onclose: () => d.remove() }, h("form", { method: "dialog" }, h("h2", { id: "ask-t" }, title), h("p", {}, text),
    h("div", { class: "row" }, btn(label, async () => { d.close(); await tried(save(fn)); }), btn("그대로 두기", () => d.close(), "line", { autofocus: true }))));
  document.body.append(d); d.showModal();
}

// 겹쳐 놓은 입장권 세 장
function fan(items) {
  return h("div", { class: "fan", "aria-hidden": "true" }, items.map(([pal, no, hi, n, tt, go], i) => {
    const x = [-1, 1, 0][i];
    return h("div", { class: "hold", style: `transform: translate(-50%, -50%) translateX(${x * 132}px) translateZ(${-Math.abs(x) * 120}px) rotateY(${-x * 24}deg)` },
      pass("div", { pal, class: "small" }, h("div", { class: "sec" }, h("span", { class: "tag" }, no), vert("CHECK-IN"), h("p", { class: "hi" }, hi), h("p", { class: "n" }, n), h("div", { class: "rl" }), h("p", { class: "tt" }, tt)), cut(), h("div", { class: "st" }, h("i", {}, go))));
  }));
}
const FAN = [["tender", "No.012", "채소 가게", "10% 할인", "주말 마켓*", "쿠폰 쓰기"], ["gentle", "No.012", "그릇 공방", "5% 할인", "주말 마켓*", "쿠폰 쓰기"], ["timeless", "No.012", "환영합니다,", "주말 마켓", "질문 6개, 쿠폰 세 장", "설문 시작하기"]];
const logo = () => h("span", { class: "logo" }, "Market ", h("em", {}, "Check"), "-in");

// ---------- 로그인 ----------

function login(msg = "") {
  clearInterval(poll); document.querySelector("dialog")?.remove(); document.title = "쿠폰 행사 관리";
  const err = h("p", { class: "err", role: "alert" }, msg), go = h("button", { class: "btn" }, "로그인하기");
  const id = h("input", { id: "id", type: "email", autocomplete: "username", required: true, inputMode: "email" }), pw = h("input", { id: "pw", type: "password", autocomplete: "current-password", required: true });
  app.replaceChildren(h("main", { class: "enter" }, fan(FAN), h("form", { onsubmit: async e => {
    e.preventDefault(); go.disabled = true; err.textContent = "";
    try { await client.login(id.value.trim(), pw.value); await boot(); }
    catch (x) { err.textContent = x.code === "server" ? "로그인하지 못했어요. 잠시 뒤에 다시 해 주세요." : say(x); go.disabled = false; pw.select(); }
  } }, h("h1", { class: "logo" }, "Market", h("br"), h("em", {}, "Check"), "-in"), h("p", { class: "in" }, "설문에 답한 손님에게", h("br"), "쿠폰을 건네는 티켓 데스크"), h("div", {}, h("label", { for: "id" }, "이메일"), id), h("div", {}, h("label", { for: "pw" }, "비밀번호"), pw), err, go,
    h("p", { class: "sub" }, "계정이 없거나 비밀번호를 잊으셨으면 행사 담당자에게 알려 주세요."))));
  id.focus();
}

async function boot() {
  if (!client.email()) return login();
  try { events = await client.events(); }
  catch (e) {
    if (e.code === "login") return login("다시 로그인해 주세요.");
    return app.replaceChildren(h("main", { class: "main" }, h("h1", {}, "행사를 불러오지 못했어요"), h("p", { class: "sub" }, e.code === "offline" ? SAY.offline : "잠시 뒤에 다시 해 주세요."), h("div", { class: "row after" }, btn("다시 불러오기", boot))));
  }
  let last; try { last = localStorage.getItem("popup-admin-event"); } catch { /* */ }
  if (!events.length) return first();
  await pick(events.find(e => e.id === last) ?? events[0]);
}

function first() {
  const f = makeForm();
  app.replaceChildren(h("main", { class: "enter" }, fan(FAN), h("div", {}, f)));
  f.querySelector("input").focus();
}
function makeForm(cancel) {
  const name = h("input", { id: "new", maxLength: 60, required: true, placeholder: "예: 12월 주말 마켓" }), go = h("button", { class: "btn" }, "행사 만들기");
  return h("form", { onsubmit: async e => {
    e.preventDefault(); if (!name.value.trim()) return name.focus(); go.disabled = true;
    try { const x = await save(() => client.addEvent(name.value.trim(), QUESTIONS)); events.unshift(x); cancel?.(); tab = "shops"; await pick(x); } catch { go.disabled = false; }
  } }, h(cancel ? "h2" : "h1", {}, cancel ? "새 행사 만들기" : "첫 행사를 만들어 주세요"), h("div", {}, h("label", { for: "new" }, "행사 이름"), name), h("p", { class: "sub" }, "손님에게 보이는 이름이에요. 기본 질문 6개가 함께 들어가고, 나중에 모두 고칠 수 있어요."),
    h("div", { class: "row" }, go, cancel && btn("닫기", cancel, "line")));
}
function newEvent() { const d = h("dialog", { onclose: () => d.remove() }, makeForm(() => d.close())); document.body.append(d); d.showModal(); }

async function pick(e) {
  await tried(Promise.resolve(pending?.now()));
  E = e; R = null;
  try { localStorage.setItem("popup-admin-event", e.id); } catch { /* */ }
  try { stores = await client.stores(e.id); }
  catch (x) { if (x.code === "login") return login("다시 로그인해 주세요."); toast(x.code === "offline" ? SAY.offline : "상점을 불러오지 못했어요.", "다시 불러오기", () => pick(e)); stores = []; }
  draw();
}

// ---------- 틀 ----------

const VIEW = {};
function draw() {
  clearInterval(poll); document.title = E.name + " 관리";
  const sel = h("select", { "aria-label": "행사 고르기", onchange: () => sel.value === "+" ? (sel.value = E.id, newEvent()) : pick(events.find(e => e.id === sel.value)) },
    events.map(e => h("option", { value: e.id, selected: e.id === E.id }, e.name)), h("option", { value: "+" }, "새 행사 만들기"));
  const main = h("main", { class: "main", id: "panel", role: "tabpanel", tabIndex: -1 });
  const tabs = Object.entries(TABS).map(([k, v], no) => h("button", { type: "button", role: "tab", "aria-selected": String(k === tab), "aria-controls": "panel", tabIndex: k === tab ? 0 : -1, onclick: async () => { await tried(Promise.resolve(pending?.now())); tab = k; draw(); app.querySelector("[aria-selected=true]").focus(); },
    onkeydown: e => { const i = tabs.indexOf(e.currentTarget), n = { ArrowRight: i + 1, ArrowLeft: i - 1 }[e.key]; if (n !== undefined) tabs.at(n % tabs.length).click(); } }, h("i", { "aria-hidden": "true" }, no + 1), v));
  app.replaceChildren(h("header", { class: "head" }, h("div", { class: "in-w" }, logo(), sel, h("span", { class: "st", role: "status" }), h("button", { type: "button", class: "btn line", onclick: () => window.open(links.entrance(E.slug), "_blank", "noopener") }, "손님 화면 열기"))),
    h("nav", { class: "tabs" }, h("div", { class: "in-w", role: "tablist", "aria-label": "관리 메뉴" }, tabs)), main);
  VIEW[tab](main);
  if (!E.is_open) main.prepend(h("p", { class: "closed" }, "새 설문을 받지 않는 상태예요. 설정에서 다시 열 수 있어요."));
  scrollTo(0, 0);
}

// ---------- 상점 ----------

const given = () => stores.filter(s => s.given);
const freshPin = () => { let p; do p = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, "0"); while (/^(\d)\1{3}$|^(0123|1234)$/.test(p) || stores.some(s => s.pin === p)); return p; };
const field = (label, input, cls) => { input.id ||= "f" + Math.random().toString(36).slice(2); return h("div", { class: cls }, h("label", { for: input.id }, label), input); };

VIEW.shops = main => {
  const reel = h("div", { class: "reel" }), text = h("p", { class: "sub" }), rows = h("div", { class: "shops" });
  const top = () => {
    const g = given();
    text.textContent = g.length ? `설문을 마친 손님은 모두 이 쿠폰 ${g.length}장을 받아요.` : "아래에서 '손님에게 드리기'를 켜면 여기에 나타나요. 한 장도 없으면 손님이 설문을 시작할 수 없어요.";
    reel.replaceChildren(...[0, 1, 2].map(i => g[i] ? h("div", { class: "hold" }, pass("div", { pal: COUPON[i], class: "side cell" }, h("div", { class: "l" }, h("b", {}, g[i].name), h("strong", {}, g[i].coupon)), cut(), h("div", { class: "r" }, vert("COUPON")))) : h("div", { class: "cell empty" }, "비어 있음")));
  };
  const row = s => {
    const keep = (key, inp, ok) => inp.addEventListener("change", async () => {
      const v = inp.value.trim(); inp.classList.toggle("bad", !ok(v));
      if (!ok(v)) return toast(key === "pin" ? "직원 암호는 숫자 네 자리로 적어 주세요." : "빈칸으로 둘 수 없어요.");
      if (v === s[key]) return;
      try { Object.assign(s, await save(() => client.saveStore(s.id, { [key]: v }))); top(); } catch { inp.classList.add("bad"); }
    });
    const name = h("input", { maxLength: 40, value: s.name }), cou = h("input", { maxLength: 60, value: s.coupon }), pin = h("input", { maxLength: 4, inputMode: "numeric", value: s.pin, autocomplete: "off" });
    keep("name", name, v => v); keep("coupon", cou, v => v); keep("pin", pin, v => /^\d{4}$/.test(v));
    const give = h("input", { type: "checkbox", checked: s.given, onchange: async () => {
      if (give.checked && given().length >= 3) { give.checked = false; return toast("쿠폰은 3장까지 드릴 수 있어요. 다른 상점을 먼저 꺼 주세요."); }
      try { Object.assign(s, await save(() => client.saveStore(s.id, { given: give.checked }))); top(); } catch { give.checked = s.given; }
    } });
    const el = h("div", { class: "shop", role: "group", "aria-label": s.name }, field("상점 이름", name), field("쿠폰 내용", cou, "c"), field("직원 암호", pin),
      h("label", { class: "give" }, give, "손님에게 드리기"),
      h("button", { type: "button", class: "tool", title: "상점 지우기", "aria-label": s.name + " 지우기", onclick: () => ask(`${s.name} 지우기`, "이 상점과 상점 QR이 사라져요. 이미 인쇄한 QR도 쓸 수 없게 됩니다.", "상점 지우기", async () => { await client.removeStore(s.id); stores = stores.filter(x => x !== s); el.remove(); top(); }) }, icn("bin")));
    return el;
  };
  const name = h("input", { maxLength: 40, placeholder: "예: 동네 빵집" }), cou = h("input", { maxLength: 60, placeholder: "예: 1,000원 할인" }), pin = h("input", { maxLength: 4, inputMode: "numeric", value: freshPin(), autocomplete: "off" });
  const err = h("p", { class: "err", role: "alert", hidden: true }), go = h("button", { class: "btn" }, "상점 추가하기");
  const add = h("form", { class: "shop add", onsubmit: async e => {
    e.preventDefault();
    const bad = !name.value.trim() ? [name, "상점 이름을 적어 주세요."] : !cou.value.trim() ? [cou, "쿠폰 내용을 적어 주세요."] : !/^\d{4}$/.test(pin.value) ? [pin, "직원 암호는 숫자 네 자리로 적어 주세요."] : null;
    err.hidden = !bad; if (bad) { err.textContent = bad[1]; return bad[0].focus(); }
    go.disabled = true;
    try {
      const s = await save(() => client.addStore(E.id, { name: name.value.trim(), coupon: cou.value.trim(), pin: pin.value, given: given().length < 3 }));
      stores.push(s); rows.append(row(s)); top(); name.value = cou.value = ""; pin.value = freshPin(); name.focus();
    } catch { /* 안내는 save가 함 */ } go.disabled = false;
  } }, h("h2", {}, "상점 추가"), field("상점 이름", name), field("쿠폰 내용", cou, "c"), field("직원 암호", pin), go, err);
  rows.append(...stores.map(row)); top();
  main.append(h("h1", {}, "손님이 받는 쿠폰"), text, reel, rows, add,
    h("p", { class: "sub after" }, "직원 암호는 상점 QR을 찍기 어려울 때 직원이 손님 휴대폰에 직접 누르는 번호예요. 그 상점에만 알려 주세요. 쿠폰 내용을 고치면 그 뒤에 받는 손님부터 바뀌어요."));
};

// ---------- 설문 ----------

VIEW.survey = main => {
  const Q = structuredClone(E.questions), box = h("div", { class: "qs" });
  const store = later(async () => {
    pending = null;
    const clean = Q.filter(q => q.q.trim()).map(q => ({ ...q, q: q.q.trim(), options: q.type === "text" ? [] : q.options }));
    if (JSON.stringify(clean) === JSON.stringify(E.questions)) return status("모두 저장됨");
    const at = E, x = await tried(save(() => client.saveEvent(at.id, { questions: clean }))); if (x) Object.assign(at, x);
  }, 900);
  const touch = () => { pending = store; status("저장하는 중"); store(); };
  const hint = q => q.type !== "text" && !q.options.length ? "선택지를 한 개 이상 적어 주세요" : "한 줄에 하나씩 적어 주세요";
  const move = (i, d) => { [Q[i], Q[i + d]] = [Q[i + d], Q[i]]; list(); touch(); box.children[i + d].querySelector(d < 0 ? ".up" : ".down").focus(); };
  function list() {
    box.replaceChildren(...Q.map((q, i) => {
      const text = h("input", { maxLength: 80, value: q.q, oninput: () => { q.q = text.value; touch(); }, placeholder: "예: 오늘 어떻게 오셨어요?" });
      const type = h("select", { onchange: () => { q.type = type.value; list(); touch(); } }, Object.entries(TYPES).map(([k, v]) => h("option", { value: k, selected: k === q.type }, v)));
      const lab = h("span", {}, "선택지: " + hint(q));
      const area = h("textarea", { rows: Math.max(3, q.options.length + 1), oninput: () => { q.options = [...new Set(area.value.split("\n").map(x => x.trim().slice(0, 40)).filter(Boolean))].slice(0, 20); lab.textContent = "선택지: " + hint(q); touch(); } });
      area.value = q.options.join("\n"); area.id = "o" + i;
      const req = h("input", { type: "checkbox", checked: q.required, onchange: () => { q.required = req.checked; touch(); } });
      return h("div", { class: "q", role: "group", "aria-label": `${i + 1}번 질문` }, h("span", { class: "no" }, i + 1),
        h("div", { class: "f" }, field("질문", text), field("답하는 방법", type), q.type !== "text" && h("div", { class: "full" }, h("label", { for: area.id }, lab), area), h("label", { class: "give full" }, req, "꼭 답해야 해요")),
        h("div", { class: "t" }, h("button", { type: "button", class: "tool up", title: "위로 옮기기", "aria-label": "위로 옮기기", disabled: i === 0, onclick: () => move(i, -1) }, icn("up")),
          h("button", { type: "button", class: "tool down", title: "아래로 옮기기", "aria-label": "아래로 옮기기", disabled: i === Q.length - 1, onclick: () => move(i, 1) }, icn("down")),
          h("button", { type: "button", class: "tool", title: "질문 지우기", "aria-label": "질문 지우기", onclick: () => { Q.splice(i, 1); list(); touch(); toast("질문을 지웠어요.", "되돌리기", () => { Q.splice(i, 0, q); if (tab === "survey" && box.isConnected) list(); touch(); }); } }, icn("bin"))));
    }));
  }
  list();
  main.append(h("h1", {}, "설문 질문"), h("p", { class: "sub" }, "고치면 바로 저장되고, 그 뒤에 화면을 여는 손님부터 새 질문이 보여요. 행사 중에는 되도록 바꾸지 않는 것이 좋아요."), box,
    h("div", { class: "row after" }, btn("질문 추가하기", () => { Q.push({ id: "q" + Date.now().toString(36), type: "one", required: true, q: "", options: [] }); list(); box.lastChild.querySelector("input").focus(); })));
};

// ---------- QR ----------

function qr(text) {
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(); let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR"><path d="${d}" fill="#000"/></svg>`;
}
const fitted = t => t.length > 22 ? "s" : t.length > 12 ? "m" : "";
function sheet(size, pal, tag, word, name, line, url, go) {
  return h("div", { class: "sheet" }, pass("div", { pal, class: size }, h("div", { class: "a" }, h("span", { class: "tag" }, tag), vert(word), h("p", { class: "w" }, E.name), h("h3", { class: fitted(name) }, name), h("div", { class: "rl" }), h("p", { class: "tt" }, line)), cut(), h("div", { class: "b" }, h("div", { class: "qr", html: qr(url) }), h("p", {}, go))));
}
const enterSheet = size => sheet(size, "peaceful", "입구", "CHECK-IN", "어서 오세요", `설문에 답하면 쿠폰${given().length ? " " + ["", "한", "두", "세"][Math.min(given().length, 3)] + "\u00a0장" : ""}을 드립니다.`, links.entrance(E.slug), "휴대폰 카메라로 이 QR을 찍어 주세요.");
const shopSheet = (size, s, i) => sheet(size, COUPON[i % 3], "쿠폰 쓰는 곳", "COUPON", s.name, s.given ? s.coupon : "쿠폰을 쓰실 수 있습니다.", links.store(s.token), "받은 쿠폰을 열고 이 QR을 찍어 주세요.");
async function print(sheets) { paper.replaceChildren(...sheets); await document.fonts.ready; await new Promise(r => setTimeout(r, 200)); window.print(); }

VIEW.qr = main => {
  const all = [["입구", enterSheet], ...stores.map((s, i) => [s.name, size => shopSheet(size, s, i)])];
  const url = links.entrance(E.slug);
  main.append(h("h1", {}, "QR 인쇄"), h("p", { class: "sub" }, "A4 한 장에 하나씩 나와요. 입구 QR은 들어오는 곳에, 상점 QR은 그 상점 계산대에 놓아 주세요."),
    h("div", { class: "row after" }, btn(`모두 인쇄하기 (${all.length}장)`, () => print(all.map(x => x[1]("huge")))), btn("입구 주소 복사하기", async () => { try { await navigator.clipboard.writeText(url); toast("주소를 복사했어요."); } catch { prompt("이 주소를 복사해 주세요", url); } }, "line")),
    h("div", { class: "sheets" }, all.map(([n, f]) => h("div", {}, h("div", { class: "mini" }, f("small")), btn(`${n} QR 인쇄하기`, () => print([f("huge")]), "line")))),
    !stores.length && h("p", { class: "sub after" }, "상점을 추가하면 상점 QR이 여기에 생겨요."));
};

// ---------- 결과 ----------

VIEW.result = main => {
  const box = h("div", {}, h("p", { class: "sub" }, "불러오는 중"));
  let more = 10, asked = 0;
  const get = async () => {
    const at = E, me = ++asked;
    try { const r = await client.result(at.id); if (me !== asked || at !== E || !box.isConnected) return; R = r; paint(); status(time(Date.now()) + " 기준"); }
    catch (e) { if (e.code === "login") return login("다시 로그인해 주세요."); if (!R) box.replaceChildren(h("p", { class: "err" }, e.code === "offline" ? SAY.offline : "결과를 불러오지 못했어요."), btn("다시 불러오기", get)); else status("새로 불러오지 못했어요"); }
  };
  const bar = (name, n, all, right) => h("div", { class: "meter" }, h("p", {}, h("span", {}, name), h("span", {}, right)), h("i", { style: `--v: ${all ? n / all * 100 : 0}%` }));
  function paint() {
    const done = R.guests.filter(g => g.answered_at), used = R.coupons.filter(c => c.used_at).sort((a, b) => b.used_at.localeCompare(a.used_at));
    if (!R.guests.length) return box.replaceChildren(h("p", { class: "sum" }, "아직 들어온 손님이 없어요"), h("p", { class: "sub" }, "손님이 입구 QR을 찍으면 여기에 바로 나타나요. '손님 화면 열기'로 먼저 시험해 보세요."));
    const shops = new Map(); for (const c of R.coupons) { const k = c.store_id, v = shops.get(k) ?? { name: stores.find(s => s.id === k)?.name ?? c.store, all: 0, used: 0 }; v.all++; if (c.used_at) v.used++; shops.set(k, v); }
    const open = box.scrollHeight && scrollY;
    box.replaceChildren(
      h("p", { class: "sum" }, h("em", {}, `${R.guests.length}명`), "이 들어와 ", h("em", {}, `${done.length}명`), "이 설문을 마쳤고, 쿠폰 ", h("em", {}, `${R.coupons.length}장`), " 가운데 ", h("em", {}, `${used.length}장`), "을 썼어요"),
      h("div", { class: "row after" }, btn("엑셀로 내려받기", sheet), btn("새로 불러오기", get, "line")),
      h("div", { class: "cols" },
        h("section", {}, h("h2", {}, "상점별 사용"), shops.size ? [...shops.values()].map(s => bar(s.name, s.used, s.all, `${s.all}장 중 ${s.used}장`)) : h("p", { class: "sub" }, "아직 드린 쿠폰이 없어요.")),
        h("section", {}, h("h2", {}, "최근에 쓴 쿠폰"), used.length ? h("ul", { class: "logs" }, used.slice(0, more).map(c => h("li", {}, h("div", {}, h("b", {}, `${c.store} ${c.coupon}`), h("small", {}, `손님 ${c.no}번, ${day(c.used_at)} ${time(c.used_at)}, ${c.used_by === "pin" ? "직원 암호" : "QR"}`)),
          h("button", { type: "button", onclick: () => ask("쿠폰 사용 되돌리기", `손님 ${c.no}번의 ${c.store} 쿠폰을 쓰기 전으로 돌려요. 손님은 다시 쓸 수 있게 됩니다.`, "사용 되돌리기", async () => { await client.undoCoupon(c.id); await get(); }) }, "되돌리기")))) : h("p", { class: "sub" }, "아직 쓴 쿠폰이 없어요."),
          used.length > more && h("button", { type: "button", class: "more", onclick: () => { more += 30; paint(); } }, "더 보기")),
        E.questions.map(q => {
          const got = done.map(g => g.answers?.[q.id] ?? []).filter(a => a.length);
          if (q.type === "text") return h("section", {}, h("h2", {}, q.q), got.length ? h("ul", { class: "words" }, got.slice(-20).reverse().map(a => h("li", {}, a[0]))) : h("p", { class: "sub" }, "아직 답이 없어요."), got.length > 20 && h("p", { class: "sub" }, "최근 20개예요. 전체는 엑셀에 있어요."));
          const names = [...new Set([...q.options, ...got.flat()])];
          return h("section", {}, h("h2", {}, q.q), names.map(o => { const n = got.filter(a => a.includes(o)).length; return bar(o, n, got.length, `${n}명, ${got.length ? Math.round(n / got.length * 100) : 0}%`); }));
        })));
    if (open) scrollTo(0, open);
  }
  async function sheet() {
    try { await load("../lib/xlsx.full.min.js"); } catch { return toast(SAY.offline); }
    const X = globalThis.XLSX, full = t => t ? new Date(t).toLocaleString("ko-KR") : "", safe = s => /^[=+\-@]/.test(s) ? "'" + s : s;
    const shops = [...new Map(R.coupons.map(c => [c.store_id, stores.find(s => s.id === c.store_id)?.name ?? c.store]))];
    const by = Map.groupBy ? Map.groupBy(R.coupons, c => c.no) : R.coupons.reduce((m, c) => m.set(c.no, [...m.get(c.no) ?? [], c]), new Map());
    const wb = X.utils.book_new();
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["손님 번호", "들어온 때", "설문 마친 때", ...E.questions.map(q => q.q), ...shops.map(s => s[1] + " 쿠폰")],
      ...R.guests.map(g => [g.no, full(g.at), full(g.answered_at), ...E.questions.map(q => safe((g.answers?.[q.id] ?? []).join(", "))), ...shops.map(([id]) => { const c = by.get(g.no)?.find(c => c.store_id === id); return c ? c.used_at ? "사용 " + full(c.used_at) : "안 씀" : ""; })])]), "손님별");
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["상점", "쿠폰", "드린 수", "쓴 수"], ...shops.map(([id, n]) => { const c = R.coupons.filter(c => c.store_id === id); return [safe(n), safe(c[0].coupon), c.length, c.filter(x => x.used_at).length]; })]), "상점별");
    X.writeFile(wb, `${E.name.replace(/[\\/:*?"<>|]/g, " ")} 결과.xlsx`);
  }
  main.append(h("h1", {}, "결과"), box);
  if (R) paint();
  get(); poll = setInterval(() => { if (!document.hidden && !document.querySelector("dialog")) get(); }, 30000);
};

// ---------- 설정 ----------

VIEW.set = main => {
  const part = (t, p, ...body) => h("section", { class: "set" }, h("div", {}, h("h2", {}, t), h("p", { class: "sub" }, p)), h("div", { class: "do" }, body));
  const name = h("input", { maxLength: 60, value: E.name, "aria-label": "행사 이름", onchange: async () => {
    const v = name.value.trim(); if (!v) { name.value = E.name; return; } if (v === E.name) return;
    const x = await tried(save(() => client.saveEvent(E.id, { name: v }))); if (x) { Object.assign(E, x); draw(); } else name.value = E.name;
  } });
  const p1 = h("input", { type: "password", autocomplete: "new-password", minLength: 8, required: true }), msg = h("p", { class: "err", role: "status" }), user = h("input", { type: "email", autocomplete: "username", value: client.email(), hidden: true });
  main.append(h("h1", {}, "설정"),
    part("행사 이름", "손님 화면과 인쇄물에 나와요.", name),
    part("설문 받기", E.is_open ? "지금 새 손님을 받고 있어요. 닫아도 이미 받은 쿠폰은 계속 쓸 수 있어요." : "지금 새 손님을 받지 않아요. 이미 받은 쿠폰은 계속 쓸 수 있어요.",
      btn(E.is_open ? "설문 닫기" : "설문 다시 열기", async () => { const x = await tried(save(() => client.saveEvent(E.id, { is_open: !E.is_open }))); if (x) { Object.assign(E, x); draw(); } }, "")),
    part("시험 기록 지우기", "행사를 시작하기 전에, 시험해 본 손님과 쿠폰 기록을 모두 지워요. 질문과 상점은 남아요.",
      btn("손님 기록 지우기", () => ask("손님 기록 지우기", "이 행사의 설문 답과 쿠폰 기록이 모두 사라지고 되돌릴 수 없어요. 결과가 필요하면 먼저 엑셀로 내려받아 주세요.", "모두 지우기", async () => { await client.clearGuests(E.id); R = null; toast("손님 기록을 지웠어요."); }), "line")),
    part("비밀번호 바꾸기", `${client.email()} 계정의 비밀번호예요.`, h("form", { onsubmit: async e => {
      e.preventDefault(); msg.textContent = "";
      try { await save(() => client.changePassword(p1.value), true); p1.value = ""; msg.textContent = "비밀번호를 바꿨어요."; } catch (x) { msg.textContent = x.info?.status === 422 ? "다른 비밀번호로 해 주세요. 지금 것과 같거나 너무 쉬워요." : say(x); }
    } }, user, field("새 비밀번호 (8자 이상)", p1), h("button", { class: "btn" }, "비밀번호 바꾸기"), msg)),
    part("로그아웃", "여럿이 쓰는 컴퓨터라면 끝나고 꼭 로그아웃해 주세요.", btn("로그아웃하기", async () => { await client.logout(); login(); }, "line")),
    part("행사 지우기", "상점, 질문, 결과까지 모두 사라져요.", btn("행사 지우기", () => ask(`${E.name} 지우기`, "이 행사의 상점, 질문, 손님 기록이 모두 사라지고 되돌릴 수 없어요. 인쇄한 QR도 쓸 수 없게 됩니다.", "행사 지우기", async () => { await client.removeEvent(E.id); events = events.filter(x => x !== E); events.length ? await pick(events[0]) : first(); }), "line")));
};

boot();
