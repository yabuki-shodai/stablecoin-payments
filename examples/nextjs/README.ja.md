# Next.jsで試すJPYC・USDCのQR決済

[English](README.md) · **日本語** · [SDKの概要](../../README.ja.md)

JPYCまたはUSDCでデジタルアートを購入するQR決済のサンプルです。

## Sepoliaを使ってローカルで起動する

Node.js 24とnpmを使用します。コマンドはすべてリポジトリのルートで実行してください。

### 1. 依存パッケージをインストールする

```sh
npm ci
npm ci --prefix examples/nextjs
```

サンプルはSDKの `src/` を直接読み込むため、SDKのビルドは不要です。

### 2. 受取先アドレスを設定する

`examples/nextjs/.env.local` を作成し、`0xYOUR_PUBLIC_ADDRESS` をトークンを受け取るウォレットの公開アドレスに置き換えてください。送金には別のウォレットを使います。

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xYOUR_PUBLIC_ADDRESS
```

Sepoliaで試す場合はチェーンIDを `11155111` のままにしてください。**Ethereumメインネット（`1`）では実際の資金を使います。** どちらの設定値もブラウザから見えるため、秘密鍵やシードフレーズは入力しないでください。

### 3. 開発サーバーを起動する

```sh
npm run dev --prefix examples/nextjs
```

[http://localhost:3000](http://localhost:3000) またはターミナルに表示されたローカルURLを開きます。`.env.local` を変更したら、開発サーバーを再起動してください。

支払いボタンが押せない場合は、`NEXT_PUBLIC_MERCHANT_ADDRESS` に有効なEVMアドレスが設定されているか確認してください。ゼロアドレスと[設定済みのJPYC・USDCのコントラクトアドレス](src/lib/config.ts)は使えません。

## テスト決済を試す

1. 送金用ウォレットでSepoliaを選び、テスト用の [JPYC](https://faucet.jpyc.co.jp/) または [USDC](https://faucet.circle.com/) と、[ガス代用のSepolia ETH](https://www.alchemy.com/faucets/ethereum-sepolia) を用意します。
2. ギャラリーで作品を選び、**100 JPYC** または **1 USDC** を押してQRコードを表示します。
3. ERC-20の送金リクエストに対応したウォレットでQRコードを読み取ります。ネットワーク、受取先、金額を確認し、注文開始から15分以内に送金がブロックに含まれるよう、時間に余裕を持って送金してください。
4. ページを開いたまま待ちます。アプリが入金を確認すると、購入履歴（**Purchases**）が自動で開きます。
