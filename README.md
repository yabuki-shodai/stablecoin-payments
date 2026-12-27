# stablecoin-payments

**English** · [日本語](README.ja.md)

A TypeScript SDK for preparing ERC-20 transfers, checking balances, and verifying payments on EVM chains.

[Run the Next.js example](examples/nextjs/README.md) to try QR payments with JPYC or USDC. The buyer scans a QR code and sends the payment from their wallet. The app finds the transfer with viem and verifies it with the SDK.

[See the payment code](examples/nextjs/src/lib/payment.ts) for SDK initialization, amount conversion, and payment verification.

## EvmClient

| Task               | [Method](src/evm/client.ts)                  | Result                                                   |
| ------------------ | -------------------------------------------- | -------------------------------------------------------- |
| Prepare a transfer | `createPayment({ to, token, amount })`       | An unsigned transaction                                  |
| Check a balance    | `getBalance({ address, token })`             | A string in token units                                  |
| Verify a payment   | `verifyPayment({ to, token, amount, txId })` | An object with status `pending`, `verified`, or `failed` |
| Watch for payment  | `watchPayment(params)`                       | A function that stops the watcher                        |

Pass amounts as strings in token units. For example, use `amount: '1'` for 1 USDC. For verification, pass the transaction hash as `txId`.

By default, `verifyPayment()` returns `pending` until the transaction's block is finalized. You can set `confirmations` to `'safe'` or a positive integer when creating the client.

## Watch for a payment

When you don't have a transaction hash, pass the first block to search (`bigint`, inclusive) recorded when the order was created.

```ts
const stop = client.watchPayment({
  to: merchantAddress,
  token: usdc,
  amount: '1',
  fromBlock: orderStartBlock,
  onPayment: ({ txId, eventIndex, blockNumber }) => {
    console.log(txId, eventIndex, blockNumber);
  },
  onError: (error) => console.error(error),
});
```

The watcher checks the recipient, token, exact amount, receipt and client confirmation policy (default `finalized`). It stops after one verified match. Call `stop()` on cancellation, expiry or cleanup.

The watcher rechecks blocks with pending transfers while continuing to scan new blocks. If the last scanned block changes during a reorganization, the watcher scans again from `fromBlock`. Once the watcher stops, it no longer checks for reorganizations.

Set `pollingInterval` in milliseconds (default 4000). The watcher reports RPC errors to `onError` and retries even if the handler throws or rejects. If `onPayment` throws or rejects, the watcher reports the error without repeating delivery.

Independent watchers can report the same transfer. The SDK cannot distinguish overlapping orders with identical payment details. Match payments to orders in your app and deduplicate by chain ID, transaction hash and log index.
