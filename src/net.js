// 晶洞怪獸:線上交換/對戰用的 Supabase Realtime Presence 連線。
// 需要 Vercel 環境變數 VITE_SUPABASE_URL 與 VITE_SUPABASE_ANON_KEY(跟 SYNC 相同)。
// 只用 Realtime Presence,不會讀寫任何資料表。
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
      async emit() {},
      on: () => () => {},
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
  window.dispatchEvent(new Event('cave-net-ready'));
}
