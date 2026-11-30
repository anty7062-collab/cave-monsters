# 晶洞怪獸

像寶可夢一樣的洞窟冒險遊戲:走路遇到怪獸、回合制戰鬥、捕捉、進化,還能和朋友連線交換怪獸與對戰。

## 部署(Vercel)

1. 在 Vercel 匯入這個 GitHub 專案(Framework 選 Vite,其他維持預設)。
2. 在 Environment Variables 加入兩個值(跟 SYNC 專案的一樣):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
3. 按 Deploy。之後推到 `main` 分支就會自動更新。

沒有設定這兩個值時,遊戲仍然可以玩,只是「連線」功能無法使用。

## 連線功能

交換與對戰只使用 Supabase Realtime Presence(公開頻道 `cave-monsters-<房間代碼>`),不會讀寫任何資料表,也不需要執行 SQL。

## 本機開發

```bash
npm install
npm run dev
```

## 雲端存檔

在 Supabase 的 SQL Editor 執行一次 `supabase/cave_cloud_save.sql`。遊戲裡「存檔搬家」可以開啟雲端存檔,
會拿到一組代碼;在另一台裝置輸入代碼就能載入。資料表只能透過兩個 RPC 函式存取,代碼只以雜湊值存放。
