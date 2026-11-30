// 晶洞怪獸:線上交換/對戰用的 Supabase Realtime Presence 連線。
// 需要 Vercel 環境變數 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY(跟 SYNC 相同)。
// Realtime Presence/Broadcast;雲端存檔用 RPC;信箱登入的存檔用 cave_user_saves 資料表。
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (url && key) {
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const myId = Math.random().toString(36).slice(2, 12);

  const join = (name) => new Promise((resolve, reject) => {
    const ch = sb.channel(`cave-monsters-${name}`, { config: { presence: { key: myId } } });
    const mine = {};
    let peers = [];
    let handlers = [];
    let settled = false;

    const rebuild = () => {
      const state = ch.presenceState();
      peers = Object.entries(state).map(([peer, metas]) => {
        const meta = metas[metas.length - 1] || {};
        return Object.freeze({
          peer, by: null, isMe: peer === myId, sameTab: peer === myId, kind: 'viewer', guest: false,
          presence: Object.freeze(meta.s && typeof meta.s === 'object' ? meta.s : {}), updatedAt: Date.now(),
        });
      });
      for (const h of handlers) { try { h({ peers, joined: [], left: [], updated: [] }); } catch (e) { console.error(e); } }
    };

    // 位置等即時訊息用 Broadcast(event 'm' 包著 topic),要在 subscribe 前註冊。
    const topicHandlers = {};
    ch.on('broadcast', { event: 'm' }, ({ payload }) => {
      if (!payload || typeof payload.t !== 'string') return;
      const list = topicHandlers[payload.t];
      if (!list) return;
      const msg = { topic: payload.t, data: payload.d, peer: String(payload.p || ''), by: null, isMe: payload.p === myId, sameTab: payload.p === myId, kind: 'viewer', guest: false };
      for (const h of list) { try { h(msg); } catch (e) { console.error(e); } }
    });

    ch.on('presence', { event: 'sync' }, rebuild)
      .on('presence', { event: 'join' }, rebuild)
      .on('presence', { event: 'leave' }, rebuild);

    const api = {
      name,
      async presence(patch) {
        for (const k of Object.keys(patch)) { if (patch[k] === null) delete mine[k]; else mine[k] = patch[k]; }
        if (ch.state === 'joined') await ch.track({ s: mine });
      },
      peers: () => peers,
      onPeers(h) { handlers.push(h); return () => { handlers = handlers.filter((x) => x !== h); }; },
      connected: () => ch.state === 'joined',
      async leave() { handlers = []; await sb.removeChannel(ch); },
      async emit(topic, data) {
        if (ch.state === 'joined') await ch.send({ type: 'broadcast', event: 'm', payload: { t: topic, d: data, p: myId } });
      },
      on(topic, h) {
        (topicHandlers[topic] = topicHandlers[topic] || []).push(h);
        return () => { topicHandlers[topic] = topicHandlers[topic].filter((x) => x !== h); };
      },
    };

    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await ch.track({ s: mine });
        if (!settled) { settled = true; resolve(api); }
      } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') && !settled) {
        settled = true; reject(new Error(status));
      }
    });
    setTimeout(() => { if (!settled) { settled = true; sb.removeChannel(ch); reject(new Error('timeout')); } }, 12000);
  });

  window.CAVE_NET = { join };
  // 雲端存檔(需要先在 Supabase 執行 supabase/cave_cloud_save.sql)
  window.CAVE_CLOUD = {
    async save(code, data, prev, force) {
      const { data: r, error } = await sb.rpc('cave_cloud_save', { p_code: code, p_data: data, p_prev: prev, p_force: !!force });
      if (error) throw error;
      return r;
    },
    async load(code) {
      const { data: r, error } = await sb.rpc('cave_cloud_load', { p_code: code });
      if (error) throw error;
      return r;
    },
  };
  // 信箱+密碼登入,登入後存檔放在 cave_user_saves(需要先執行 supabase/cave_user_saves.sql)
  const A = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'cave-auth' } });
  let user = null;
  const setU = (u) => {
    const nu = u ? { id: u.id, email: u.email || '' } : null;
    if ((nu && nu.id) === (user && user.id)) return;
    user = nu;
    window.dispatchEvent(new Event('cave-auth'));
  };
  A.auth.getSession().then(({ data }) => setU(data.session && data.session.user)).catch(() => {});
  A.auth.onAuthStateChange((ev, s) => { setU(s && s.user); if (ev === 'PASSWORD_RECOVERY') window.dispatchEvent(new Event('cave-recovery')); });
  window.CAVE_AUTH = {
    user: () => user,
    async signUp(email, password) {
      const { data, error } = await A.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } });
      if (error) throw error;
      if (data.session) setU(data.user);
      return { session: !!data.session, exists: !!(data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) };
    },
    async signIn(email, password) {
      const { data, error } = await A.auth.signInWithPassword({ email, password });
      if (error) throw error;
      setU(data.user);
      return user;
    },
    async resetPw(email) {
      const { error } = await A.auth.resetPasswordForEmail(email, { redirectTo: location.origin });
      if (error) throw error;
    },
    async setPw(password) {
      const { error } = await A.auth.updateUser({ password });
      if (error) throw error;
    },
    async out() { await A.auth.signOut(); setU(null); },
    async save(data) {
      if (!user) throw new Error('not signed in');
      const at = new Date().toISOString();
      const { error } = await A.from('cave_user_saves').upsert({ user_id: user.id, data, updated_at: at });
      if (error) throw error;
      return at;
    },
    async load() {
      if (!user) throw new Error('not signed in');
      const { data, error } = await A.from('cave_user_saves').select('data,updated_at').eq('user_id', user.id).maybeSingle();
      if (error) throw error;
      return data ? { data: data.data, at: data.updated_at } : null;
    },
  };
  // 手機通知(需要 supabase/cave_push.sql 和 Vercel 的 VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY)
  const b64 = (s) => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
  window.CAVE_PUSH = {
    supported: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
    async subscribe(room, dev) {
      const reg = await navigator.serviceWorker.ready;
      if (Notification.permission !== 'granted') { const p = await Notification.requestPermission(); if (p !== 'granted') throw new Error('denied'); }
      let s = await reg.pushManager.getSubscription();
      if (!s) {
        const r = await fetch('/api/notify');
        const j = await r.json().catch(() => ({}));
        if (!j.publicKey) throw new Error('not configured');
        s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(j.publicKey) });
      }
      const { error } = await sb.rpc('cave_push_register', { p_room: room, p_dev: dev, p_sub: s.toJSON() });
      if (error) throw error;
    },
    async unsubscribe(dev) {
      const reg = await navigator.serviceWorker.ready; const s = await reg.pushManager.getSubscription(); if (s) await s.unsubscribe();
      await sb.rpc('cave_push_unregister', { p_dev: dev });
    },
    async enabled() { if (!this.supported() || Notification.permission !== 'granted') return false; const reg = await navigator.serviceWorker.ready; return !!(await reg.pushManager.getSubscription()); },
    notify(room, dev, kind, from) { return fetch('/api/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ room, dev, kind, from }) }).catch(() => {}); },
  };
  window.dispatchEvent(new Event('cave-net-ready'));
}
