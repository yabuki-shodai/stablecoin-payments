import { isAddress, zeroAddress } from 'viem';
import { mainnet, sepolia } from 'viem/chains';

const chainId = process.env.NEXT_PUBLIC_CHAIN_ID ?? String(sepolia.id);
if (chainId !== String(mainnet.id) && chainId !== String(sepolia.id)) {
  throw new Error('NEXT_PUBLIC_CHAIN_ID must be 1 or 11155111');
}
export const chain = chainId === String(mainnet.id) ? mainnet : sepolia;
export const isMainnet = chain.id === mainnet.id;

export const tokens = {
  JPYC: {
    name: 'JPY Coin',
    symbol: 'JPYC',
    decimals: 18,
    address: '0xe7c3d8c9a439fede00d2600032d5db0be71c3c29',
  },
  USDC: {
    name: 'USD Coin',
    symbol: 'USDC',
    decimals: 6,
    address: isMainnet
      ? '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48'
      : '0x1c7d4b196cb0c7b01d743fbc6116a902379c7238',
  },
} as const;

const address = process.env.NEXT_PUBLIC_MERCHANT_ADDRESS?.trim();
export const merchant =
  address &&
  isAddress(address) &&
  address !== zeroAddress &&
  !Object.values(tokens).some((t) => t.address === address.toLowerCase())
    ? address
    : undefined;
