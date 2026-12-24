// Supabase adapter: gives the page the same small API it used inside Claude (db, user, assets, downloads).
(() => {
  const CFG = window.PTH_CONFIG || {};
  const sb = supabase.createClient(CFG.url, CFG.anonKey);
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
  let uid = '', prof = null;

  // ---------- login / register screen ----------
  const ov = document.createElement('div');
  ov.id = 'auth';
  ov.innerHTML = `<div class="ac"><b style="font-size:20px">Quản lý phòng thực hành</b><div class="mut">Khoa Kỹ thuật hình sự - Học viện Cảnh sát nhân dân</div>
  <div class="tabs" style="margin:14px 0"><button data-t="in" aria-pressed="true">Đăng nhập</button><button data-t="up" aria-pressed="false">Đăng ký</button></div>
  <form id="af"><div data-up hidden><label for="aName">Họ và tên</label><input id="aName" autocomplete="name"><label for="aBm" style="margin-top:8px">Bộ môn</label><input id="aBm"></div>
  <label for="aEm" style="margin-top:8px">Email</label><input id="aEm" type="email" autocomplete="email" required>
  <label for="aPw" style="margin-top:8px">Mật khẩu</label><input id="aPw" type="password" autocomplete="current-password" minlength="6" required>
  <p class="err" id="aErr" role="alert"></p><button class="btn big" id="aGo" type="submit">Đăng nhập</button></form>
  <button class="lnk" id="aFor" type="button">Quên mật khẩu?</button><div id="aMsg" class="mut"></div></div>`;
  let mode = 'in';
  const $a = s => ov.querySelector(s);
  ov.querySelector('.tabs').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (!b) return; mode = b.dataset.t;
    ov.querySelectorAll('[data-t]').forEach(x => x.setAttribute('aria-pressed', x === b)); $a('[data-up]').hidden = mode !== 'up';
    $a('#aGo').textContent = mode === 'up' ? 'Đăng ký' : 'Đăng nhập'; $a('#aPw').autocomplete = mode === 'up' ? 'new-password' : 'current-password'; $a('#aErr').textContent = ''; });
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
  $a('#aFor').onclick = async () => { const email = $a('#aEm').value.trim(); if (!email) { $a('#aErr').textContent = 'Nhập email trước.'; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
    $a('#aMsg').textContent = error ? VI(error.message) : 'Đã gửi thư đặt lại mật khẩu.'; };

  let ready; const readyP = new Promise(r => ready = r);
  async function onSession(s) {
    if (!s) { uid = ''; prof = null; document.body.appendChild(ov); return; }
    uid = s.user.id;
    const { data } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
    prof = data;
    if (!prof || prof.role === 'pending' || prof.role === 'locked') {
      document.body.appendChild(ov);
      ov.querySelector('.ac').innerHTML = `<b style="font-size:20px">${prof?.role === 'locked' ? 'Tài khoản đã bị khóa' : 'Đang chờ duyệt'}</b><p>${prof?.role === 'locked' ? 'Liên hệ cán bộ quản lý phòng thực hành.' : 'Tài khoản <b></b> đã đăng ký. Cán bộ quản lý phòng thực hành duyệt xong, thầy/cô tải lại trang là dùng được.'}</p><button class="btn" id="aRe">Tải lại</button> <button class="btn ghost" id="aOut">Đăng xuất</button>`;
      const b = ov.querySelector('p b'); if (b) b.textContent = s.user.email;
      ov.querySelector('#aRe').onclick = () => location.reload(); ov.querySelector('#aOut').onclick = () => sb.auth.signOut().then(() => location.reload());
      return;
    }
    ov.remove(); ready();
  }
  const domReady = new Promise(r => document.readyState === 'loading' ? addEventListener('DOMContentLoaded', r) : r());
  domReady.then(() => sb.auth.getSession()).then(({ data }) => onSession(data.session));
  sb.auth.onAuthStateChange((ev, s) => { if (ev === 'SIGNED_IN' && !uid) domReady.then(() => onSession(s)); if (ev === 'SIGNED_OUT') location.reload();
    if (ev === 'PASSWORD_RECOVERY') { const pw = prompt('Nhập mật khẩu mới (ít nhất 6 ký tự)'); if (pw) sb.auth.updateUser({ password: pw }).then(({ error }) => alert(error ? error.message : 'Đã đổi mật khẩu.')); } });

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
  const downloads = { async save(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); } };
  // thông báo trên máy: dùng thông báo của trình duyệt (chỉ quản lý)
  const desktop = { notification: { show: async ({ body }) => { if (!('Notification' in window)) return; if (Notification.permission === 'default') await Notification.requestPermission(); if (Notification.permission === 'granted') new Notification('Quản lý phòng thực hành', { body }); } } };
  const caps = { db, user, assets, downloads, desktop };
  window.claude = { use: async name => { await readyP; return caps[name] ?? null; } };
  window.signOut = () => sb.auth.signOut();
})();
