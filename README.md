# APKG Simulator 新版の開発

既存の公開版と分けた作業フォルダです。Anki 25.09から書き出したAPKGを基準にします。

[旧公開版との機能照合](LEGACY_PARITY.md)

## 使うURL

スマホとiPadの両方で、同じAPKG Simulatorを開きます。これまでGitHub Pagesに読み込んだデッキと学習記録は、引き続き同じ端末で利用できます。別の端末と同期する場合は、アプリの設定で同じ同期IDを保存します。採点履歴、採点間隔や出題順などのデッキ設定、アプリで追加・編集したカードも引き継げます。一度同期した後に別々のカードを解いた場合は、両方の採点をまとめます。ChatGPTへのログインは不要です。

[APKG Simulator](https://cbcc9hvz8w-create.github.io/apkg-simulator-2/)

## GitHubに載せるまでの順番

1. 作成済みの `apkg-simulator-2` に書き込めるか確認します。連携対象の変更は、GitHubアカウントに入って「インストール済みのGitHubアプリ」のCodex設定から行います。
2. 新版のコードは `main` へ、ビルド済みの公開ファイルは `gh-pages` へ送ります。`apkg-simulator-2` の「Settings → Pages」で「Deploy from a branch」、`gh-pages`、`/ (root)` の順に選び、「Save」で設定を保存します。
3. 新版のURLでiPadのSafariとホーム画面から取り込み、採点、途中再開を試します。既存アプリのURLは引き続き利用できます。新版の保存場所は別のIndexedDB名を使います。

[新リポジトリ](https://github.com/cbcc9hvz8w-create/apkg-simulator-2) · [CodexのGitHub連携設定](https://github.com/settings/installations/173223355) · [GitHub公式のPages公開手順](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## iPadのホーム画面から使う

使う版のURLをSafariで開き、共有ボタンから「ホーム画面に追加」を選びます。「Webアプリとして開く」が表示されたらオンにして「追加」を押します。ホーム画面の「APKG 新版」を開いたら、アプリ内の「.apkgを読み込む」から読み込みます。ページ上の「iPadへ追加」ボタンでも手順を確認できます。


## 現在通る範囲

- Anki 25.09の現行APKGと旧形式を読み込みます。別スレッドでカード、テンプレート、親子デッキ名、元の学習状態を読み、元のAPKGは小分けにして端末へ保管します。画像とCSSは表示するときに必要なファイルだけを読み込みます。
- 通常カードとテキスト・画像穴埋めの表示。Anki 25.09で書き出した合成カードで、四角・楕円・固定ポリゴンのマスクと、解答後のマスク切替を確認しています。既存版からカードの描画、国試カードの幅調整、穴埋め処理を切り出して再利用しています。読み込んだ文書のスクリプトは実行せず、画像は手元のAPKGから読み込みます。
- 起動画面のデッキ一覧から、読み込んだAPKGや親・サブデッキを選んで演習できます。子デッキを折りたたみ、各デッキの総枚数と新規残数を見られます。演習中に「一覧」で戻り、「続きから演習」で再開できます。同じタブの演習画面を再読み込みした場合もその場から再開します。
- 複数のAPKGを読み込むと、デッキ一覧にファイルごとの行が並びます。行をタップすると、そのAPKGを演習できます。表示に異常が出た場合は、設定の「表示診断」から直近の画面サイズを確認できます。記録にカード本文・デッキ名は含まれません。
- デッキオプションの「出題順」は初期状態で順番通りです。子デッキで出題順を変更すると、親デッキから演習するときもその子デッキ内の順序に反映します。
- 「間隔を保存」で、新規・復習カードの不正解と正解の間隔をまとめて変更できます。復習での不正解だけ別の間隔にするには、「復習で不正解」の間隔を入力してデッキオプション全体を保存します。
- デッキ一覧の「•••」からデッキオプションを開き、「デッキ名を変更」で親デッキやサブデッキの表示名を変えられます。親デッキを改名したときも、カード・学習記録・サブデッキの設定はそのまま使えます。
- 「ブラウザ」ではカード本文を検索し、`deck:`、`tag:`、`is:new`、`is:due`、`is:learning`、`flag:1` などを組み合わせて絞り込めます。条件の先頭に `-` を付けると除外できます。元の順番、デッキ名、期限、間隔で並べ替えられます。横長の画面では結果を選んで右のプレビューから編集します。幅が狭い画面では結果をタップして編集します。
- ブラウザの「条件を保存」で、検索語、デッキの絞り込み、並べ替えを名前付きで端末に保存できます。同じデッキ範囲で「保存済みフィルター」から選ぶと、その時点のカード状態で検索し直します。
- 「検索結果を演習」で検索に一致したカードを演習できます。「カードを選択」でチェックを入れ、「選んだカードを演習」を押すと、そのカードだけを対象にできます。どちらもブラウザの並べ替えを使い、出題できるものから出します。元のデッキの日々の上限とカードの期限を使い、採点結果は元のデッキへ保存します。中断後は「続きから演習」、対象を解除するには「通常演習に戻る」を使います。
- 演習画面は旧版を基準に、上に「デッキ・追加・Sprint・編集・ブラウザ」、下の中央に採点ボタンを配置しています。デッキの切り替えや演習設定は「その他」にあります。「一時停止」では現在のカード、解答の表示、スクロール位置を保存できます。
- 4段階の間隔を数字と分・時間・日で指定できます。「復習で不正解」を設定すると、復習・再習得中の不正解に別の間隔を使えます。空欄では上の「不正解」と同じです。Ankiから取り込んだ期日と停止状態を参照し、時刻を迎えた学習中・再学習中のカードを新規より先に出します。新規や期限が来たカードが尽きたら、取り込んだ学習中のカードを期限の20分前から出します。このアプリで間違えたカードと、新規・学習中に「難しい」と答えたカードは、間隔が1日未満なら待たずに繰り返せます。FSRSやAnkiの全スケジューリング挙動は未確認です。
- カードの本文・解答・タグから検索し、演習中でも編集できます。通常の表裏カードを追加できます。採点・編集・追加は同じAPKGを再読込しても保持します。
- 選択中のデッキの「現在の枚数 / 新規の残数」と7色のフラグが見えます。確認のうえで選択範囲の学習状態を新規に戻せます。
- 新規と復習の1日の上限は各9999枚を初期値とし、0で上限なしにできます。残りの新規枚数は上限に達しても確認できます。
- 「演習設定」は選択したデッキに保存できます。共通設定を変更するときは「すべてのデッキ」を選びます。項目を個別に変更したサブデッキは、親から演習してもその間隔と上限を使います。残りの項目は上のデッキから引き継ぎます。
- 演習設定の上部にある「間隔を保存」は不正解と正解の間隔だけを保存します。出題順、上限、ほかの間隔も変更した場合は「デッキオプション」の「保存」を使います。「不正解30分・正解5日・上限9999枚を適用」で試験直前向けの設定をまとめて保存できます。
- APKGに含まれるプリセットは、個別デッキの「演習設定 → Ankiの元設定」で確認できます。対応する単一ステップの間隔と1〜9999枚の上限を入力欄へ反映し、「設定を保存」で適用できます。複数ステップは閲覧できます。すでに取り込んだAPKGにこの欄が出ない場合は、元のAPKGを再度読み込んでください。
- Sprintは10・30・60分か、1〜180分の任意の時間で開始できます。一時停止と再開に対応します。時間になると現在位置を保存し、時間制限を外して続けるか、一覧に戻るか選べます。
- デッキオプションの「統計」または演習中の「学習履歴」から、7・30・90日間の正答率、評価別・日別・時間帯別の採点回数、全期間の履歴を確認できます。日付と時刻は日本時間です。正答率は「正解」と「簡単」の割合です。再出題の採点も1回ずつ記録し、取り消した採点は集計から外れます。履歴の記録はv0.7.0からで、以前の採点を後から補いません。
- 採点と直前の取り消しを保存するため、再読み込み後に続けられます。複数タブからの古い採点による上書きを防ぎます。「完了」は直近の採点が正解か簡単のカードを数えます。
- 国試カードの横長の表は、表の範囲内で左右にスクロールできます。表示診断には問題面・解答面の枠と採点ボタンの位置も記録されます。
- デッキオプションの「新規カード表示のタイミング」で、新規カードを復習の前・後・混ぜて出すか選べます。Ankiの元設定からも取り込めます。
- デッキオプションの「兄弟カードの非表示」で、同じノートから作った新規・復習・日をまたぐ習得中のカードを、その日の演習から外せます。採点を取り消すと、その採点で非表示にしたカードも戻ります。
- 演習中は問題面をタップするか「答えを表示」を押して解答を開きます。画面下の「A−」「A＋」でカードの文字を0.1倍ずつ調整できます。倍率は使用中のブラウザーに保存します。
- 「今日だけ非表示」を押すと、採点せずに次のカードへ進みます。「1つ戻す」で直前の非表示を取り消し、「非表示カードを表示」で選択中のデッキの非表示を解除できます。解除しなくても午前4時に出題対象へ戻ります。標準ゲームパッドのSELECTも使えます。
- カード内の画像をタップするか「画像を拡大」を押すと画像が開き、×か画像の外側で閉じられます。ゲームパッドとキーボードからも演習できます。「ゲームパッド」から採点などのボタンを変更できます。標準ゲームパッドは十字キーと左スティックの上下でスクロールできます。
- インストール後にアプリをオフラインで開き、保存済みのAPKGで演習を再開できます。Chromiumのオフライン試験とWebKitのService Worker制御を確認しました。
- 画面上部の「更新確認」で新版を適用できます。更新後も、保存した出題位置・採点・取り消しを引き継ぎます。更新を操作したタブだけが自動で読み直されます。

381MBの合成APKGで、取り込み、画像の表示、元ファイルがなくなったあとの再開をChromiumとLinux WebKitで確認しました。実際の大容量国試デッキ、詳細なAnkiスケジューリング、iPadとゲームパッドの実機は次の確認対象です。GitHub Pagesは公開用の候補を別途確認してから設定します。

## 検証

Node.js 22.12以上または24系列を使います。

```sh
npm ci
npm test
npm run build
```

PythonのPlaywrightを用意した場合、ビルド後に `python test/browser_smoke.py chromium` または `python test/browser_smoke.py webkit` を実行できます。この環境のChromiumは `/usr/bin/chromium` にあります。大容量確認は `python test/large_import.py chromium` または `python test/large_import.py webkit` で行えます。テスト用アーカイブは一時領域に合成し、終了時に削除します。

保存形式の更新を確認するには、別の作業場所で v0.6.0（`ca06e3a`）をビルドし、`python test/storage_upgrade.py /旧版のdist chromium` を実行します。`webkit` に置き換えて同じ確認ができます。

「更新確認」の試験では、別の作業場所にこの版のソースを用意し、`index.html` の `<title>` を `APKG Simulator 更新試験` に変更してビルドします。元の作業場所で `python test/browser_update.py /変更後のdist chromium` を実行します。`webkit` でも実行できます。

Anki 25.09との出題順の照合は、AnkiのPythonパッケージ `anki==25.9` を入れた環境で `python test/anki_retry_fixture.py /tmp/anki-retry.apkg` を実行してから、ビルド済みの状態で `python test/browser_retry.py /tmp/anki-retry.apkg chromium` を実行します。`webkit` でも実行できます。APKGの生成とブラウザー試験は同じ日に行います。

国試カードの表示は `python test/browser_exam_layout.py chromium`、ゲームパッドの模擬入力は `python test/browser_gamepad.py chromium` で確認します。どちらも `webkit` で実行できます。

親子デッキの設定と保存後の出題は `python test/browser_deck_options.py chromium` または `python test/browser_deck_options.py webkit` で確認します。

Ankiから書き出したプリセットの読み込みと反映は `python test/browser_anki_options.py chromium` または `python test/browser_anki_options.py webkit` で確認します。合成APKGは `anki==25.9` の環境で `python test/anki_options_fixture.py test/fixtures` を実行すると再生成できます。

起動時のデッキ一覧、APKGの切り替え、一覧に戻ってからの再開は `python test/browser_library.py chromium` または `python test/browser_library.py webkit` で確認します。

問題面のタップとスクロール、文字倍率の保存は `python test/browser_study_controls.py chromium` または `python test/browser_study_controls.py webkit` で確認します。

「今日だけ非表示」、当日中の復帰、日付の切り替わりは `python test/browser_hide_today.py chromium` または `python test/browser_hide_today.py webkit` で確認します。

カードの直接追加・編集と中断位置の復元は `python test/browser_pause.py chromium` または `python test/browser_pause.py webkit` で確認します。

デッキオプションの横長・縦長表示と間隔だけの保存は `python test/browser_options_layout.py chromium` または `python test/browser_options_layout.py webkit` で確認します。

カードブラウザの全画面表示、絞り込み、編集からの戻り方は `python test/browser_card_workspace.py chromium` または `python test/browser_card_workspace.py webkit` で確認します。

Sprintと一時停止の画面、時間切れ後の再開は `python test/browser_sprint_layout.py chromium` または `python test/browser_sprint_layout.py webkit` で確認します。

デッキ統計の画面、期間の切り替え、設定画面への復帰は `python test/browser_history_layout.py chromium` または `python test/browser_history_layout.py webkit` で確認します。

検索結果やチェックで選んだカードの演習、範囲を保った再開、通常演習への復帰は `python test/browser_filtered_study.py chromium` または `python test/browser_filtered_study.py webkit` で確認します。

検索条件の保存・更新・削除は `python test/browser_saved_searches.py chromium` または `python test/browser_saved_searches.py webkit` で確認します。
