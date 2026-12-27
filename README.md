# stablecoin-payments

**English** · [日本語](README.ja.md)

A TypeScript SDK for preparing ERC-20 transfers, checking balances, and searching transfer history on EVM chains.

[Run the Next.js example](examples/nextjs/README.md) to try QR payments with JPYC or USDC. The buyer scans a QR code and sends the payment from their wallet. The [app](examples/nextjs/src/lib/payment.ts) searches for transfers with the SDK and verifies each payment itself.

**Breaking change** — The SDK no longer provides `verifyPayment`, `VerificationParams`, `VerificationResult`, or the `confirmations` setting. Move verification and confirmation checks into your app. Custom clients extending `BaseClient` must implement `findTransfers`.

## EvmClient

Run `npm ci` and `npm run build` in the repository root to build the package and type declarations. Create a client with `new EvmClient({ chain })`. You can override the chain's default RPC URL with `rpcUrl` and the 30-second timeout with `timeout` in milliseconds.

| Task                    | [Method](src/evm/client.ts)            | Result                                        |
| ----------------------- | -------------------------------------- | --------------------------------------------- |
| Prepare a transfer      | `createPayment({ to, token, amount })` | An unsigned transaction for a positive amount |
| Check a balance         | `getBalance({ address, token })`       | A string in token units                       |
| Search transfer history | `findTransfers(params)`                | An array of matching events                   |

## findTransfers

Pass a [FindTransfersParams](src/types/findTransfers.ts) object. Supply at least one of `from` and `to`. If you supply both, both must match.

| Argument    | Type     | Meaning                                                                                |
| ----------- | -------- | -------------------------------------------------------------------------------------- |
| `token`     | `Token`  | Required. Use the chain's nonzero contract address, name, symbol and decimals (0–255). |
| `from`      | `string` | Sender. Use the zero address to search for mints.                                      |
| `to`        | `string` | Recipient. Use the zero address to search for burns.                                   |
| `amount`    | `string` | Exact amount in token units, including `'0'`. Omit to include all amounts.             |
| `fromBlock` | `bigint` | Required. First block, inclusive.                                                      |
| `toBlock`   | `bigint` | Last block, inclusive. Defaults to the latest height read once at the start.           |

Use [token definitions](examples/nextjs/src/lib/config.ts) and wallet addresses for your chain. JPYC uses 18 decimals and USDC uses 6.

```ts
const fromBlock = 1000000n;

// Incoming transfers
await client.findTransfers({ token: JPYC, to: merchantAddress, fromBlock });

// Outgoing transfers
await client.findTransfers({ token: USDC, from: walletAddress, fromBlock });

// Exactly 1.5 USDC
await client.findTransfers({ token: USDC, to: merchantAddress, amount: '1.5', fromBlock });

// Between two addresses in a fixed range
await client.findTransfers({
  token: JPYC,
  from: senderAddress,
  to: recipientAddress,
  amount: '1000',
  fromBlock,
  toBlock: 1005000n,
});
```

The promise resolves to `Transfer[]` sorted by `blockNumber` (bigint), then `eventIndex` (the actual log index), both ascending. Each event includes `txId`, `blockHash`, `from`, `to`, `amount` (a string in token units), and `token`. Self-transfers and multiple events in one transaction are included. Removed logs are excluded.

You get `[]` if nothing matches or if the starting block exceeds the latest height when `toBlock` is omitted. Invalid tokens, addresses, missing filters, malformed or negative amounts, excess precision, uint256 overflow and invalid ranges (negative, non-bigint or reversed) raise `ValidationError` before any RPC call. A chain mismatch, invalid log metadata or an RPC failure rejects the entire search, even if earlier batches succeeded.

**A search result does not guarantee payment.** Results may include unfinalized blocks and can change after a chain reorganization. Your application must verify transactions, decide how many confirmations to require, match events to orders and prevent double counting. The SDK keeps no search state, so repeated searches can return the same events. It queries up to 500 blocks at a time in sequence and collects all matches in memory. Wider ranges can increase both RPC traffic and memory use.
