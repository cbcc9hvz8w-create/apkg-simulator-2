# APKG Simulator 新版の開発

既存の公開版と分けた作業フォルダです。Anki 25.09から書き出したAPKGを基準にします。

## GitHubに載せるまでの順番

1. このフォルダで開発と確認を続けます。この間にGitHub側で行う操作はありません。
2. 新版を別URLで公開するときに、GitHubに入り、右上の「＋」から「New repository」を選びます。
3. 名前を入れます。作業先は `apkg-simulator-2` です。無料のGitHub Pagesで公開する場合は「Public」を選びます。ローカル側にすでにファイルがあるので、READMEなどの自動追加は空のまま「Create repository」を押します。
4. 新リポジトリのURLは [apkg-simulator-2](https://github.com/cbcc9hvz8w-create/apkg-simulator-2) です。このフォルダのコードを送ります。公開の許可を受けてからGitHub Actionsのワークフローを用意し、新リポジトリの「Settings → Pages → Build and deployment → Source」で「GitHub Actions」を選びます。
5. 新版のURLでiPadのSafariとホーム画面から取り込み、採点、途中再開を試します。既存アプリのURLは引き続き利用できます。新版の保存場所は別のIndexedDB名を使います。

GitHub連携を一部のリポジトリだけに許可している場合は、書き込みが必要になった時点で新版のリポジトリが対象か確認します。

[GitHub公式のリポジトリ作成手順](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
[GitHub公式のPages公開手順](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 現在通る範囲

- Anki 25.09の現行APKGと旧形式を読み込みます。別スレッドでカード、テンプレート、親子デッキ名、元の学習状態を読み、元のAPKGは小分けにして端末へ保管します。画像とCSSは表示するときに必要なファイルだけを読み込みます。
- 通常カードとテキスト・画像穴埋めの表示。Anki 25.09で書き出した合成カードで、四角・楕円・固定ポリゴンのマスクと、解答後のマスク切替を確認しています。既存版からカードの描画、国試カードの幅調整、穴埋め処理を切り出して再利用しています。読み込んだ文書のスクリプトは実行せず、画像は手元のAPKGから読み込みます。
- 読み込んだAPKGを画面上で切り替え、親デッキや各サブデッキを選んで演習できます。順番通りとランダムを選べます。
- 4段階の間隔を数字と分・時間・日で指定できます。Ankiから取り込んだ期日と停止状態を参照します。新規や期限が来たカードが尽きたら、短い待ち時間の誤答を繰り上げます。FSRSやAnkiの全スケジューリング挙動は未確認です。
- カードの本文・解答・タグから検索し、演習中でも編集できます。通常の表裏カードを追加できます。採点・編集・追加は同じAPKGを再読込しても保持します。
- 選択中のデッキの「現在の枚数 / 新規の残数」と7色のフラグが見えます。確認のうえで選択範囲の学習状態を新規に戻せます。
- 新規と復習の1日の上限は各9999枚を初期値とし、0で上限なしにできます。残りの新規枚数は上限に達しても確認できます。
- Sprintで制限時間を設定し、一時停止・再開・時間切れ後の続行ができます。タイマーの状態も保存します。
- 採点と直前の取り消しを保存するため、再読み込み後に続けられます。複数タブからの古い採点による上書きを防ぎます。「完了」は直近の採点が正解か簡単のカードを数えます。
- 「画像を拡大」から開き、×か画像の外側を押して閉じられます。WebKitで画像自体をタップして開く操作は検証中です。標準ゲームパッドとキーボードからも演習できます。ゲームパッドは模擬入力で確認しました。
- インストール後にアプリをオフラインで開き、保存済みのAPKGで演習を再開できます。Chromiumのオフライン試験とWebKitのService Worker制御を確認しました。

381MBの合成APKGで、取り込み、画像の表示、元ファイルがなくなったあとの再開をChromiumとLinux WebKitで確認しました。実際の大容量国試デッキ、詳細なAnkiスケジューリング、iPadとゲームパッドの実機は次の確認対象です。GitHub Pagesは公開用の候補を別途確認してから設定します。

## 検証

Node.js 22.12以上または24系列を使います。

```sh
npm ci
npm test
npm run build
```

PythonのPlaywrightを用意した場合、ビルド後に `python test/browser_smoke.py chromium` または `python test/browser_smoke.py webkit` を実行できます。この環境のChromiumは `/usr/bin/chromium` にあります。大容量確認は `python test/large_import.py chromium` または `python test/large_import.py webkit` で行えます。テスト用アーカイブは一時領域に合成し、終了時に削除します。

保存形式の更新を確認するには、別の作業場所で v0.5.0（`7ee7a76`）をビルドし、`python test/storage_upgrade.py /旧版のdist chromium` を実行します。`webkit` に置き換えて同じ確認ができます。
