# 暗記ノート（kantei-anki）作業の前提

## アプリの目的
不動産鑑定士試験のための、不動産鑑定評価基準と留意事項の原文を暗記するツール。
原文を「読む」→ 何も見ずに「書く」→ 答え合わせ（文字単位の差分）を繰り返す。目次の暗記と、一問一答の「問題」も扱う。
利用者は1人（作者本人）。

## 利用環境
- 主に iPhone（Safari。ホーム画面に追加して PWA として使う）
- PC（Mac のブラウザ）でも使う
- 2台のデータは GitHub の非公開 Gist で同期する

## 公開方法
- GitHub Pages（公開リポジトリ upopoi-since2020/kantei-anki の main ブランチをそのまま配信）
- ビルド手順はない。push すれば数分で反映される
- `<meta name="robots" content="noindex, nofollow">` で検索エンジンに載せないようにしている

## 技術構成
- `index.html` 1ファイルに HTML・CSS・JavaScript をすべて書いている（フレームワーク・ビルドなし。素の JavaScript、`'use strict'`）
- 外部ライブラリは `vendor/ts-fsrs-5.4.2.umd.js` だけ（FSRS-6 のスケジューラー。グローバル変数 `FSRS` として読み込む）。CDN は使わない
- PWA：`manifest.webmanifest` と `sw.js`（Service Worker）
  - `sw.js` はネットワーク優先。4秒でつながらなければキャッシュの版を使う
  - キャッシュ名は `kantei-anki-v3`。キャッシュするファイル（`ASSETS`）を増減したら、キャッシュ名の数字を上げる
- 画面幅 760px 以下をスマホ表示とする（`isMobile()`）
- ダークモード対応（`prefers-color-scheme`）

## ファイル構成
| パス | 内容 |
|---|---|
| `index.html` | アプリ本体（すべての画面とロジック） |
| `sw.js` | Service Worker（オフライン用） |
| `manifest.webmanifest`, `icons/` | PWA の設定とアイコン |
| `vendor/ts-fsrs-5.4.2.umd.js`, `vendor/ts-fsrs-LICENSE.txt` | FSRS ライブラリ（MIT）とライセンス |
| `tests/srs_test.js` | 復習（FSRS）と同期のマージのテスト（Deno） |
| `tests/compare_test.js` | 答え合わせ（文字単位の比較と表記ゆれ）のテスト（Deno） |
| `tests/guard_test.js` | コードの決まりごと（日付は `appNow()` を通す・テスト中は保存と同期を止める）のテスト（Deno） |
| `総論第N章.txt` | 本文の登録用ファイル（「まとめて登録」の形式） |
| `問題_総論第N章.txt` | 問題の登録用ファイル（1行目が `# 問題`） |
| `tools/` | 登録用ファイルを作る Python スクリプト（PDF の行の取り出し・改行の復元・問題ファイルの生成。第6・7章の本文は `text_ch6_7.py`） |
| `kakomon/riron_R8.json` | 過去問（短答式）のデータ。`tools/kakomon_*.py` で作る（`docs/spec.md` 2.6）。元の PDF は `kakomon/pdf/`（`.gitignore` 済み） |
| `anki/` | 目次の Anki デッキ（.apkg）と、その作成スクリプト（`index.html` の `TOC_RAW` を読む） |
| `kantei-anki.html` | 旧版（`.gitignore` 済み。リポジトリには入っていない） |
| `docs/spec.md` | 仕様書 |

## データの保存方式
すべてブラウザの `localStorage` に保存する。サーバーはない。

| キー | 中身 | 同期 |
|---|---|---|
| `kanteiAnki.v1` | アプリのデータ全体（下の `state`） | 一部を同期 |
| `kanteiAnki.device` | 端末ID（目次の正誤回数を端末別に数えるため） | しない |
| `kanteiAnki.sync` | Gist のトークン・Gist ID・最終同期時刻・未送信の印 | しない（トークンは端末の外に出さない） |

`state` の中身（`blankState()` で形を決めている）：
- 同期するもの（`SYNC_FIELDS`）
  - `items`：本文の項目 `{ id, cat, title, text, created, updatedAt, order?, priority? }`。`order` は本文ファイル内での順番
    - 並び順は「章の順（目次の順）→ タイトルの番号の順（節の番号順。`srsTitleKey()`）→ `order` → `created`」（`orderedItems()`・`srsSortItems()`）。配列の順（登録順）は並び順に使わない
  - `deleted`：削除した項目・問題の ID → 削除日時
  - `records`：項目 ID → 「書く」の記録 `{ at, score, miss, extra, hints, mode, sec }` の配列
  - `tocRecords`：`範囲#深さ` → 目次の記録の配列
  - `tocStats`：端末ID → { 見出しのパス: { t: 解答回数, w: 間違えた回数 } }
  - `resetAt`：「記録だけリセット」した日時
  - `questions`：問題 `{ id, cat, title, q, answer, created, updatedAt, histResetAt? }`（`cat`・`title` で出典の項目とつなぐ。`histResetAt` は復習履歴をリセットした日時）
  - `qRecords`：問題 ID → 記録の配列（本文の記録の形に `autoRating`、選び直したときは `rating`・`ratedAt` が付く）
  - `srs`：復習の設定 `{ retention, again, good, daily, night, cats, updatedAt, stop, scope }`（`scope` は進める範囲 `'A'`・`'AB'`・`'all'`）
  - `replacedAt`：バックアップを読み込んで置き換えた日時（古いデータは 0）
  - `kakomonRecords`：過去問の肢 ID → 記録 `{ at, ans, ok }` の配列（古いデータは空）。問題データ（`kakomon/*.json`）はアプリと同じ場所から読むだけで、`state` には入れない
