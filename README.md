# 給家人的婚禮小冊

這個儲存庫只放家庭可見的靜態網頁（GitHub Pages）。婚禮專案的完整資料、試算表、賓客名單與財務模型留在私人的 Alive 專案，不放進來。

## 頁面內容（家庭討論版 23，對應 Alive v7）

- 一眼看完：四件事的日期與狀態，排在說明前面；已完成的事收成一行，可展開
- 每一件事：建議日期與候選日、婚顧提醒、當天行程（示意時間）、要準備的東西
- 日期都已定案；原本的「午宴／晚宴」比較已移除，需要時可用 `phases[].compare` 再加回
- 每個月要做什麼：2026-10 到 2027-08 的時間表，會自動標示「這個月」
- 預算：只放一張大類預算表（外帳），細項留在私人的 Alive 專案
- 送出建議、已確認的事、資料來源

## 資訊架構（26 版起）

依「家人想問的事」分四層，一次只看一頁：

| 層 | 位置 | 回答的問題 |
|---|---|---|
| 1 | 首頁 | 接下來是哪一天？哪些定了、哪些還在確認？ |
| 2 | 四件事／時間表／預算／留意見 | 那天怎麼走？這個月要做什麼？花多少？怎麼表達想法？ |
| 3 | 可展開的段落 | 要準備什麼、更早或更後面的月份、舊紀錄 |
| 4 | 不放網站 | 資金來源、名單、協商細節（私人 Alive 專案） |

- 區塊用 `data-view` 標明屬於哪一頁；`app.js` 的 `route()` 依網址 `#…` 換頁，舊連結都可用。
- `#all`、列印、精簡模式會攤開全部。
- `statusBoard`：首頁的「已經定案／還在確認」，`{done:[{text,to}], pending:[{text,to}]}`，`to` 是要連到的段落 id。**每次有事情定案，就從 pending 移到 done。**

## 長輩怎麼留意見（互動設計）

分工：**內容由 Codex 維護 `content.js`；`index.html`、`app.js`、`styles.css`、`config.js`、`apps-script/` 只負責呈現與收集意見。** 互動層不寫死任何日期、金額或說明文字。

1. 頁首「怎麼留意見？三個步驟」說明整個流程。
2. 每一場的日期、當天行程、準備清單和每一筆預算旁，都有兩顆同位階的按鈕：**「合理，OK」**（一按就記下，再按取消）與 **「我有意見」**（打開視窗，只列不同意見，例如「太多，可以少一點」）。按 OK 記下的是各類的 `ok` 看法（試算表「看法」欄仍是「金額剛好」「這天可以」等原本的字），所以試算表欄位與圖表不需要改。午宴／晚宴比較則是一鍵「我比較傾向這個」；「一起商量」的題目是開放回答，維持「回答這題」。
3. 按下後跳出同一種視窗：先**點一個看法**（例如「太多，可以少一點」「這天不方便」），需要時才出現「建議多少錢」，最後可打字或用鍵盤麥克風說。只有看法或文字其中一個是必填。
4. 記下後畫面底部出現提示「已記下（還沒傳出）」，可以按「復原」；卡片上會標出「我的意見」，底部常駐「已記下 N 則意見｜傳給新人」。
5. 最下面「傳意見給新人」三步驟：檢查清單（可修改、刪除）→ 稱呼 → 綠色「用 LINE 傳給新人」。Email、複製文字收在「沒有 LINE？其他方式」。

技術說明：

- 意見送出前只存在長輩自己的瀏覽器（localStorage `alive-wedding-draft-v2`，會自動讀入 v1 舊草稿），不會改到 `content.js`。
- **送進 Google 試算表**：`config.js` 填好 `sheetEndpoint` 後，主要按鈕變成「送出給新人」，意見直接寫進試算表，Codex 用 token 讀取與回寫。設定步驟與 API 見 [`apps-script/README.md`](apps-script/README.md)。沒填網址時退回 LINE／Email／複製文字。
- LINE 訊息前半是可讀的意見清單，後半是 `#p=` 連結（新人用）。新人點開進入唯讀檢視，頂端「複製提案資料」可取得 JSON。
- **精簡模式**（頁首「只看要表態的」）：收起說明、時間表與總覽，只留需要表態的日期、預算、方案與討論題，上方顯示「共 N 個地方等您表態，已完成 M 個」與「下一個要表態的地方」。每一場預算有「其他花費都沒意見」一鍵完成。
- 「一起商量」的每一題都有「回答這題」。

## 給 Codex：`content.js` 欄位約定

