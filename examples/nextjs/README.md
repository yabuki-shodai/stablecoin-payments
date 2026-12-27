# QR payments with JPYC and USDC in Next.js

**English** · [日本語](README.ja.md) · [SDK overview](../../README.md)

This example lets buyers pay for digital art with JPYC or USDC using a QR code.

## Run locally on Sepolia

Use Node.js 24 and npm. Run all commands from the repository root.

### 1. Install dependencies

```sh
npm ci
npm ci --prefix examples/nextjs
```

The example imports the SDK directly from `src/`, so you can skip the SDK build.

### 2. Set the receiving address

Create `examples/nextjs/.env.local` and replace `0xYOUR_PUBLIC_ADDRESS` with the public address of the wallet that will receive the tokens. Use a different wallet to send the payment.

```dotenv
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_MERCHANT_ADDRESS=0xYOUR_PUBLIC_ADDRESS
```

Keep the chain ID set to `11155111` for Sepolia. **Ethereum mainnet (`1`) uses real funds.** Both values are visible in the browser. Never enter a private key or seed phrase.

### 3. Start the development server

```sh
npm run dev --prefix examples/nextjs
```

Open [http://localhost:3000](http://localhost:3000) or the local URL printed in the terminal. Restart the server after editing `.env.local`.

If the payment buttons are disabled, check `NEXT_PUBLIC_MERCHANT_ADDRESS`. It must be a valid EVM address other than the zero address or either [configured token contract](src/lib/config.ts).

## Try a test payment

1. In your sending wallet, select Sepolia and get test [JPYC](https://faucet.jpyc.co.jp/) or [USDC](https://faucet.circle.com/) and some [Sepolia ETH for gas](https://www.alchemy.com/faucets/ethereum-sepolia).
2. Select an artwork in the gallery and choose **100 JPYC** or **1 USDC** to display a QR code.
3. Scan the code with a wallet that supports ERC-20 payment requests. Check the network, recipient and amount. Send early enough for the transfer to be included in a block within 15 minutes of starting the order.
4. Keep the page open. Once the app verifies the payment, **Purchases** opens automatically.
