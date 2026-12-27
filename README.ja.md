# stablecoin-payments

[English](README.md) · **日本語**

EVMチェーン上でERC-20の送金データ作成、残高取得、送金履歴検索を行うTypeScript SDKです。

[Next.jsサンプルを起動する](examples/nextjs/README.ja.md)と、JPYC・USDCのQR決済を試せます。購入者がウォレットでQRコードを読み取って送金すると、[アプリ](examples/nextjs/src/lib/payment.ts)がSDKで履歴を検索し、入金を検証します。

**破壊的変更** — SDKの `verifyPayment`、`VerificationParams`、`VerificationResult`、`confirmations` 設定を廃止しました。取引の検証と承認数の確認はアプリ側に移してください。`BaseClient` を継承するクライアントには `findTransfers` の実装が必要です。

## EvmClient

ルートで `npm ci`、`npm run build` を実行すると、パッケージと型宣言を生成できます。`new EvmClient({ chain })` で初期化します。チェーン既定のRPC URLは `rpcUrl`、タイムアウト（既定30秒）は `timeout`（ミリ秒）で変更できます。

| やりたいこと     | [メソッド](src/evm/client.ts)          | 戻り値                                 |
| ---------------- | -------------------------------------- | -------------------------------------- |
| 送金データを作る | `createPayment({ to, token, amount })` | 正の金額を送る未署名のトランザクション |
| 残高を取得する   | `getBalance({ address, token })`       | トークン単位の残高を表す文字列         |
| 送金履歴を探す   | `findTransfers(params)`                | 条件に一致したイベントの配列           |

## findTransfers

[FindTransfersParams](src/types/findTransfers.ts) を渡します。`from` と `to` は少なくとも一方が必須です。両方指定すると両方に一致する履歴を返します。

| 引数        | 型       | 指定方法                                                                                 |
| ----------- | -------- | ---------------------------------------------------------------------------------------- |
| `token`     | `Token`  | 必須。対象チェーンのコントラクトアドレス（ゼロ不可）、名前、シンボル、小数桁数（0〜255） |
| `from`      | `string` | 送金元。ゼロアドレスでミントを検索可能                                                   |
| `to`        | `string` | 送金先。ゼロアドレスでバーンを検索可能                                                   |
| `amount`    | `string` | トークン単位の金額と完全一致。`'0'` も指定可能。省略時は全金額                           |
| `fromBlock` | `bigint` | 必須。検索に含める最初のブロック                                                         |
| `toBlock`   | `bigint` | 検索に含める最後のブロック。省略時は検索開始時に一度だけ取得した最新ブロック             |

対象チェーンの[トークン定義](examples/nextjs/src/lib/config.ts)とウォレットアドレスを使います。JPYCは小数18桁、USDCは6桁です。

```ts
const fromBlock = 1000000n;

// 入金履歴
await client.findTransfers({ token: JPYC, to: merchantAddress, fromBlock });

// 出金履歴
await client.findTransfers({ token: USDC, from: walletAddress, fromBlock });

// 1.5 USDCの入金
await client.findTransfers({ token: USDC, to: merchantAddress, amount: '1.5', fromBlock });

// 期間を指定して特定アドレス間の送金を検索
await client.findTransfers({
  token: JPYC,
  from: senderAddress,
  to: recipientAddress,
  amount: '1000',
  fromBlock,
  toBlock: 1005000n,
});
```

戻り値は `Promise<Transfer[]>` です。`blockNumber`（bigint）、`eventIndex`（実際のログ番号）の順に昇順で並びます。各要素には `txId`、`blockHash`、`from`、`to`、`amount`（トークン単位の文字列）、`token` も含まれます。自己送金や同じ取引に含まれる複数イベントも個別に返し、削除済みログは除外します。

該当する履歴がない場合や、`toBlock` 省略時に開始ブロックが最新ブロックを超える場合は `[]` を返します。トークンやアドレスの不正、検索条件の不足、金額の形式不正・負数・精度超過・uint256超過、ブロック範囲の不正（負数、bigint以外、逆順）はRPC呼び出し前に `ValidationError` になります。チェーンIDの不一致、ログのハッシュや番号の不正、RPCエラーでは例外が発生し、途中までの結果も返しません。

**検索結果は決済の成立を保証しません。** 未確定のブロックの送金も含むため、チェーンの再編成で結果が変わることがあります。取引の検証、必要な承認数の判断、注文との紐付け、二重計上防止は利用者の責務です。SDKは検索状態を保存しないため、繰り返し検索すると同じ履歴が返ることがあります。最大500ブロックずつ順番に検索し、一致した全件をメモリに保持するため、範囲が広いほどRPCリクエスト数やメモリ使用量が増える可能性があります。
