// Supabase adapter: gives the page the same small API it used inside Claude (db, user, assets, downloads).
(() => {
  const CFG = window.PTH_CONFIG || {};
  const sb = supabase.createClient(CFG.url, CFG.anonKey, { auth: { experimental: { passkey: true } } });
  window.sb = sb;
  // photos bucket is private: pages get a blank placeholder tagged with the id, then a short-lived signed link replaces it
  const PH = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=#ph=', signed = new Map();
  window.photo = id => /^https?:|^data:/.test(id) ? id : (signed.get(id) || PH + id);
  let phT = 0;
  const fillPhotos = () => { clearTimeout(phT); phT = setTimeout(async () => {
    const imgs = [...document.querySelectorAll('img')].filter(i => i.getAttribute('src')?.startsWith(PH));
    const ids = [...new Set(imgs.map(i => i.getAttribute('src').slice(PH.length)))].filter(id => !signed.has(id));
    if (ids.length) {
      const { data } = await sb.storage.from('photos').createSignedUrls(ids, 3600);
      (data || []).forEach(r => r.signedUrl && signed.set(r.path, r.signedUrl));
      setTimeout(() => ids.forEach(id => signed.delete(id)), 3000e3); // re-sign before the hour runs out
    }
    imgs.forEach(i => { const u = signed.get(i.getAttribute('src').slice(PH.length)); if (u) i.src = u; });
  }, 30); };
  new MutationObserver(fillPhotos).observe(document.documentElement, { childList: true, subtree: true });
  let uid = '', prof = null, sign = '';

  // ---------- xác thực bằng vân tay, khuôn mặt của máy (passkey) ----------
  // bắt buộc máy kiểm tra người dùng (vân tay, khuôn mặt hoặc mật mã mở khóa), không nhận thao tác chỉ chạm
  // shortcut: Supabase chỉ đặt mức 'preferred' và không lưu cờ này, nên chỉ ép được ở trình duyệt; đổi khi máy chủ cho đặt 'required'
  const cr = navigator.credentials;
  if (cr) for (const k of ['get', 'create']) { const f = cr[k].bind(cr); cr[k] = o => { const p = o?.publicKey; if (p) { if (k === 'get') p.userVerification = 'required'; else p.authenticatorSelection = { ...p.authenticatorSelection, userVerification: 'required' }; } return f(o); }; }
  const canBio = () => isSecureContext && !!window.PublicKeyCredential;
  const bioErr = e => new Error(e.code === 'passkey_disabled' ? 'Máy chủ chưa bật xác nhận bằng vân tay, khuôn mặt.'
    : /NotAllowed|abort|cancel|timed out/i.test([e.name, e.code, e.message, e.cause?.name].join(' ')) ? 'Chưa xác nhận được trên máy. Nếu lần đầu dùng máy này, bấm Đăng ký máy trước.'
    : /previously.?registered|InvalidState/i.test([e.name, e.code, e.message].join(' ')) ? 'Máy này đã được đăng ký.' : e.message || String(e));
  const bio = async p => { let r; try { r = await p; } catch (e) { throw bioErr(e); } if (r.error) throw bioErr(r.error); return r.data; };

  // ---------- login / register screen ----------
  const ov = document.createElement('div');
  ov.id = 'auth';
  ov.innerHTML = `<div class="art"><canvas aria-hidden="true"></canvas><div><img alt="Logo Khoa Kỹ thuật hình sự" width="112" height="112"><h1>Quản lý phòng thực hành</h1><p>Khoa Kỹ thuật hình sự, Học viện Cảnh sát nhân dân</p></div></div>
  <div class="ac"><h2 id="aT">Đăng nhập</h2><p class="mut" id="aS" style="margin:0">Dành cho giảng viên và cán bộ quản lý.</p>
  <div class="tabs" role="group" aria-label="Đăng nhập hoặc đăng ký"><button type="button" data-t="in" aria-pressed="true">Đăng nhập</button><button type="button" data-t="up" aria-pressed="false">Đăng ký</button></div>
  <form id="af"><div data-up hidden><label for="aName">Họ và tên</label><input id="aName" autocomplete="name"><label for="aBm">Bộ môn</label><input id="aBm"></div>
  <label for="aEm">Email</label><input id="aEm" type="email" autocomplete="email" required>
  <label for="aPw">Mật khẩu</label><div class="pw"><input id="aPw" type="password" autocomplete="current-password" minlength="6" required><button type="button" data-eye>Hiện</button></div>
  <p class="err" id="aErr" role="alert"></p><button class="btn big" id="aGo" type="submit">Đăng nhập</button></form>
  <button class="btn big ghost" id="aBio" type="button" hidden>Dùng vân tay hoặc khuôn mặt</button>
  <button class="lnk" id="aFor" type="button">Quên mật khẩu?</button><p id="aMsg" class="mut" role="status"></p></div>`;
  ov.addEventListener('click', e => { const b = e.target.closest('[data-eye]'); if (!b) return; const i = b.previousElementSibling, on = i.type === 'password'; i.type = on ? 'text' : 'password'; b.textContent = on ? 'Ẩn' : 'Hiện'; });
  // vân tay được quét sáng dần: các đường đồng mức quanh tâm lệch, vệt sáng chạy dọc
  const show = () => { if (ov.isConnected) return; document.body.appendChild(ov); ov.querySelector('.art img').src = document.getElementById('logo').src; if ($a('#aBio')) $a('#aBio').hidden = !canBio(); scan(ov.querySelector('canvas')); };
  function scan(c) {
    const still = matchMedia('(prefers-reduced-motion:reduce)').matches, lines = [];
    for (let r = 1; r < 24; r++) { const p = []; for (let a = 0; a <= 120; a++) { const t = a / 120 * Math.PI * 2, w = 1 + .08 * Math.sin(2 * t + r * .1) + .04 * Math.sin(3 * t - r * .14) + .2 / r * Math.sin(9 * t + r * 1.4); p.push([Math.cos(t) * r * w * .034, (Math.sin(t) * 1.28 + (Math.sin(t) > 0 ? .1 : 0)) * r * w * .034, (a + r * 17) % 41 > 2]); } lines.push(p); }
    let last = 0;
    const draw = t => { if (!c.isConnected) return; if (!still) requestAnimationFrame(draw); if (t - last < 33) return; last = t;
      const b = c.getBoundingClientRect(), k = Math.min(2, devicePixelRatio || 1); if (!b.width) return;
      if (c.width !== Math.round(b.width * k)) { c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); }
      const x = c.getContext('2d'), W = c.width, H = c.height, R = Math.max(W, H) * .5, sy = still ? H * .4 : (t / 5200 % 1.3 - .15) * H; x.clearRect(0, 0, W, H); x.lineWidth = Math.max(1.5, R * .008); x.lineCap = 'round';
      const path = () => { x.beginPath(); lines.forEach(p => p.forEach(([px, py, on], i) => { const X = W * .66 + px * R, Y = H * .4 + py * R; on && i ? x.lineTo(X, Y) : x.moveTo(X, Y); })); x.stroke(); };
      x.strokeStyle = 'rgba(66,128,255,.42)'; path();
      const g = x.createLinearGradient(0, sy - H * .22, 0, sy + 4); g.addColorStop(0, 'rgba(120,226,255,0)'); g.addColorStop(.97, 'rgba(120,226,255,.95)'); g.addColorStop(1, 'rgba(120,226,255,0)'); x.strokeStyle = g; path();
      x.fillStyle = 'rgba(120,226,255,.75)'; x.fillRect(0, sy, W, 1.5 * k);
      const s = x.createLinearGradient(0, H * .5, 0, H); s.addColorStop(0, 'rgba(6,26,79,0)'); s.addColorStop(.75, 'rgba(6,26,79,.94)'); x.fillStyle = s; x.fillRect(0, H * .5, W, H * .5); };
    requestAnimationFrame(draw); if (still) addEventListener('resize', () => { last = 0; requestAnimationFrame(draw); });
  }
  let mode = 'in';
  const $a = s => ov.querySelector(s);
  ov.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; mode = b.dataset.t;
    ov.querySelectorAll('[data-t]').forEach(x => x.setAttribute('aria-pressed', x === b)); $a('[data-up]').hidden = mode !== 'up';
    $a('#aGo').textContent = $a('#aT').textContent = mode === 'up' ? 'Đăng ký' : 'Đăng nhập'; $a('#aS').textContent = mode === 'up' ? 'Bước 1 nhập thông tin, bước 2 đăng ký chữ ký của thầy/cô.' : 'Dành cho giảng viên và cán bộ quản lý.'; $a('#aPw').autocomplete = mode === 'up' ? 'new-password' : 'current-password'; $a('#aErr').textContent = ''; });
  const VI = m => /Invalid login/i.test(m) ? 'Sai email hoặc mật khẩu.' : /already registered/i.test(m) ? 'Email này đã đăng ký, thầy/cô chọn Đăng nhập.' : /Email not confirmed/i.test(m) ? 'Email chưa được xác nhận, kiểm tra hộp thư.' : /rate limit/i.test(m) ? 'Gửi quá nhiều lần, thử lại sau ít phút.' : m;
  $a('#af').addEventListener('submit', async e => {
    e.preventDefault(); const err = $a('#aErr'), go = $a('#aGo'); err.textContent = ''; go.disabled = true;
    const email = $a('#aEm').value.trim(), password = $a('#aPw').value;
    try {
      if (mode === 'up') {
        if (!$a('#aName').value.trim()) throw new Error('Cần nhập họ và tên.');
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { name: $a('#aName').value.trim(), bo_mon: $a('#aBm').value.trim() }, emailRedirectTo: location.href.split('#')[0] } });
        if (error) throw error;
        if (!data.session) { $a('#aMsg').textContent = 'Đã đăng ký. Kiểm tra email để xác nhận, sau đó đăng nhập.'; return; }
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw error;
      }
    } catch (x) { err.textContent = VI(x.message || String(x)); } finally { go.disabled = false; }
  });
  $a('#aBio').onclick = async e => { const b = e.currentTarget, err = $a('#aErr'); err.textContent = ''; b.disabled = true;
    try { const { error } = await sb.auth.signInWithPasskey(); if (error) throw error; } catch (x) { err.textContent = bioErr(x).message; } finally { b.disabled = false; } };
  $a('#aFor').onclick = async () => { const email = $a('#aEm').value.trim(); if (!email) { $a('#aErr').textContent = 'Nhập email trước.'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
    $a('#aMsg').textContent = error ? VI(error.message) : 'Đã gửi thư đặt lại mật khẩu.'; };

  function askSign(done) {
    show();
    ov.querySelector('.ac').innerHTML = `<h2>Đăng ký chữ ký</h2><p class="mut" style="margin:0 0 16px">Ký một lần vào khung như khi ký trên giấy. Về sau, mỗi lần nhập đúng mã 6 số được cấp thì chữ ký này được chèn vào biên bản.</p><div class="sigw"><canvas class="sig" aria-label="Khung đăng ký chữ ký"></canvas><button class="btn ghost sm" type="button">Ký lại</button></div><p class="err" role="alert"></p><button class="btn big" type="button">Lưu chữ ký</button><button class="lnk" type="button">Đăng xuất</button>`;
    const err = $a('.ac .err'), pad = sigPad($a('.sig'), () => { err.textContent = ''; });
    $a('.sigw button').onclick = () => pad.clear(); $a('.ac .lnk').onclick = () => sb.auth.signOut();
    $a('.ac .big').onclick = async e => { const b = e.currentTarget; if (!pad.used()) { err.textContent = 'Cần ký vào khung trước khi lưu.'; return; }
      b.disabled = true; try { await ident.saveSign(pad.data()); await done(); } catch (x) { err.textContent = 'Chưa lưu được chữ ký: ' + (x.message || x); b.disabled = false; } };
  }

  let ready; const readyP = new Promise(r => ready = r);
  async function onSession(s) {
    if (!s) { uid = ''; prof = null; show(); return; }
    uid = s.user.id;
    const { data } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    prof = data;
    if (prof && prof.role !== 'locked') { // chưa có chữ ký thì đăng ký ngay, kể cả tài khoản lập trước đây
      const { data: g, error } = await sb.from('signs').select('img').eq('user_id', uid).maybeSingle(); sign = g?.img || '';
      if (!sign && !error) return askSign(() => onSession(s));
    }
    if (!prof || prof.role === 'pending' || prof.role === 'locked') {
      show();
      ov.querySelector('.ac').innerHTML = `<h2>${prof?.role === 'locked' ? 'Tài khoản đã bị khóa' : 'Đang chờ duyệt'}</h2><p>${prof?.role === 'locked' ? 'Liên hệ cán bộ quản lý phòng thực hành.' : 'Tài khoản <b></b> đã đăng ký. Cán bộ quản lý phòng thực hành duyệt xong, thầy/cô tải lại trang là dùng được.'}</p><button class="btn" id="aRe">Tải lại</button> <button class="btn ghost" id="aOut">Đăng xuất</button>`;
      const b = ov.querySelector('p b'); if (b) b.textContent = s.user.email;
      ov.querySelector('#aRe').onclick = () => location.reload(); ov.querySelector('#aOut').onclick = () => sb.auth.signOut().then(() => location.reload());
      return;
    }
    ov.remove(); ready();
  }
  const domReady = new Promise(r => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', r) : r());
  domReady.then(() => sb.auth.getSession()).then(({ data }) => onSession(data.session));
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' && !uid) domReady.then(() => onSession(s)); if (ev === 'SIGNED_OUT') location.reload();
    if (ev === 'PASSWORD_RECOVERY') domReady.then(() => {
      show(); ov.querySelector('.ac').innerHTML = `<h2>Đặt mật khẩu mới</h2><form><label for="nPw">Mật khẩu mới, ít nhất 6 ký tự</label><div class="pw"><input id="nPw" type="password" autocomplete="new-password" minlength="6" required><button type="button" data-eye>Hiện</button></div><p class="err" role="alert"></p><button class="btn big">Lưu mật khẩu</button></form>`;
      ov.querySelector('form').onsubmit = async e => { e.preventDefault(); const { error } = await sb.auth.updateUser({ password: ov.querySelector('#nPw').value }); if (error) ov.querySelector('.err').textContent = VI(error.message); else location.replace(location.pathname); };
    }); });

  // ---------- path -> table ----------
  const T = { devices: ['devices', 'code'], settings: ['settings', 'id'], locks: ['locks', 'unit_id'], profiles: ['profiles', 'id'] };
  const fail = e => { if (e) throw new Error(e.message); };
  const rowData = (t, r) => t === 'locks' ? { loan: r.loan_id, gvId: r.gv_id, at: r.at } : t === 'profiles' ? { email: r.email, name: r.name, boMon: r.bo_mon, role: r.role, at: Date.parse(r.created_at) } : t === 'loans' ? { ...r.data, status: r.status } : r.data;
  const snapOf = (t, rows, key) => ({ docs: rows.map(r => ({ id: r[key], data: () => rowData(t, r) })) });
  function parse(path) {
    const p = path.split('/');
    if (p[0] === 'gv' && p[2] === 'loans') return { t: 'loans', key: 'id', gv: p[1], id: p[3] };
    if (p[0] === 'gv') return { t: 'gvlist', id: p[1] };
    const [t, key] = T[p[0]] || [p[0], 'id']; return { t, key, id: p[1] };
  }
  async function list(q) {
    if (q.t === 'gvlist') { const { data, error } = await sb.from('profiles').select('id'); fail(error); return { docs: data.map(r => ({ id: r.id, data: () => ({}) })) }; }
    let r = sb.from(q.t).select('*'); if (q.t === 'loans') r = r.eq('gv_id', q.gv);
    const { data, error } = await r; fail(error); return snapOf(q.t, data, q.key);
  }
  let chan = 0;
  function watch(table, fn) {
    const go = () => fn().catch(e => console.warn(e));
    go(); let t; sb.channel('c' + (chan++)).on('postgres_changes', { event: '*', schema: 'public', table }, () => { clearTimeout(t); t = setTimeout(go, 250); }).subscribe();
    addEventListener('focus', go);
  }
  const db = {
    collection(path) { const q = parse(path); return {
      onSnapshot(cb, err) { watch(q.t === 'gvlist' ? 'profiles' : q.t, () => list(q).then(cb, e => { err?.(e); throw e; })); return () => {}; },
      get: () => list(q),
      where: () => ({ get: async () => q.t === 'loans' || q.t === 'unknown' ? { docs: [] } : list(q) })
    }; },
    doc(path) { const q = parse(path); return {
      async get() {
        if (q.t === 'gvlist') return { exists: true, data: () => ({}) };
        const { data, error } = await sb.from(q.t).select('*').eq(q.key, q.id).maybeSingle(); fail(error);
        return { exists: !!data, data: () => data && rowData(q.t, data) };
      },
      onSnapshot(cb) { watch(q.t, async () => cb(await this.get())); },
      async set(d) {
        if (q.t === 'gvlist') return; // hồ sơ giảng viên nằm ở bảng profiles
        if (q.t === 'locks') { const { error } = await sb.from('locks').insert({ unit_id: q.id, loan_id: d.loan, gv_id: d.gvId, at: d.at }); fail(error); return; }
        if (q.t === 'loans') { const { status, ...rest } = d; const { error } = await sb.from('loans').upsert({ id: q.id, gv_id: q.gv, status, data: rest }); fail(error); return; }
        const { error } = await sb.from(q.t).upsert({ [q.key]: q.id, data: d }); fail(error);
      },
      async update(patch) {
        if (q.t === 'profiles') { const m = {}; if ('role' in patch) m.role = patch.role; if ('name' in patch) m.name = patch.name; if ('boMon' in patch) m.bo_mon = patch.boMon; const { error } = await sb.from('profiles').update(m).eq('id', q.id); fail(error); return; }
        const cur = await this.get(); if (!cur.exists) throw new Error('Không tìm thấy dữ liệu');
        const d = { ...cur.data(), ...patch };
        if (q.t === 'loans') { const { status, ...rest } = d; const { error } = await sb.from('loans').update({ status, data: rest }).eq('id', q.id); fail(error); return; }
        const { error } = await sb.from(q.t).update({ data: d }).eq(q.key, q.id); fail(error);
      },
      async delete() { if (q.t === 'gvlist') return; const { error } = await sb.from(q.t).delete().eq(q.key, q.id); fail(error); }
    }; }
  };
  const user = { isOwner: async () => prof?.role === 'admin', id: async () => uid, me: async () => ({ name: prof?.name || '' }) };
  const assets = { async upload(blob) { const id = crypto.randomUUID() + '.jpg'; const { error } = await sb.storage.from('photos').upload(id, blob, { contentType: blob.type || 'image/jpeg' }); fail(error); return { id }; } };
  const downloads = { async save({ filename: name, data }) { const blob = data instanceof Blob ? data : new Blob([data]); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } };
  // thông báo trên máy: dùng thông báo của trình duyệt (chỉ quản lý)
  const desktop = { notification: { show: async ({ body }) => { if (!('Notification' in window)) return; if (Notification.permission === 'default') await Notification.requestPermission(); if (Notification.permission === 'granted') new Notification('Quản lý phòng thực hành', { body }); } } };
  // xác thực người mượn; máy chủ kiểm lại lần nữa khi ghi phiếu (xac_thuc.sql)
  const rpc = async (f, a) => { const { data, error } = await sb.rpc(f, a); fail(error); return data; };
  const ident = {
    canBio, list: () => bio(sb.auth.passkey.list()), add: () => bio(sb.auth.registerPasskey()), del: id => bio(sb.auth.passkey.delete({ passkeyId: id })),
    // không có vân tay, khuôn mặt thì hệ điều hành tự hỏi mật mã mở khóa máy
    async confirm() { if (!canBio()) throw new Error('Trình duyệt này không xác nhận được. Mở trang bằng Chrome hoặc Safari, không mở trong Zalo, Facebook.');
      const was = uid, d = await bio(sb.auth.signInWithPasskey()); if (d?.session?.user?.id !== was) { location.reload(); throw new Error('Máy này đã đăng ký cho tài khoản khác.'); } },
    pin: code => rpc('check_pin', { code }), myPin: () => rpc('my_pin'), isBoss: () => rpc('is_owner'), sign: () => sign, saveSign: img => rpc('save_sign', { p_img: img }).then(() => { sign = img; }),
    signLoans: ids => rpc('sign_loans', { ids }), setMgrPin: code => rpc('set_mgr_pin', { code }), pins: () => rpc('admin_pins'), setPin: target => rpc('admin_set_pin', { target }),
    delUser: target => rpc('admin_delete_user', { target }), createLoan: (p_id, p_data) => rpc('create_loan', { p_id, p_data: JSON.parse(JSON.stringify(p_data)) })
  };
  const caps = { db, user, assets, downloads, desktop, ident };
  window.claude = { use: async name => { await readyP; return caps[name] ?? null; } };
  window.signOut = () => sb.auth.signOut();
})();
