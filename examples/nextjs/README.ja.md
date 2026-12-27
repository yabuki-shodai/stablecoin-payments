# Next.jsで試すJPYC・USDCのQR決済

[English](README.md) · **日本語** · [SDKの概要](../../README.ja.md)

デジタルアートの購入時にSDKで送金を検索し、アプリで入金を検証するサンプルです。購入者はウォレットでQRコードを読み取って送金します。アプリへのウォレット接続や取引ハッシュの入力は不要です。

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

SDKの機能は `createPayment`（未署名の送金データ作成）、`getBalance`（残高取得）、`findTransfers`（送金履歴検索）です。**破壊的変更** として、SDKの `verifyPayment` と `confirmations` 設定を廃止しました。

1. `createPaymentUri` が `parseAmount` で金額を最小単位に変換し、外部ウォレット用のQRコードに使うURIを作ります。
2. `findCandidate` が `findTransfers` で注文開始の次のブロックから最新まで、受取先・トークン・金額に一致する入金を探します。自己送金と使用済みの入金を除き、ブロックと注文期間を確認して取引ハッシュとログ番号を保存します。この段階では確認中です。
3. 次の `checkPayment` でアプリがviemを使い、取引成功、1承認、レシートとブロックの整合性、対象ログの番号・トークン・受取先・金額を検証します。注文期間と重複使用も確認してから購入履歴に追加します。

[検索の引数・戻り値と入出金、金額指定、アドレス間の検索例](../../README.ja.md#findtransfers)も参照してください。両端を含む範囲に一致する履歴がなければ空配列を返します。入力不正やRPCエラーは例外になります。

## デモの制約

- [進行中の注文と購入履歴](src/components/history.tsx)はブラウザに保存します。別のブラウザとは共有されません。
- 同じ受取先に同じトークン・金額の送金が重なると、どの購入者の入金かを区別できません。本人確認や本番の商品の引き渡しにこの判定だけを使わないでください。
- デモは1承認で購入履歴を更新します。ブロックの再編成で結果が変わる可能性があります。未確定の送金も検索結果に含まれ、同じ入金が繰り返し返ることがあります。取引の検証、承認数の判断、注文との紐付け、二重計上防止はアプリが担当します。広範囲の検索ではRPC呼び出しとメモリ使用量が増えます。
