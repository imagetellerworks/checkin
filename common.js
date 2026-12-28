/* 공용 기능 — 담당자는 고칠 필요 없습니다. 모든 설정은 대시보드(index.html)에서 합니다. */
(function () {

  // 대시보드에서 아무것도 바꾸지 않았을 때의 기본값
  const DEFAULTS = {
    id: "my-event",
    channelSecret: "",
    mode: "online",            // online = 휴대폰→극장 화면, local = 같은 브라우저 탭끼리(리허설)
    ticketUrl: "",
    title: "행사 이름",
    subtitle: "",
    venue: "행사장",
    sessions: [{ label: "1회차", time: "", start: 101, seats: 30 }],
    ticket: {
      hello: "환영합니다,",
      lead: "당신은 {title}의\n{no}번째 손님입니다.",
      go: "입구에 도착하면\n아래 버튼을 눌러 입장하세요.",
      button: "입장하기",
      done: "입장 완료",
      after: "안으로 들어오세요. 기다리고 있었어요.",
      foot: "이 화면이 입장권입니다 · 행사 중 다시 열 수 있어요",
      askName: "입장권을 만들기 위해\n이름을 알려주세요.",
      bgUrl: "", bgLocal: false,   // 배경 이미지: 주소(관객 휴대폰에서 보임) 또는 이 컴퓨터에 올린 이미지(미리보기용)
      mode: "button",           // button = 관객이 입장하기를 누름, qr = 관객이 QR을 보여 주고 스태프가 데스크에서 출력
      qrGo: "입구에서 스태프에게\n이 화면을 보여 주세요."
    },
    wide: { width: 1920, height: 1080, text: "환영합니다, {name} 님,\n오늘 함께해 주셔서 고맙습니다!", fontSize: 110 },
    idle: { page: "", bgUrl: "", bgLocal: false, overlay: 35, blur: 0, titleSeconds: 15, replay: true, replaySeconds: 8, verses: ["오늘 이 자리에\n와 주셔서 고맙습니다."] },
    timing: { entryDelay: 5, wideHold: 16.5 },
    colors: {
      brand: "#2c00ff",
      // 모바일 입장권 그라데이션(라벤더·하늘·분홍·노랑·파랑)에서 뽑은 색: 바탕 · 글씨 · 이름
      themes: [["#f6d9ff", "#111214", "#d6237f"], ["#d9f4ff", "#111214", "#2a1bb8"], ["#fff27a", "#111214", "#4a60d5"],
               ["#ff5fa8", "#111214", "#ffffff"], ["#4a60d5", "#ffffff", "#fff27a"], ["#111214", "#f6d9ff", "#5fdcff"]],
      idleBg: "#111214", idleText: "#f6d9ff"
    },
    resetCode: "1",
    roster: {}                 // 데스크 링크에만 담김: { "101": "홍길동" }
  };

  const isObj = v => v && typeof v === "object" && !Array.isArray(v);
  function merge(a, b) {
    if (!isObj(b)) return b === undefined ? clone(a) : clone(b);
    const out = isObj(a) ? clone(a) : {};
    for (const k in b) out[k] = isObj(a && a[k]) && isObj(b[k]) ? merge(a[k], b[k]) : clone(b[k]);
    return out;
  }
  function clone(v) { return v === undefined ? v : JSON.parse(JSON.stringify(v)); }
  // 기본값과 다른 부분만 남김 (링크를 짧게)
  function diff(a, b) {
    if (isObj(a) && isObj(b)) {
      const out = {}; let any = false;
      for (const k in b) { const d = diff(a[k], b[k]); if (d !== undefined) { out[k] = d; any = true; } }
      return any ? out : undefined;
    }
    return JSON.stringify(a) === JSON.stringify(b) ? undefined : b;
  }

  // ---- 설정 ↔ 링크 문자열 (압축 + base64url)
  const b64 = bytes => { let s = ""; bytes.forEach(x => s += String.fromCharCode(x)); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
  const unb64 = str => { str = str.replace(/-/g, "+").replace(/_/g, "/"); const s = atob(str + "===".slice((str.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };
  async function pipe(bytes, Stream) {
    const s = new Blob([bytes]).stream().pipeThrough(new Stream("deflate-raw"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function encode(obj) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    if ("CompressionStream" in self) { try { return "z" + b64(await pipe(raw, CompressionStream)); } catch (e) {} }
    return "j" + b64(raw);
  }
  async function decode(str) {
    if (!str) return null;
    try {
      const bytes = unb64(str.slice(1));
      const raw = str[0] === "z" ? await pipe(bytes, DecompressionStream) : bytes;
      return JSON.parse(new TextDecoder().decode(raw));
    } catch (e) { return null; }
  }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
    keys(p) { try { return Object.keys(localStorage).filter(k => k.startsWith(p)); } catch (e) { return []; } }
  };

  const W = {
    DEFAULTS, merge, diff, clone, encode, decode, store,
    E: null,

    // 주소의 "~설정" 부분을 읽고, 없으면 이 기기에 저장된 마지막 설정을 씀
    async load(role) {
      const h = decodeURIComponent(location.hash.slice(1));
      const i = h.indexOf("~");
      const head = i >= 0 ? h.slice(0, i) : h;
      let part = i >= 0 ? await decode(h.slice(i + 1)) : null;
      W.fromLink = !!part;
      if (part) { if (!W.preview) store.set("ew-cfg:" + role, JSON.stringify(part)); }
      else { try { part = JSON.parse(store.get("ew-cfg:" + role) || "null"); } catch (e) { part = null; } }
      W.E = merge(DEFAULTS, part || {});
      W.configured = !!part;
      W.head = head;
      W._chan();
      return W.E;
    },
    use(cfg) { W.E = merge(DEFAULTS, cfg || {}); W._chan(); return W.E; },
    _chan() {
      const E = W.E;
      const base = "https://ntfy.sh/" + E.id + "-" + E.channelSecret + "-";
      W.url = { gate: base + "gate", reset: base + "reset", config: base + "config", status: base + "status" };
      W.online = E.mode !== "local" && !W.preview;
      if (!W.bc && "BroadcastChannel" in self) W.bc = new BroadcastChannel("ew-local");
    },
    preview: new URLSearchParams(location.search).has("preview"),

    fill(t, v) { return String(t == null ? "" : t).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)); },
    vars(extra) { const E = W.E; return Object.assign({ title: E.title, venue: E.venue, subtitle: E.subtitle }, extra || {}); },

    get(k) { return store.get(W.E.id + ":" + k); },
    set(k, v) { return store.set(W.E.id + ":" + k, v); },
    del(k) { store.del(W.E.id + ":" + k); },

    session(no) { no = +no; return W.E.sessions.find(s => no >= s.start && no < s.start + s.seats) || null; },
    codes(s) { return Array.from({ length: s.seats }, (_, i) => String(s.start + i)); },

    // 초기화 번호가 바뀌면 이 행사의 입장 기록을 지움
    epoch(prefixes) {
      if (W.get("epoch") === String(W.E.resetCode)) return;
      prefixes.forEach(p => store.keys(W.E.id + ":" + p).forEach(store.del));
      W.set("epoch", String(W.E.resetCode));
    },

    // 실패하면 잠깐 기다렸다가 몇 번 더 보냄. W.lastError에 이유를 남김
    async send(kind, obj, tries) {
      const msg = JSON.stringify(Object.assign({ ev: W.E.id }, obj));
      if (W.bc) W.bc.postMessage({ kind, msg });
      if (W.preview) return true;
      if (!W.online) return !!W.bc;
      const waits = [0, 1500, 4000, 8000].slice(0, tries || 4);
      for (const ms of waits) {
        if (ms) await W.sleep(ms);
        try {
          const r = await fetch(W.url[kind], { method: "POST", body: msg });
          if (r.ok) { W.lastError = ""; return true; }
          W.lastError = r.status === 429 ? "busy" : "http" + r.status;
          if (r.status >= 400 && r.status < 500 && r.status !== 429) break;
        } catch (e) { W.lastError = navigator.onLine === false ? "offline" : "network"; }
      }
      return false;
    },
    errorText() {
      return { busy: "신호 서비스가 요청이 많아 잠시 막혔어요. 30초쯤 뒤 다시 눌러 주세요.",
               offline: "인터넷에 연결돼 있지 않아요. 와이파이나 데이터를 켜고 다시 눌러 주세요.",
               network: "신호 서비스에 닿지 않았어요. 인터넷 연결을 확인하고 다시 눌러 주세요." }[W.lastError]
        || "신호가 닿지 않았어요 (" + (W.lastError || "알 수 없음") + "). 다시 눌러 주세요.";
    },
    listen(kind, fn, onState) {
      const ok = m => { try { const d = JSON.parse(m); return !d.ev || d.ev === W.E.id; } catch (e) { return false; } };
      if (W.bc) W.bc.addEventListener("message", e => { if (e.data && e.data.kind === kind && ok(e.data.msg)) fn(e.data.msg); });
      if (W.preview) return;
      if (!W.online) { onState && onState("local"); return; }
      const es = new EventSource(W.url[kind] + "/sse");
      es.onopen = () => onState && onState("on");
      es.onerror = () => onState && onState("retry");
      es.onmessage = e => { try { const m = JSON.parse(e.data); if (m.event === "message" && ok(m.message)) fn(m.message); } catch (err) {} };
    },
    async recent(kind) {
      if (!W.online) return [];
      try {
        const r = await fetch(W.url[kind] + "/json?poll=1&since=24h", { cache: "no-store" });
        return (await r.text()).split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch (e) { return null; } })
          .filter(m => m && m.event === "message").map(m => m.message);
      } catch (e) { return []; }
    },

    // 대시보드가 보낸 새 설정을 받아 그 자리에서 적용 (긴 설정은 여러 조각으로 옴)
    onConfig(role, apply) {
      const parts = {};
      W.listen("config", async m => {
        let d; try { d = JSON.parse(m); } catch (e) { return; }
        if (!d || d.role !== role) return;
        const box = parts[d.v] || (parts[d.v] = []);
        box[d.i] = d.c;
        if (box.filter(x => x != null).length < d.n) return;
        const code = box.join(""); delete parts[d.v];
        if (code === W._lastCode) return;
        const part = await decode(code); if (!part) return;
        W._lastCode = code;
        store.set("ew-cfg:" + role, JSON.stringify(part));
        W.E = merge(DEFAULTS, part); W.configured = true; W.fromLink = true;
        apply(W.E, part);
      });
    },
    // 대시보드 쪽: 설정 조각을 보냄
    async pushConfig(role, code) {
      const size = 3000, n = Math.ceil(code.length / size), v = Date.now().toString(36) + role;
      let ok = true;
      for (let i = 0; i < n; i++) ok = (await W.send("config", { role, v, i, n, c: code.slice(i * size, (i + 1) * size) }, 1)) && ok;
      return ok;
    },

    sleep: ms => new Promise(r => setTimeout(r, ms)),
    fit(stage, w, h) {
      stage.style.width = w + "px"; stage.style.height = h + "px";
      W._fitF = () => { const s = Math.min(innerWidth / w, innerHeight / h); stage.style.transform = `translate(-50%,-50%) scale(${s})`; };
      if (!W._fitOn) { W._fitOn = true; addEventListener("resize", () => W._fitF()); }
      W._fitF();
    },
    async type(el, parts, speed, alive) {
      el.innerHTML = "";
      for (const [str, isName] of parts) {
        const span = document.createElement("span"); if (isName) span.className = "name";
        const caret = document.createElement("span"); caret.className = "caret";
        el.append(span, caret);
        for (const ch of str) {
          if (alive && !alive()) return false;
          span.textContent += ch;
          await W.sleep(ch === "\n" ? speed * 9 : (",.!?".includes(ch) ? speed * 5 : speed));
        }
        caret.remove();
      }
      const c = document.createElement("span"); c.className = "caret"; el.appendChild(c);
      return true;
    },
    parts(tpl, name, extra) {
      const t = W.fill(tpl, W.vars(Object.assign({}, extra, { name: "\u0000" })));
      const out = []; t.split("\u0000").forEach((s, i, a) => { if (s) out.push([s, 0]); if (i < a.length - 1) out.push([name, 1]); });
      return out;
    },
    qrSvg(text) {
      if (!self.qrcode) return "";
      const q = qrcode(0, "L"); q.addData(text); q.make();
      return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
    },
    // 배경 이미지: 이 컴퓨터(브라우저)의 IndexedDB에만 저장. 링크·신호로는 보내지 않음
    img: {
      _db() { return new Promise((ok, no) => { const r = indexedDB.open("ew-images", 1); r.onupgradeneeded = () => r.result.createObjectStore("i"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
      async _tx(mode, fn) { const db = await this._db(); return new Promise((ok, no) => { const tx = db.transaction("i", mode), q = fn(tx.objectStore("i")); tx.oncomplete = () => ok(q && q.result); tx.onerror = () => no(tx.error); }); },
      get(key) { return this._tx("readonly", s => s.get(key)).catch(() => null); },
      put(key, v) { return this._tx("readwrite", s => v ? s.put(v, key) : s.delete(key)).catch(() => {}); },
      bc: ("BroadcastChannel" in self) ? new BroadcastChannel("ew-img") : null
    },
    // 화면에 쓸 배경: 주소가 있으면 주소, 아니면 이 컴퓨터에 올린 이미지(preview면 preview 칸)
    async bgSrc(kind) {
      const E = W.E, o = E[kind] || {};
      if (o.bgUrl) return o.bgUrl;
      if (!o.bgLocal) return "";
      return (await W.img.get((W.preview ? "preview" : E.id) + ":" + kind)) || (await W.img.get(E.id + ":" + kind)) || "";
    },
    rand(n) { const a = "abcdefghjkmnpqrstuvwxyz23456789"; let s = ""; const r = crypto.getRandomValues(new Uint8Array(n)); r.forEach(x => s += a[x % a.length]); return s; }
  };
  window.EW = W;
})();
