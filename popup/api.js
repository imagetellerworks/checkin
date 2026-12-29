// 저장과 쿠폰 처리. 화면을 그리지 않으므로 UI를 바꿔도 이 파일은 그대로 씁니다.
// 쓰는 법: import { guest, client } from "./api.js"
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

// 코드(code)로 구분되는 오류. 화면은 err.code를 보고 문구를 고르면 됩니다.
//   offline, server, no_event, closed, not_ready, missing, no_guest, no_coupon, used, wrong_store, not_store_qr, wrong_pin, locked,
//   login(다시 로그인), bad_login(아이디나 비밀번호가 다름), in_use(쿠폰을 드린 상점이라 지울 수 없음)
export class ApiError extends Error {
  constructor(code, info = {}) { super(code); this.code = code; this.info = info; }
}

const box = {   // 저장이 막힌 브라우저에서도 멈추지 않게
  mem: {},
  get(k) { try { return localStorage.getItem(k); } catch { return this.mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { this.mem[k] = v; } },
  del(k) { try { localStorage.removeItem(k); } catch { delete this.mem[k]; } }
};

async function http(path, { method = "GET", body, token, prefer } = {}) {
  let res;
  try {
    res = await fetch(SUPABASE_URL + path, {
      method,
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }), ...(prefer && { Prefer: prefer }) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch { throw new ApiError("offline"); }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* JSON이 아닌 오류 화면 */ }
  if (!res.ok) throw new ApiError(res.status === 401 ? "login" : data?.code === "23503" ? "in_use" : "server", { status: res.status, ...data });
  return data;
}

// ---------- 손님 ----------

async function rpc(name, body) {
  const d = await http("/rest/v1/rpc/" + name, { method: "POST", body });
  if (d?.error) throw new ApiError(d.error, d);
  return d;
}
function device() {
  let d = box.get("popup-device");
  if (!d) {
    d = Array.from(crypto.getRandomValues(new Uint8Array(20)), b => b.toString(16).padStart(2, "0")).join("");
    box.set("popup-device", d);
  }
  return d;
}

export const guest = {
  // 셋 다 { no, answered, event: { name, open, questions }, given, coupons: [{ id, store_id, store, coupon, used_at, used_by, locked }] }
  start: slug => rpc("guest_start", { p_slug: slug, p_device: device() }),
  // answers: { 질문id: ["고른 답", ...] }
  submit: (slug, answers) => rpc("guest_submit", { p_slug: slug, p_device: device(), p_answers: answers }),
  // 둘 다 { used_at, used_by }
  useQr: (couponId, token) => rpc("guest_use_qr", { p_device: device(), p_coupon: couponId, p_token: token }),
  usePin: (couponId, pin) => rpc("guest_use_pin", { p_device: device(), p_coupon: couponId, p_pin: pin }),
  // { slug, store_id, store }
  store: token => rpc("guest_store", { p_token: token })
};

// ---------- QR 주소 ----------
// 휴대폰 기본 카메라로 찍어도 손님 화면이 열리도록 주소 형태로 만듦

export const links = {
  entrance: (slug, base = location.href) => new URL("./#e=" + slug, base).href,
  store: (token, base = location.href) => new URL("./#s=" + token, base).href,
  // 읽은 글자나 지금 주소에서 { event } 또는 { store }를 꺼냄. 다른 QR이면 null
  parse(text) {
    const m = /#(e|s)=([0-9a-z]{6,64})$/.exec(text);
    return m && (m[1] === "e" ? { event: m[2] } : { store: m[2] });
  }
};

// ---------- 클라이언트 ----------

const KEY = "popup-login";
let refreshing = null;
const saved = () => { try { return JSON.parse(box.get(KEY)); } catch { return null; } };
function keep(s) {
  box.set(KEY, JSON.stringify({ access: s.access_token, refresh: s.refresh_token, until: Date.now() + s.expires_in * 1000, email: s.user?.email }));
  return saved();
}
async function token() {
  const s = saved();
  if (!s) throw new ApiError("login");
  if (s.until - Date.now() > 60000) return s.access;
  // 여러 요청이 한꺼번에 와도 로그인 연장은 한 번만
  refreshing ??= http("/auth/v1/token?grant_type=refresh_token", { method: "POST", body: { refresh_token: s.refresh } })
    .then(keep, e => { if (e.code === "offline") throw e; box.del(KEY); throw new ApiError("login"); })
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}
const db = async (path, opt = {}) => http("/rest/v1/" + path, { ...opt, token: await token() });
const one = async (path, method, body) => {
  const rows = await db(path, { method, body, prefer: "return=representation" });
  if (!rows?.length) throw new ApiError("server", { message: "no row" });
  return rows[0];
};

export const client = {
  email: () => saved()?.email ?? null,   // 로그인하지 않았으면 null
  async login(email, password) {
    try { keep(await http("/auth/v1/token?grant_type=password", { method: "POST", body: { email, password } })); }
    catch (e) { throw e.info?.status === 400 ? new ApiError("bad_login") : e; }
  },
  async logout() {
    const s = saved(); box.del(KEY);
    if (s) await http("/auth/v1/logout?scope=local", { method: "POST", token: s.access }).catch(() => {});
  },
  changePassword: async password => { await http("/auth/v1/user", { method: "PUT", body: { password }, token: await token() }); },

  events: () => db("events?select=id,slug,name,questions,is_open,created_at&order=created_at.desc"),
  addEvent: (name, questions) => one("events", "POST", { name, questions }),
  saveEvent: (id, part) => one("events?id=eq." + id, "PATCH", part),          // part: { name, questions, is_open } 가운데 바꿀 것
  removeEvent: id => db("events?id=eq." + id, { method: "DELETE" }),          // 응답과 쿠폰까지 모두 지워짐

  stores: eventId => db("stores?select=id,name,coupon,pin,token,given&order=created_at,id&event_id=eq." + eventId),
  addStore: (eventId, s) => one("stores", "POST", { event_id: eventId, name: s.name, coupon: s.coupon, pin: s.pin, given: !!s.given }),
  saveStore: (id, part) => one("stores?id=eq." + id, "PATCH", part),
  removeStore: id => db("stores?id=eq." + id, { method: "DELETE" }),

  // { guests: [{ no, at, answered_at, answers }], coupons: [{ id, no, store_id, store, coupon, used_at, used_by }] }
  result: eventId => db("rpc/event_result", { method: "POST", body: { p_event: eventId } }),
  undoCoupon: id => db("rpc/coupon_undo", { method: "POST", body: { p_coupon: id } }),
  clearGuests: eventId => db("guests?event_id=eq." + eventId, { method: "DELETE" })   // 시험해 본 기록 지우기
};
