# Next.jsで試すJPYC・USDCのQR決済

SDKの使い方は [lib/payment.ts](src/lib/payment.ts)、通貨選択からQR表示、入金確認までの流れは [components/payment.tsx](src/components/payment.tsx) で確認できます。

| 読む場所                                   | 処理                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| [初期化](src/lib/payment.ts#L6)            | チェーンと必要な承認数を指定して `EvmClient` を作る                                 |
| [createPaymentUri](src/lib/payment.ts#L14) | SDKの `parseAmount()` で金額を最小単位に変換し、送金先と一緒にQRコード用のURIにする |
| [checkPayment](src/lib/payment.ts#L21)     | 取引ハッシュがあれば、SDKの `verifyPayment()` で受取先・トークン・金額を検証する    |
| [findPayment](src/lib/payment.ts#L71)      | 取引ハッシュがまだなければ、viemで注文開始後の `Transfer` イベントを探す            |

外部ウォレットからアプリに取引ハッシュは返りません。送金を検出したらハッシュを保存し、次の確認でSDKを呼びます。`pending` の間は待機し、`verified` で注文期間とイベントが一致したら購入履歴に追加します。

## 起動

リポジトリのルートで実行します。

```sh
npm ci
npm ci --prefix examples/nextjs
```

`examples/nextjs/.env.local` に次の2行を記入し、受取先を自分の公開アドレスに置き換えてください。秘密鍵は不要です。

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xここに受取先アドレスを記入
```

```sh
npm run dev --prefix examples/nextjs
```

1. [ギャラリー](http://localhost:3000)で作品を選び、支払いダイアログで JPYC または USDC を押すとQRコードが表示されます。
2. ERC-20の送金リクエストに対応したウォレットで読み取り、ネットワーク、受取先、金額を確認して15分以内に送金します。アプリへのウォレット接続や取引ハッシュの入力は不要です。
3. 入金を確認すると購入履歴が開きます。作品を選ぶと拡大表示できます。

ダイアログを閉じてもページを開いている間は入金確認が続きます。再読み込み後は自動で確認を再開します。

[ネットワーク設定](src/lib/config.ts)は既定でSepolia（`11155111`）です。Ethereumメインネット（`1`）では実際の資金を使います。設定の変更後は開発サーバーを再起動してください。本番ビルドには再ビルドが必要です。

## デモの制約

- [進行中の注文と購入履歴](src/components/history.tsx)はブラウザに保存します。別のブラウザとは共有されません。
- 同じ受取先に同じトークン・金額の送金が重なると、どの購入者の入金かを区別できません。本人確認や本番の商品の引き渡しにこの判定だけを使わないでください。
- デモは1承認で購入履歴を更新します。ブロックの再編成で結果が変わる可能性があります。SDKの既定値は `finalized` です。

## Sepoliaのテスト用トークン

[JPYC](https://faucet.jpyc.co.jp/) または [USDC](https://faucet.circle.com/) と、ガス代用の [ETH](https://www.alchemy.com/faucets/ethereum-sepolia) を用意してください。