> **每次改完 `content.js`、`app.js`、`styles.css` 或 `config.js`，都要執行 `node tools/stamp-assets.js`**，更新 `index.html` 引用檔案的版本號（`?v=` 內容雜湊）。GitHub Pages 會讓手機快取檔案約 10 分鐘；沒更新版本號時，長輩的手機可能拿到「新頁面＋舊程式」，按「我有意見」會沒有反應。`tests/e2e.js` 會檢查版本號是否最新；意見流程用 `tests/fixture-content.js` 的固定內容測試，正式內容另外檢查能否正常顯示。

`app.js` 只讀下列欄位；缺少的選填欄位會自動略過。

| 欄位 | 必填 | 說明 |
|---|---|---|
| `title`、`version`、`updated`、`notice` | 是 | 頁首資訊；`version` 會寫進長輩的意見，用來判斷意見是針對哪一版 |
| `phases[].id`、`label`、`short`、`when`、`status` | 是 | `id` 不要更改，否則舊的意見連結對不上 |
| `phases[].target` | 選填 | `YYYY-MM-DD`，用於首頁「下一件事」倒數 |
| `phases[].candidates`、`place`、`why`、`avoid` | 選填 | 日期卡內容 |
| `phases[].schedule[]` | 選填 | `{time, title, detail, who, link}`；`link` 選填 `{url, text}`（僅 https，例如地圖連結）；`scheduleNote` 為行程下方註記 |
| `phases[].talk` | 選填 | 家人當天討論小抄：`{title, intro, steps:[{time, topic, points[], say}], reminders[]}`；頁面公開，女方家也可能看到，只寫可公開的順序與態度，不寫金額、退回協議或談判底線 |
| `phases[].guides` | 選填 | 討論與紀錄原則：`[{id, title, items[], template}]`；`template` 為可一鍵複製的紀錄格式 |
| `phases[].memos` | 選填 | 每個人的備忘錄：`{title, intro, common[], members:[{id, role, focus, duties[], notes[]}]}`；一人一頁，網址 `#memo-<id>` 直接打開；只用稱謂，不放本名或私人備註 |
| `phases[].prepare[]` | 選填 | `{group, items:[{text, who}]}` |
| `phases[].budget[]` | 選填 | `{id, name, amount, low, high, note, status}`（不寫負擔分配 `split`）；`private: true` 不列金額；`locked: true` 不開放意見。`id` 沿用 Alive `Budget_ID`，不要更改 |
| `ask`（日期卡層級 `phases[]` 或 `budget[]`） | 選填 | 精簡模式是否列為要表態：`true`／`false`。未填時，`status` 含「已確認」且不含「待」、或 `private`／`locked` 者不列入 |
| `phases[].budgetNote` | 選填 | 該場沒有預算項目時顯示 |
| `phases[].compare` | 選填 | 方案比較：`title`、`intro`、`options[]`（`id`、`name`、`sub`、`times`、`costs[{item, low, mid, high}]`、`points`）、`conclusion`、`unknown`、`sources` |
| `budgetTable` | 選填 | 一張大類預算表（外帳）：`{rows:[{group, name, amount, note}], notes[]}`；`group`（訂婚場／結婚場／兩場共用）會自動小計。有這個欄位時，各場不顯示逐項預算，也不收逐項金額意見。數字以私人試算表的大類小計為準；不放資金來源、周轉與退回協議 |
| `budgetNotes[]` | 選填 | 預算總覽下方註記 |
| `months[]` | 選填 | `{month:'YYYY-MM', focus, tasks:[{text, who}]}` |
| `questions[]` | 選填 | 討論題。可為純文字（只能寫回答），或 `{ q, scope, choices }`：`scope` 為 `both`（兩家一起商量）或 `couple`（擬定、請長輩一起出主意）。用語原則：這是我們的婚禮企劃，頁面一律寫「擬定」，不寫「新人決定／新人安排」，讓長輩感覺參與決策而不是被告知，頁面依此加標籤並把兩家題排前面；`choices` 是題目下方一按就記下的選項（例如「合適」「建議擇日」），試算表「看法」欄寫入選項文字、「文字」欄寫補充。一題只問一件事，選項才答得清楚。回答以題目文字雜湊對應並附原題，改字不會遺失已寫的回答 |
| `decisions[]`、`sources[]` | 選填 | 已確認紀錄、資料來源 |
| `feedback.email` | 選填 | 設定後才出現 Email 寄出 |

## 揭露原則

- 只放 Alive `data/` 中 Visibility = F 的內容。C／P 層級（個人資金、借款、蜜月、三姑位置、私下談話）不得出現在這裡。
- 這是公開儲存庫，GitHub Pages 網址任何人拿到都能看；`index.html` 已加 `noindex` 減少被搜尋引擎收錄，但這不是存取控制。
- 「已確認」與「建議」必須分開；收到的建議不會自動改成已確認。
- 兩家看同一份頁面，不另做男方版／女方版；大聘等金額照實寫明尚未談定的部分。

## 本機瀏覽

直接開啟 `index.html` 即可。沒有外部相依套件或追蹤碼。
