/* Chat Fuel Center di APK FUEL (disuntik tools/patch_fuelapk_chat.py ke modul root):
 * r=React, l=react-native, u.default=AsyncStorage. Icon logo TTD + badge,
 * panel satu kolom gaya WhatsApp (daftar online full -> klik nama -> percakapan full,
 * tombol kembali), bisa dikecilin/ditutup. Teman APK pilih admin, bongkaran admin/GL,
 * admin/GL semua FT login + penerimaan. Polling = online + pesan baru. */
function FCChat(props) {
  var session = props.session;
  var ft = (session && session.profile && session.profile.ft) || "";
  var oS = r.useState(false), open = oS[0], setOpen = oS[1];
  var mS = r.useState(false), mini = mS[0], setMini = mS[1];
  var cS = r.useState([]), contacts = cS[0], setContacts = cS[1];
  var sS = r.useState(null), sel = sS[0], setSel = sS[1];
  var gS = r.useState([]), msgs = gS[0], setMsgs = gS[1];
  var iS = r.useState(""), input = iS[0], setInput = iS[1];
  var eS = r.useState(""), err = eS[0], setErr = eS[1];
  var vS = r.useState("list"), view = vS[0], setView = vS[1];
  var selRef = r.useRef(null); selRef.current = sel;
  var viewRef = r.useRef("list"); viewRef.current = view;
  var busyRef = r.useRef(false);
  var lastRef = r.useRef("");
  var jwtRef = r.useRef(null);

  function jwtExp(t) {
    try {
      var p = String(t).split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      while (p.length % 4) p += "=";
      var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", out = "", i, n;
      for (i = 0; i < p.length; i += 4) {
        n = (chars.indexOf(p[i]) << 18) | (chars.indexOf(p[i + 1]) << 12) |
          ((p[i + 2] === "=" ? 0 : chars.indexOf(p[i + 2])) << 6) |
          (p[i + 3] === "=" ? 0 : chars.indexOf(p[i + 3]));
        out += String.fromCharCode((n >> 16) & 255);
        if (p[i + 2] !== "=") out += String.fromCharCode((n >> 8) & 255);
        if (p[i + 3] !== "=") out += String.fromCharCode(n & 255);
      }
      return JSON.parse(out).exp || 0;
    } catch (e) { return 0; }
  }
  function getJwt() {
    if (jwtRef.current && jwtExp(jwtRef.current) * 1000 > Date.now() + 60000)
      return Promise.resolve(jwtRef.current);
    return u.default.getItem("fuel.fcToken").then(function (t) {
      if (t && jwtExp(t) * 1000 > Date.now() + 60000) { jwtRef.current = t; return t; }
      if (!session || !session.token) throw new Error("Sesi FuelCenter tidak ada, login ulang.");
      return fetch("https://fuelppabib.web.id/api/auth/exchange", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ss6Token: session.token, siteId: "BIB" }),
      }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok || !j.token) throw new Error(j.error || "Gagal tukar token");
        jwtRef.current = j.token;
        u.default.setItem("fuel.fcToken", j.token).catch(function () {});
        return j.token;
      }); });
    });
  }
  function api(path, opt) {
    opt = opt || {};
    return getJwt().then(function (tok) {
      return fetch("https://fuelppabib.web.id/api" + path, {
        method: opt.method || "GET",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tok },
        body: opt.body ? JSON.stringify(opt.body) : undefined,
      }).then(function (res) { return res.json().catch(function () { return {}; }).then(function (j) {
        if (res.status === 401) { jwtRef.current = null; u.default.removeItem("fuel.fcToken").catch(function () {}); }
        if (!res.ok) throw new Error(j.error || ("HTTP " + res.status));
        return j;
      }); });
    });
  }
  function poll() {
    if (busyRef.current) return; busyRef.current = true;
    var q = "/chat/state?source=apk&ft=" + encodeURIComponent(ft) +
      (selRef.current && viewRef.current === "chat" ? "&with=" + encodeURIComponent(selRef.current) : "");
    api(q).then(function (j) {
      if (err) setErr("");
      var sig = JSON.stringify([j.contacts || [], selRef.current && viewRef.current === "chat" ? (j.messages || []) : null, viewRef.current]);
      if (sig === lastRef.current) return; // data sama: jangan render ulang (layar gerak)
      lastRef.current = sig;
      setContacts(j.contacts || []);
      if (selRef.current && viewRef.current === "chat") setMsgs(j.messages || []);
    }).catch(function (e) { setErr((e && e.message) || "tidak bisa hubungi server"); })
      .then(function () { busyRef.current = false; });
  }
  r.useEffect(function () {
    poll();
    var t = setInterval(poll, 4000);
    return function () { clearInterval(t); };
  }, []);
  var unread = contacts.reduce(function (a, c) { return a + (c.unread || 0); }, 0);
  var cur = contacts.filter(function (c) { return c.id === sel; })[0];
  function send() {
    var body = input.trim(); if (!sel || !body) return;
    setInput("");
    api("/chat/messages", { method: "POST", body: { to: sel, body: body, source: "apk", ft: ft } })
      .then(function () { poll(); })
      .catch(function (e) { setInput(body); l.Alert.alert("Chat", e.message || "Gagal kirim"); });
  }
  function jam(at) {
    try { return new Date(at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return ""; }
  }
  var ce = r.default.createElement;
  return ce(l.View, { style: { position: "absolute", right: 14, bottom: 84, zIndex: 999, alignItems: "flex-end" } },
    open ? ce(l.View, { style: { width: 330, maxWidth: "92%", height: mini ? undefined : 470, backgroundColor: "#fff",
        borderRadius: 14, overflow: "hidden", marginBottom: 10, borderWidth: 1, borderColor: "#ddd", elevation: 12 } },
      ce(l.View, { style: { backgroundColor: "#13235B", flexDirection: "row", alignItems: "center", padding: 10 } },
        view === "chat" && sel ? ce(l.Pressable, { onPress: function () { setView("list"); viewRef.current = "list"; lastRef.current = ""; poll(); },
            accessibilityLabel: "Kembali", style: { paddingHorizontal: 6 } },
          ce(l.Text, { style: { color: "#fff", fontSize: 20 } }, "←")) : null,
        ce(l.Image, { source: { uri: "__FC_LOGO_URI__" },
          style: { width: 30, height: 27, borderRadius: 15, backgroundColor: "#fff" }, resizeMode: "contain" }),
        ce(l.Text, { style: { color: "#fff", fontWeight: "bold", fontSize: 15, flex: 1, marginLeft: 8 }, numberOfLines: 1 },
          view === "chat" && cur ? cur.nama : "Fuel Center"),
        ce(l.Pressable, { onPress: function () { setMini(!mini); }, style: { paddingHorizontal: 8 } },
          ce(l.Text, { style: { color: "#fff", fontSize: 20 } }, "–")),
        ce(l.Pressable, { onPress: function () { setOpen(false); }, style: { paddingHorizontal: 8 } },
          ce(l.Text, { style: { color: "#fff", fontSize: 20 } }, "×"))),
      mini ? null : view !== "chat" || !sel ? ce(l.ScrollView, { style: { flex: 1 } },
          contacts.filter(function (c) { return c.online; }).length ? contacts.filter(function (c) { return c.online; }).map(function (c) {
            return ce(l.Pressable, { key: c.id,
                onPress: function () { setSel(c.id); selRef.current = c.id; setView("chat"); viewRef.current = "chat"; lastRef.current = ""; poll(); },
                style: { flexDirection: "row", alignItems: "center", padding: 9,
                  backgroundColor: c.id === sel ? "rgba(227,20,27,0.08)" : "#fff" } },
              ce(l.View, { style: { width: 10, height: 10, borderRadius: 5, marginRight: 8,
                backgroundColor: c.online ? "#22c55e" : "#bbb" } }),
              ce(l.View, { style: { flex: 1 } },
                ce(l.Text, { style: { fontSize: 13, fontWeight: "bold", color: "#111" }, numberOfLines: 1 },
                  c.nama + " · " + c.label + (c.online ? " · online" : " · offline")),
                ce(l.Text, { style: { fontSize: 11, color: "#777" }, numberOfLines: 1 }, c.last || "Belum ada pesan")),
              c.unread ? ce(l.View, { style: { backgroundColor: "#E3141B", borderRadius: 9, minWidth: 18, height: 18,
                  alignItems: "center", justifyContent: "center", paddingHorizontal: 5 } },
                ce(l.Text, { style: { color: "#fff", fontSize: 11, fontWeight: "bold" } }, String(c.unread))) : null);
          }) : ce(l.Text, { style: { padding: 12, color: "#777", fontSize: 12, textAlign: "center" } },
            err ? "Chat belum jalan: " + err : "Belum ada yang online."))
      : ce(l.View, { style: { flex: 1 } },
        ce(l.ScrollView, { style: { flex: 1, backgroundColor: "#f4f4f2", padding: 10 } },
          msgs.length ? msgs.map(function (m) {
                return ce(l.View, { key: m.id, style: { alignSelf: m.mine ? "flex-end" : "flex-start", maxWidth: "82%",
                    backgroundColor: m.mine ? "#E3141B" : "#fff", borderRadius: 12, padding: 8, marginBottom: 6,
                    borderWidth: m.mine ? 0 : 1, borderColor: "#ddd" } },
                  ce(l.Text, { style: { color: m.mine ? "#fff" : "#111", fontSize: 13 } }, m.body),
                  ce(l.Text, { style: { color: m.mine ? "#ffd7d9" : "#999", fontSize: 10, textAlign: "right" } },
                    jam(m.at) + (m.mine && m.read ? " ✓✓" : "")));
              }) : ce(l.Text, { style: { color: "#777", fontSize: 12, textAlign: "center", padding: 12 } },
              "Belum ada pesan. Tulis di bawah.")),
        ce(l.View, { style: { flexDirection: "row", padding: 9, borderTopWidth: 1, borderTopColor: "#eee", alignItems: "center" } },
          ce(l.TextInput, { value: input, onChangeText: setInput, placeholder: "Tulis pesan…", maxLength: 1000,
            style: { flex: 1, borderWidth: 1, borderColor: "#ccc", borderRadius: 20, paddingHorizontal: 14,
              paddingVertical: 8, fontSize: 13, color: "#111", marginRight: 8 } }),
          ce(l.Pressable, { onPress: send,
              style: { backgroundColor: "#E3141B", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10 } },
            ce(l.Text, { style: { color: "#fff", fontWeight: "bold", fontSize: 13 } }, "Kirim"))))) : null,
    ce(l.Pressable, { onPress: function () { setOpen(!open); setMini(false); if (!open) poll(); },
        accessibilityLabel: "Chat Fuel Center",
        style: { width: 56, height: 56, borderRadius: 28, backgroundColor: "#E3141B", alignItems: "center",
          justifyContent: "center", borderWidth: 2, borderColor: "#fff", elevation: 10 } },
      ce(l.Image, { source: { uri: "__FC_LOGO_URI__" },
        style: { width: 38, height: 34, borderRadius: 19, backgroundColor: "#fff" }, resizeMode: "contain" }),
      unread ? ce(l.View, { style: { position: "absolute", top: -4, right: -4, backgroundColor: "#FFB300", borderRadius: 10,
          minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 } },
        ce(l.Text, { style: { color: "#1A1414", fontSize: 11, fontWeight: "bold" } },
          unread > 99 ? "99+" : String(unread))) : null));
}
