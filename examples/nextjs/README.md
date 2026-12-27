# QR payments with JPYC and USDC in Next.js

**English** · [日本語](README.ja.md) · [SDK overview](../../README.md)

This example uses the SDK to find transfers and verifies payments for digital art in the app. Buyers scan a QR code with their wallet. They don't need to connect a wallet to the app or enter a transaction hash.

## Run the example

From the repository root, install the dependencies for the SDK and the app.

```sh
npm ci
npm ci --prefix examples/nextjs
```

Create `examples/nextjs/.env.local` and replace the placeholder with your public receiving address. The app needs no private key.

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xYOUR_PUBLIC_ADDRESS
```

The [network configuration](src/lib/config.ts) defaults to Sepolia (`11155111`). **Ethereum mainnet (`1`) uses real funds.** After changing these settings, restart the development server or rebuild the production app.

```sh
npm run dev --prefix examples/nextjs
```

## Try a payment

On Sepolia, get test [JPYC](https://faucet.jpyc.co.jp/) or [USDC](https://faucet.circle.com/) and some [ETH for gas](https://www.alchemy.com/faucets/ethereum-sepolia).

1. Open the [gallery](http://localhost:3000), select an artwork, and choose **100 JPYC** or **1 USDC** to display the QR code.
2. Scan the code with a wallet that supports ERC-20 payment requests. Check the network, recipient, and amount, then send the payment within 15 minutes.
3. Once the app verifies the payment, **Purchases** opens. Select the artwork to view it at full size.

The app keeps checking for payment while the page is open, even if you close the dialog. It resumes checking when you reload the page.

## How it works

Start with [lib/payment.ts](src/lib/payment.ts) for the SDK calls and [components/payment.tsx](src/components/payment.tsx) for the payment dialog and polling.

The SDK provides `createPayment` (unsigned transfer data), `getBalance` (token balance) and `findTransfers` (transfer history). **Breaking change** — The SDK removed `verifyPayment` and the `confirmations` setting.

1. `createPaymentUri` uses `parseAmount` to convert the amount to the smallest unit and builds a QR payment URI for the external wallet.
2. `findCandidate` calls `findTransfers` from the block after the order starts through the latest block, matching the recipient, token and amount. It skips self-transfers and used events, checks the block and order window, then saves the transaction hash and log index. The order stays in the confirming state.
3. On the next `checkPayment` call, the app uses viem to check transaction success, one confirmation, the receipt against the block and the exact log index, token, recipient and amount. It checks the order window and prevents reuse before recording the purchase.

See the [arguments, return value and examples for incoming, outgoing, exact amount and address pair searches](../../README.md#findtransfers). A search returns an empty array if nothing matches in the inclusive range. Invalid inputs and RPC failures raise exceptions.

## Demo limitations

- The app stores the [active order and purchase history](src/components/history.tsx) in the current browser. Other browsers don't share this data.
- If two buyers send the same amount of the same token to the same address at overlapping times, the app can't tell who paid for which order. Do not rely on this check alone to identify buyers or fulfill orders in production.
- The demo records a purchase after one confirmation. A chain reorganization can change the result. Searches can return unfinalized events and repeat earlier results. The app handles verification, confirmation policy, order matching and duplicate prevention. Wider searches can increase RPC calls and memory use.
