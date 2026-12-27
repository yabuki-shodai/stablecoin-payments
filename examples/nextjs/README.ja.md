# Next.jsで試すJPYC・USDCのQR決済

[English](README.md) · **日本語** · [SDKの概要](../../README.ja.md)

デジタルアートの購入時にSDKで入金を検証するサンプルです。購入者はウォレットでQRコードを読み取って送金します。アプリへのウォレット接続や取引ハッシュの入力は不要です。

## 起動

リポジトリのルートで、SDKとアプリの依存パッケージをインストールします。

```sh
npm ci
npm ci --prefix examples/nextjs
```

`examples/nextjs/.env.local` を作成し、`0xYOUR_PUBLIC_ADDRESS` を自分の受取用の公開アドレスに置き換えてください。秘密鍵は不要です。

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xYOUR_PUBLIC_ADDRESS
```

[ネットワーク設定](src/lib/config.ts)の既定値はSepolia（`11155111`）です。**Ethereumメインネット（`1`）では実際の資金を使います。** 設定を変更したら、開発環境ではサーバーを再起動し、本番環境ではアプリを再ビルドしてください。

```sh
npm run dev --prefix examples/nextjs
```

## 決済を試す

Sepoliaでは、テスト用の [JPYC](https://faucet.jpyc.co.jp/) または [USDC](https://faucet.circle.com/) と、ガス代用の [ETH](https://www.alchemy.com/faucets/ethereum-sepolia) を用意してください。

1. [ギャラリー](http://localhost:3000)で作品を選び、**100 JPYC** または **1 USDC** を押すとQRコードが表示されます。
2. ERC-20の送金リクエストに対応したウォレットで読み取ります。ネットワーク、受取先、金額を確認して15分以内に送金してください。
3. 入金を確認すると購入履歴（**Purchases**）が開きます。作品を選ぶと拡大表示できます。

ダイアログを閉じてもページを開いている間は入金確認が続きます。再読み込み後は自動で確認を再開します。

## 決済の仕組み

SDKの呼び出しは [lib/payment.ts](src/lib/payment.ts)、決済ダイアログと定期的な入金確認は [components/payment.tsx](src/components/payment.tsx) で確認できます。

| 読む場所                                   | 処理                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| [初期化](src/lib/payment.ts#L7)            | チェーンと必要な承認数を指定して `EvmClient` を作る                           |
| [createPaymentUri](src/lib/payment.ts#L14) | `parseAmount()` で金額をトークンの最小単位に変換し、QRコード用の送金URIを作る |
| [findPayment](src/lib/payment.ts#L71)      | viemで注文開始後の `Transfer` イベントから条件に合う送金を探す                |
| [checkPayment](src/lib/payment.ts#L21)     | 取引ハッシュを `verifyPayment()` に渡し、受取先・トークン・金額を検証する     |

外部ウォレットからアプリに取引ハッシュは返りません。アプリは送金を検出したらハッシュを保存し、次の確認でSDKを呼びます。`pending` の間は確認を繰り返します。`verified` になり、注文期間とイベントが一致したら購入履歴に追加します。

## デモの制約

- [進行中の注文と購入履歴](src/components/history.tsx)はブラウザに保存します。別のブラウザとは共有されません。
- 同じ受取先に同じトークン・金額の送金が重なると、どの購入者の入金かを区別できません。本人確認や本番の商品の引き渡しにこの判定だけを使わないでください。
- デモは1承認で購入履歴を更新します。ブロックの再編成で結果が変わる可能性があります。SDKの既定値は `finalized` です。
