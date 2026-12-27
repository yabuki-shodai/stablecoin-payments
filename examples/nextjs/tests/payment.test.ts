import { afterEach, expect, it, vi } from 'vitest';
import { pad, toHex } from 'viem';
import { checkPayment } from '../src/lib/payment';
import { chain, merchant, tokens } from '../src/lib/config';
import type { Order } from '../src/lib/products';

vi.hoisted(() => {
  vi.stubEnv('NEXT_PUBLIC_CHAIN_ID', '11155111');
  vi.stubEnv('NEXT_PUBLIC_MERCHANT_ADDRESS', '0x2222222222222222222222222222222222222222');
});

if (!merchant) throw new Error('Missing test merchant');
const order: Order = {
  id: 'order',
  productId: 'ocean',
  currency: 'USDC',
  amount: '1',
  chainId: chain.id,
  merchant,
  status: 'waiting',
  startBlock: '99',
  txHash: null,
  eventIndex: null,
  createdAt: 100000,
  expiresAt: 1000000,
  paidAt: null,
};
const log = {
  address: tokens.USDC.address,
  transactionHash: toHex(1, { size: 32 }),
  blockHash: toHex(2, { size: 32 }),
  blockNumber: '0x64',
  logIndex: '0x7',
  removed: false,
  topics: [
    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
    pad('0x01'),
    pad(merchant),
  ],
  data: toHex(1000000n, { size: 32 }),
};
const candidate: Order = {
  ...order,
  status: 'confirming',
  txHash: log.transactionHash,
  eventIndex: 7,
};
const block = { number: log.blockNumber, hash: log.blockHash, timestamp: '0x65' };
const receipt = {
  transactionHash: log.transactionHash,
  blockHash: block.hash,
  blockNumber: block.number,
  status: '0x1',
  logs: [log],
};

function mockRpc(overrides: Record<string, unknown> = {}) {
  const results: Record<string, unknown> = {
    eth_chainId: toHex(chain.id),
    eth_blockNumber: block.number,
    eth_getLogs: [log],
    eth_getBlockByNumber: block,
    eth_getTransactionReceipt: receipt,
    ...overrides,
  };
  vi.stubGlobal('fetch', async (_url: string, options: { body: string }) => {
    const { id, method } = JSON.parse(options.body);
    return Response.json({ jsonrpc: '2.0', id, result: results[method] });
  });
}

afterEach(() => vi.unstubAllGlobals());

it('候補の検出だけでは購入を確定せず、次の確認で対象イベントを検証する', async () => {
  mockRpc();
  expect(await checkPayment(order, [])).toEqual(candidate);
  expect(await checkPayment(candidate, [])).toMatchObject({ status: 'paid', eventIndex: 7 });
  expect(await checkPayment(candidate, [{ ...candidate, status: 'paid' }])).toEqual({
    status: 'failed',
  });
});

it.each([
  ['レシート未取得', { eth_getTransactionReceipt: null }],
  ['承認待ち', { eth_blockNumber: '0x63' }],
  ['ブロックハッシュ不一致', { eth_getBlockByNumber: { ...block, hash: toHex(3, { size: 32 }) } }],
] as const)('%sの間は購入確定を保留する', async (_, overrides) => {
  mockRpc(overrides);
  expect(await checkPayment(candidate, [])).toBeUndefined();
});

it.each([
  ['取引失敗', { eth_getTransactionReceipt: { ...receipt, status: '0x0' } }],
  ['期限超過', { eth_getBlockByNumber: { ...block, timestamp: '0x400' } }],
  [
    '同じ取引の別イベント',
    {
      eth_getTransactionReceipt: {
        ...receipt,
        logs: [
          { ...log, logIndex: '0x8' },
          { ...log, data: toHex(1, { size: 32 }) },
        ],
      },
    },
  ],
] as const)('%sの場合は購入を拒否する', async (_, overrides) => {
  mockRpc(overrides);
  expect(await checkPayment(candidate, [])).toEqual({ status: 'failed' });
});
