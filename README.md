# APKG Simulator 新版の開発

既存の公開版と分けた作業フォルダです。Anki 25.09から書き出したAPKGを基準にします。

## GitHubに載せるまでの順番

1. このフォルダで開発と確認を続けます。この間にGitHub側で行う操作はありません。
2. 新版を別URLで公開するときに、GitHubに入り、右上の「＋」から「New repository」を選びます。
3. 名前を入れます。例は `apkg-simulator-next` です。無料のGitHub Pagesで公開する場合は「Public」を選びます。ローカル側にすでにファイルがあるので、READMEなどの自動追加は空のまま「Create repository」を押します。
4. 新リポジトリのURLに、このフォルダのコードを送ります。公開の許可を受けてからGitHub Actionsのワークフローを用意し、新リポジトリの「Settings → Pages → Build and deployment → Source」で「GitHub Actions」を選びます。
5. 新版のURLでiPadのSafariとホーム画面から取り込み、採点、途中再開を試します。既存アプリのURLは引き続き利用できます。新版の保存場所は別のIndexedDB名を使います。

GitHub連携を一部のリポジトリだけに許可している場合は、書き込みが必要になった時点で新版のリポジトリが対象か確認します。

[GitHub公式のリポジトリ作成手順](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
[GitHub公式のPages公開手順](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## 現在通る範囲

- Anki 25.09の現行APKGと旧形式の読み込み。カード、テンプレート、親子デッキ名、CSS、メディア、元の学習状態を読み取ります。
- 通常カードと基本の穴埋めの表示。既存版からカードの描画、国試カードの幅調整、穴埋め処理を切り出して再利用しています。読み込んだ文書のスクリプトは実行せず、画像は手元のAPKGから読み込みます。
- この段階で演習できるのはAPKGの新規カードです。4段階採点は試作の固定間隔を使います。新規など今すぐ出せるカードが尽きたら、誤答を待たずに出します。
- 採点を保存して再読み込み後に続けられます。同じファイルを選び直しても、保存済みの採点を維持します。

時間設定、取り消し、Ankiの期日計算とFSRS、サブデッキ別の演習、国試カードの複雑な形式、物理ゲームパッド、大容量APKGとiPad実機は次の確認対象です。今回の試作を公開していません。

## 検証

Node.js 22.12以上または24系列を使います。

```sh
npm ci
npm test
npm run build
```

PythonのPlaywrightを用意した場合、ビルド後に `python test/browser_smoke.py chromium` または `python test/browser_smoke.py webkit` を実行できます。この環境のChromiumは `/usr/bin/chromium` にあります。テストにはAnkiで書き出した合成APKGだけを使っています。
