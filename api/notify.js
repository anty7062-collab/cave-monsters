// 晶洞怪獸:送手機通知給同一個房間的另一半。
// 需要 Vercel 環境變數 VAPID_PUBLIC_KEY、VAPID_PRIVATE_KEY(和 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)。
// GET 會回傳公開金鑰給遊戲用來訂閱通知。
import webpush from 'web-push';

const TEXT = {
  online: (n) => ['💑 ' + n + ' 上線了!', '一起來晶洞冒險吧~'],
  note: (n) => ['💌 ' + n + ' 留言給你', '到營地的留言板看看吧!'],
  farm: () => ['🌱 菜園成熟了!', '快去森林入口的菜園收成吧!'],
  mg: (n) => ['🎮 ' + n + ' 邀請你玩小遊戲', '打開「連線」接受邀請!'],
  ck: (n) => ['💑 ' + n + ' 簽到了', '換你簽到,一起領獎勵!'],
};

export default async function handler(req, res) {
  const pub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  if (req.method === 'GET') return pub ? res.status(200).json({ publicKey: pub }) : res.status(503).json({ error: 'push not configured' });
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const priv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!pub || !priv || !url || !key) return res.status(503).json({ error: 'push not configured' });
  const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const room = String(b.room || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12);
  const dev = String(b.dev || '').slice(0, 40);
  const kind = String(b.kind || '');
  const from = String(b.from || '朋友').replace(/[<>&"']/g, '').slice(0, 12) || '朋友';
  if (!room || !TEXT[kind]) return res.status(400).json({ error: 'bad request' });
  const rpc = (fn, args) => fetch(url + '/rest/v1/rpc/' + fn, {
    method: 'POST',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const r = await rpc('cave_push_targets', { p_room: room, p_dev: dev, p_kind: kind });
  if (!r.ok) return res.status(502).json({ error: 'db' });
  const subs = await r.json();
  webpush.setVapidDetails('https://cave-monsters.vercel.app', pub, priv);
  const [title, body] = TEXT[kind](from);
  let sent = 0;
  await Promise.all((Array.isArray(subs) ? subs : []).map(async (s) => {
    try { await webpush.sendNotification(s, JSON.stringify({ title, body }), { TTL: 3600 }); sent++; }
    catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) await rpc('cave_push_remove', { p_endpoint: s.endpoint }); }
  }));
  return res.status(200).json({ sent });
}