- 端末ごとのもの：`drafts`（本文の書きかけ）、`tocDrafts`（目次の書きかけ）、`settings`（判定方法・最後に開いた画面・絞り込み・一覧の開閉・穴あきの量 `clozeAmount`・左の一覧の幅 `sideWidth` など）

同期（GitHub Gist）：
- 非公開 Gist の `kantei-anki-data.json` 1ファイルに `{ v: 2, ...SYNC_FIELDS }` を、キーの順をそろえた JSON（`stableStringify`）で置く
- 同期のたびに Gist を読み、`mergeDocs()` で手元と合わせてから書き戻す
  - `replacedAt` が違うときは、新しい側をそのまま採る（バックアップの読み込みは合算しない）
  - 項目・問題：`updatedAt` が新しい方。削除の印の方が新しければ消す
  - 記録（過去問の記録も）：両方を合わせる（`at` と `score` が同じものは1つ。`ratedAt` が新しい方を残す）。`resetAt` より前と、問題ごとの `histResetAt` より前は捨てる
  - 復習の設定：`updatedAt` が新しい方。`stop` は日付が新しい方
- 変更から2秒後・アプリに戻ったとき・電波が戻ったときに同期する

FSRS のカードの状態は保存しない。`qRecords` を時刻順に再生して毎回計算する（記録をマージするだけで端末間で一致させるため）。

## テスト
```
TZ=Asia/Tokyo deno test --allow-read tests/
```
- `index.html` の次の範囲を切り出してテストする。範囲の中のコードは、範囲の外の変数・関数・DOM に触らないこと（触るとテストで動かなくなる）
  - `// ==== SRS-CORE BEGIN` 〜 `END`：今日の分の計算（FSRS）と同期のマージ（`mergeDocs`）
  - `// ==== COMPARE-CORE BEGIN` 〜 `END`：答え合わせの比較と表記ゆれの対応表（`VARIANTS`）。外から使ってよいのは `PUNCT`・`DIFF_LIMIT`・`esc` だけ
- 画面の確認は、ローカルで `python3 -m http.server` を立ててブラウザで開く
- 復習の予定は、「登録・管理」→「復習（今日の分）」の「テスト用の日付送り」で、日付を進めて確かめられる（保存・同期はしない。再読み込みで戻る）

## 作業ルール
1. 実装の前に `docs/spec.md` を読む。依頼が仕様と矛盾する場合は、実装せずに矛盾点を報告して指示を待つ
2. 実装したら、変更内容を `docs/spec.md` に反映する（「実装済み」の該当箇所の更新と、「変更履歴」への追記）
3. 保存データの形式（`localStorage` の `state`、Gist の同期データ、バックアップの JSON）を変える場合は、既存のデータを失わない移行処理を必ず入れる
   - 読み込み時の移行は `blankState()` に書く（バックアップの読み込みも `blankState()` を通る）
   - 同期では古い形式の端末と新しい形式の端末が混ざるので、`mergeDocs()` でも両方の形式を扱えるようにする
   - 同期するフィールドを増やすときは `SYNC_FIELDS`・`blankState()`・`mergeDocs()`（置き換えの分岐を含む）の3か所をそろえる
4. 項目を並べる処理は、共通の並べ替え（`orderedItems()`＝`srsSortItems()`）を必ず使う（独自に並べ替えない。`state.items` の配列の順も使わない）。並び順に関わる変更をしたら、テストを実行する
5. 日付・時刻は共通の `appNow()` を使う（`Date.now()`・`new Date()` を直接使わない）。経過時間の計測・ID・同期の管理用など、実際の時刻が必要な行だけ `Date.now()` を使い、行に「実時間」と書く
6. 端末への保存は `save()`・`saveSync()`、Gist との通信は `syncNow()` だけを通す（テスト用の日付送りの間は、この入口で保存と同期を止めている）。新しい保存・通信の経路を作らない

## これまでの取り決め
- 返答・コメント・画面の文言は日本語。画面の文言は短く、専門用語を避ける
- git の add・commit・push は Claude が行う（2026-12 に変更）
- このリポジトリは公開されている。個人情報（メールアドレス・トークン・Gist ID など）や、予備校の教材の内容（文章・優先度の付け方）はリポジトリに入れない。優先度は Gist の同期データにだけ置く
- 頼まれていない章のファイルは変更しない
- 表記ゆれの対応表（`VARIANTS`）に入れるのは、つなぎの言葉（接続詞・副詞・補助的な動詞・「〜に対して」のような言い回し）だけ。キーワードになる名詞や普通の動詞は入れない。語を足すときは、候補の一覧を利用者に見せて確認してから足す
- 復習が溜まっても圧迫感を出さない（溜まっている総数・期限切れの件数・赤い警告・連続日数は画面に出さない）
