/* Chat FuelCenter (web): satu kolom gaya WhatsApp (daftar online full -> klik nama ->
 * percakapan full, tombol kembali), icon logo TTD kanan bawah + badge, panel dikecilin/ditutup
 * (tidak kebuka terus). Polling /api/chat/state = heartbeat online + pesan baru.
 * Admin/GL: semua FT login + penerimaan. Bongkaran: pilih admin/GL online. */
(function () {
  var open = false, mini = false, sel = null, view = "list", contacts = [], messages = [], timer = null, busy = false, lastSig = "", lastErr = "";
  var root, fab, badge, panel, listEl, msgEl, inputEl, titleEl, backEl, footEl;

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function jam(at) { try { return new Date(at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }); } catch (e) { return ""; } }
  function loggedIn() {
    return typeof S !== "undefined" && S.token && !(S.user && String(S.user.role || "").toUpperCase() === "OPERATOR") && !document.getElementById("app").classList.contains("hidden");
  }
  function api(path, opt) {
    opt = opt || {};
    return fetch(path, { method: opt.method || "GET",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + S.token },
      body: opt.body ? JSON.stringify(opt.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; }); });
  }

  function build() {
    var st = document.createElement("style");
    st.textContent =
      "#fcChatFab{position:fixed;right:18px;bottom:18px;z-index:1200;width:56px;height:56px;border-radius:50%;border:2px solid #fff;" +
      "background:#E3141B;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}" +
      "#fcChatFab img{width:38px;height:34px;object-fit:contain;background:#fff;border-radius:50%;padding:2px}" +
      "#fcChatBadge{position:absolute;top:-4px;right:-4px;min-width:20px;height:20px;border-radius:10px;background:#FFB300;color:#1A1414;" +
      "font:700 11px sans-serif;display:none;align-items:center;justify-content:center;padding:0 5px}" +
      "#fcChatPanel{position:fixed;right:18px;bottom:86px;z-index:1200;width:min(380px,calc(100vw - 24px));height:min(560px,calc(100vh - 110px));" +
      "background:var(--surface,#fff);color:var(--text,#111);border:1px solid var(--border,#ddd);border-radius:14px;overflow:hidden;" +
      "box-shadow:0 12px 40px rgba(0,0,0,.35);display:none;flex-direction:column;font-family:inherit}" +
      "#fcChatPanel.mini{height:auto}" +
      ".fcChatHead{background:#13235B;color:#fff;padding:10px 12px;display:flex;align-items:center;gap:8px}" +
      ".fcChatHead img{width:30px;height:27px;object-fit:contain;background:#fff;border-radius:50%;padding:1px}" +
      ".fcChatHead b{flex:1;font-size:15px}.fcChatHead button{background:none;border:0;color:#fff;font-size:18px;cursor:pointer;padding:2px 6px}" +
      "#fcChatList{flex:1;overflow-y:auto}" +
      ".fcChatC{display:flex;gap:8px;align-items:center;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--border,#eee);" +
      "padding:9px 12px;cursor:pointer;color:inherit}.fcChatC.sel{background:rgba(227,20,27,.08)}" +
      ".fcChatDot{width:10px;height:10px;border-radius:50%;background:#bbb;flex:none}.fcChatDot.on{background:#22c55e}" +
      ".fcChatC .nm{flex:1;min-width:0}.fcChatC .nm b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".fcChatC .nm small{display:block;color:var(--muted,#777);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
      ".fcChatUn{background:#E3141B;color:#fff;border-radius:9px;min-width:18px;height:18px;font:700 11px sans-serif;" +
      "display:flex;align-items:center;justify-content:center;padding:0 5px}" +
      "#fcChatMsgs{flex:1;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:6px;background:var(--bg,#f4f4f2)}" +
      ".fcChatM{max-width:82%;padding:7px 10px;border-radius:12px;font-size:13px;line-height:1.35;white-space:pre-wrap;word-break:break-word}" +
      ".fcChatM.me{align-self:flex-end;background:#E3141B;color:#fff;border-bottom-right-radius:3px}" +
      ".fcChatM.them{align-self:flex-start;background:var(--surface,#fff);border:1px solid var(--border,#ddd);border-bottom-left-radius:3px}" +
      ".fcChatM small{display:block;opacity:.75;font-size:10px;text-align:right;margin-top:2px}" +
      ".fcChatEmpty{color:var(--muted,#777);font-size:12px;text-align:center;padding:14px}" +
      ".fcChatFoot{display:flex;gap:8px;padding:10px;border-top:1px solid var(--border,#ddd)}" +
      ".fcChatFoot input{flex:1;border:1px solid var(--border,#ccc);border-radius:20px;padding:9px 14px;font-size:13px;" +
      "background:var(--surface,#fff);color:inherit;min-width:0}" +
      ".fcChatFoot button{background:#E3141B;color:#fff;border:0;border-radius:20px;padding:9px 16px;font-weight:700;cursor:pointer}" +
      ".fcChatFoot button:disabled{opacity:.5}" +
      "@media (max-width:900px){#fcChatFab{bottom:calc(var(--tabbar-h,60px) + 14px)}#fcChatPanel{bottom:calc(var(--tabbar-h,60px) + 82px)}}" +
      "body.md-field #fcChatFab{bottom:86px}body.md-field #fcChatPanel{bottom:154px}";
    document.head.appendChild(st);

    root = document.createElement("div"); root.id = "fcChatRoot";
    root.innerHTML =
      '<button type="button" id="fcChatFab" title="Chat Fuel Center" aria-label="Chat Fuel Center">' +
      '<img src="/img/qr-logo.svg" alt="Fuel Center"><span id="fcChatBadge"></span></button>' +
      '<div id="fcChatPanel" role="dialog" aria-label="Chat Fuel Center">' +
      '<div class="fcChatHead"><button type="button" id="fcChatBack" title="Kembali" aria-label="Kembali">←</button><img src="/img/qr-logo.svg" alt=""><b id="fcChatTitle">Fuel Center</b>' +
      '<button type="button" id="fcChatMini" title="Kecilin" aria-label="Kecilin">–</button>' +
      '<button type="button" id="fcChatClose" title="Tutup" aria-label="Tutup">×</button></div>' +
      '<div id="fcChatList"></div><div id="fcChatMsgs"></div>' +
      '<div class="fcChatFoot"><input id="fcChatInput" placeholder="Tulis pesan…" maxlength="1000">' +
      '<button type="button" id="fcChatSend">Kirim</button></div></div>';
    document.body.appendChild(root);
    fab = root.querySelector("#fcChatFab"); badge = root.querySelector("#fcChatBadge");
    panel = root.querySelector("#fcChatPanel"); listEl = root.querySelector("#fcChatList");
    msgEl = root.querySelector("#fcChatMsgs"); inputEl = root.querySelector("#fcChatInput");
    titleEl = root.querySelector("#fcChatTitle"); backEl = root.querySelector("#fcChatBack");
    footEl = root.querySelector(".fcChatFoot");

    fab.onclick = function () { open = !open; mini = false; draw(); if (open) poll(); };
    root.querySelector("#fcChatClose").onclick = function () { open = false; draw(); };
    root.querySelector("#fcChatMini").onclick = function () { mini = !mini; draw(); };
    backEl.onclick = function () { view = "list"; lastSig = ""; draw(); poll(); };
    root.querySelector("#fcChatSend").onclick = send;
    inputEl.addEventListener("keydown", function (e) { if (e.key === "Enter") send(); });
    listEl.addEventListener("click", function (e) {
      var b = e.target.closest("[data-chat-id]"); if (!b) return;
      sel = b.getAttribute("data-chat-id"); view = "chat"; mini = false; lastSig = ""; draw(); poll();
    });
  }

  /* icon tampil hanya dari status login, tidak menunggu poll API sukses:
   * di web penerimaan poll bisa gagal (migrasi/sesi) dan icon ikut hilang */
  function syncFab() {
    if (!root) return;
    var show = loggedIn();
    fab.style.display = show ? "flex" : "none";
    panel.style.display = show && open ? "flex" : "none";
  }
  function draw() {
    if (!root) return;
    syncFab();
    panel.classList.toggle("mini", mini);
    var total = contacts.reduce(function (a, c) { return a + (c.unread || 0); }, 0);
    badge.textContent = total > 99 ? "99+" : total;
    badge.style.display = total ? "flex" : "none";
    var cur = contacts.filter(function (c) { return c.id === sel; })[0];
    var inChat = view === "chat" && !!sel;
    titleEl.textContent = inChat && cur ? cur.nama : "Fuel Center";
    backEl.style.display = inChat && !mini ? "" : "none";
    listEl.style.display = mini || inChat ? "none" : "";
    msgEl.style.display = mini || !inChat ? "none" : "";
    footEl.style.display = mini || !inChat ? "none" : "";
    var shown = contacts.filter(function (c) { return c.online; }); // offline tidak tampil, riwayat tetap tersimpan
    listEl.innerHTML = shown.length ? shown.map(function (c) {
      return '<button type="button" class="fcChatC' + (c.id === sel ? " sel" : "") + '" data-chat-id="' + esc(c.id) + '">' +
        '<span class="fcChatDot' + (c.online ? " on" : "") + '"></span><span class="nm"><b>' + esc(c.nama) +
        ' <small style="display:inline">' + esc(c.label) + (c.online ? " · online" : " · offline") + "</small></b>" +
        "<small>" + esc(c.last || "Belum ada pesan") + "</small></span>" +
        (c.unread ? '<span class="fcChatUn">' + c.unread + "</span>" : "") + "</button>";
    }).join("") : '<div class="fcChatEmpty">' + (lastErr ? "Chat belum jalan: " + esc(lastErr) : "Belum ada yang online.") + "</div>";
    msgEl.innerHTML = messages.length ? messages.map(function (m) {
          return '<div class="fcChatM ' + (m.mine ? "me" : "them") + '">' + esc(m.body) +
            "<small>" + jam(m.at) + (m.mine && m.read ? " ✓✓" : "") + "</small></div>";
        }).join("") : '<div class="fcChatEmpty">Belum ada pesan. Tulis di bawah.</div>';
    msgEl.scrollTop = msgEl.scrollHeight;
  }

  function poll() {
    syncFab();
    if (busy || !loggedIn()) return;
    busy = true;
    var q = "/api/chat/state?source=web" + (sel && view === "chat" ? "&with=" + encodeURIComponent(sel) : "");
    api(q).then(function (j) {
      if (lastErr) { lastErr = ""; lastSig = ""; }
      var sig = JSON.stringify([j.contacts || [], sel && view === "chat" ? (j.messages || []) : null, sel, view]);
      if (sig === lastSig) { syncFab(); return; } // data sama: jangan gambar ulang (layar gerak)
      lastSig = sig;
      contacts = j.contacts || [];
      if (sel && !contacts.some(function (c) { return c.id === sel; })) { sel = null; view = "list"; messages = []; }
      else if (sel && view === "chat") messages = j.messages || [];
      draw();
    }).catch(function (e) { syncFab();
      /* gagal poll (migrasi belum / sesi ditolak) harus kelihatan beda dari daftar kosong,
       * kalau tidak orang mengira tidak ada yang online padahal chat-nya yang belum jalan */
      var m = (e && e.message) || "tidak bisa hubungi server";
      if (m !== lastErr) { lastErr = m; draw(); }
    })
      .then(function () { busy = false; });
  }

  function send() {
    var body = inputEl.value.trim();
    if (!sel || !body) return;
    inputEl.value = "";
    api("/api/chat/messages", { method: "POST", body: { to: sel, body: body, source: "web" } })
      .then(function () { poll(); })
      .catch(function (e) { inputEl.value = body; if (typeof toast === "function") toast("⚠ " + e.message, 5000); });
  }

  function start() {
    if (!document.body) return setTimeout(start, 300);
    build(); draw();
    timer = setInterval(function () { if (!document.hidden) poll(); }, 15000); // hemat egress Supabase
    setTimeout(poll, 800);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });
    window.addEventListener("focus", poll);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
