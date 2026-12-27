import { afterEach, describe, expect, it, vi } from 'vitest';
import { maxUint256, pad, toHex, zeroAddress } from 'viem';
import { polygon } from 'viem/chains';
import {
  EvmClient,
  ValidationError,
  type BaseClient,
  type FindPaymentParams,
  type FindPaymentResult,
} from '../../src/index.ts';

const client = new EvmClient({ chain: polygon, rpcUrl: 'https://rpc.invalid' });
const contract = '0x1111111111111111111111111111111111111111';
const token = {
  name: 'Test JPYC',
  symbol: 'JPYC',
  address: contract,
  decimals: 18,
};
const to = '0x2222222222222222222222222222222222222222';
const from = '0x3333333333333333333333333333333333333333';
const params: FindPaymentParams = { to, token, amount: '1000', fromBlock: 16n };
const txId = '0x' + 'a'.repeat(64);
const otherId = '0x' + 'b'.repeat(64);
const block = { number: '0x10', hash: '0x' + 'c'.repeat(64) };
const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const units = 1000n * 10n ** 18n;
const log = {
  address: token.address,
  topics: [topic, pad(from), pad(to)],
  data: toHex(units, { size: 32 }),
  logIndex: '0x7',
  blockHash: block.hash,
  blockNumber: block.number,
  transactionHash: txId,
  removed: false,
};
const receipt = {
  blockHash: block.hash,
  blockNumber: block.number,
  transactionHash: txId,
  status: '0x1',
  logs: [log],
};
const expected: FindPaymentResult = { txId, eventIndex: 7, blockNumber: 16n, from };

function mockRpc(overrides: Record<string, unknown> = {}) {
  const results: Record<string, unknown> = {
    eth_chainId: toHex(polygon.id),
    eth_getBlockByNumber: block,
    eth_blockNumber: block.number,
    eth_getLogs: [log],
    eth_getTransactionReceipt: receipt,
    ...overrides,
  };
  const calls: { method: string; params: unknown[] }[] = [];
  vi.stubGlobal('fetch', async (_url: string, options: { body: string }) => {
    const { id, method, params = [] } = JSON.parse(options.body);
    calls.push({ method, params });
    const value = results[method];
    const result = typeof value === 'function' ? value(...params) : value;
    if (result instanceof Error) {
      return Response.json({
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: result.message },
      });
    }
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  return (method: string) =>
    calls.filter((call) => call.method === method).map((call) => call.params[0]);
}

afterEach(() => vi.unstubAllGlobals());

describe('findPayment', () => {
  it('BaseClient 経由で終了ブロックを省略し、確定済みの JPYC 入金を返す', async () => {
    const calls = mockRpc();
    const base: BaseClient<unknown> = client;
    expect(await base.findPayment(params)).toEqual(expected);
    expect(calls('eth_getLogs')).toEqual([
      {
        address: token.address,
        topics: [topic, null, pad(to)],
        fromBlock: '0x10',
        toBlock: '0x10',
      },
    ]);
    expect(calls('eth_getBlockByNumber')).toEqual(['finalized']);
  });

  it('開始と終了が同じブロックでも USDC の小数第6位まで照合する', async () => {
    const usdc = { ...token, name: 'Test USDC', symbol: 'USDC', decimals: 6 };
    const transfer = { ...log, data: toHex(1000001n, { size: 32 }) };
    mockRpc({
      eth_getLogs: [transfer],
      eth_getTransactionReceipt: { ...receipt, logs: [transfer] },
    });
    expect(
      await client.findPayment({ ...params, token: usdc, amount: '1.000001', toBlock: 16n }),
    ).toEqual(expected);
  });

  it('順不同の候補をブロック番号とログ番号の昇順で検証し、最初の入金で終了する', async () => {
    const calls = mockRpc({
      eth_getBlockByNumber: (tag: string) =>
        tag === 'finalized' ? { ...block, number: '0x500' } : block,
      eth_getLogs: [
        { ...log, blockNumber: '0x11', logIndex: '0x1', transactionHash: otherId },
        { ...log, logIndex: '0x8', transactionHash: otherId },
        log,
      ],
    });
    expect(await client.findPayment(params)).toEqual(expected);
    expect(calls('eth_getTransactionReceipt')).toEqual([txId]);
    expect(calls('eth_getLogs')).toHaveLength(1);
    expect(calls('eth_getBlockByNumber')).toEqual(['finalized', '0x10']);
  });

  it('同じ取引の別の送金元のログを飛ばし、レシートを一度だけ取得する', async () => {
    const first = { ...log, logIndex: '0x2' };
    const calls = mockRpc({
      eth_getLogs: [first, log],
      eth_getTransactionReceipt: {
        ...receipt,
        logs: [{ ...first, topics: [topic, pad(contract), pad(to)] }, log],
      },
    });
    expect(await client.findPayment(params)).toEqual(expected);
    expect(calls('eth_getTransactionReceipt')).toEqual([txId]);
  });

  it('最初の取引が失敗していても後続の取引を検証する', async () => {
    const calls = mockRpc({
      eth_getLogs: [{ ...log, transactionHash: otherId, logIndex: '0x1' }, log],
      eth_getTransactionReceipt: (hash: string) =>
        hash === otherId ? { ...receipt, transactionHash: otherId, status: '0x0' } : receipt,
    });
    expect(await client.findPayment(params)).toEqual(expected);
    expect(calls('eth_getTransactionReceipt')).toEqual([otherId, txId]);
  });

  it.each([
    ['過少入金', { data: toHex(units - 1n, { size: 32 }) }],
    ['過剰入金', { data: toHex(units + 1n, { size: 32 }) }],
    ['別の宛先', { topics: [topic, pad(from), pad(contract)] }],
    ['別のトークン', { address: from }],
    ['自己送金', { topics: [topic, pad(to), pad(to)] }],
    ['削除済み', { removed: true }],
  ])('%s のログはレシートを取得せず除外する', async (_, change) => {
    const calls = mockRpc({ eth_getLogs: [{ ...log, ...change }] });
    expect(await client.findPayment(params)).toBeNull();
    expect(calls('eth_getTransactionReceipt')).toEqual([]);
  });

  it.each([
    ['未取得', null],
    ['取引失敗', { ...receipt, status: '0x0' }],
    ['別のブロック', { ...receipt, blockNumber: '0xf' }],
    ['ブロックハッシュ不一致', { ...receipt, blockHash: otherId }],
    ['ログ番号不一致', { ...receipt, logs: [{ ...log, logIndex: '0x1' }] }],
    ['送金元不一致', { ...receipt, logs: [{ ...log, topics: [topic, pad(contract), pad(to)] }] }],
    ['金額不一致', { ...receipt, logs: [{ ...log, data: toHex(1n, { size: 32 }) }] }],
    ['トークン不一致', { ...receipt, logs: [{ ...log, address: from }] }],
    ['削除済み', { ...receipt, logs: [{ ...log, removed: true }] }],
  ])('レシートが%sの場合は入金を返さない', async (_, result) => {
    mockRpc({
      eth_getTransactionReceipt: result,
      eth_getBlockByNumber: (tag: string) => (tag === '0xf' ? { ...block, number: tag } : block),
    });
    expect(await client.findPayment(params)).toBeNull();
  });

  it('検索ログとレシートのブロックハッシュが異なる場合は除外する', async () => {
    mockRpc({ eth_getLogs: [{ ...log, blockHash: otherId }] });
    expect(await client.findPayment(params)).toBeNull();
  });

  it.each(['safe', 'finalized'] as const)('%s を検索上限にする', async (confirmations) => {
    const calls = mockRpc();
    const evm = new EvmClient({ chain: polygon, confirmations });
    expect(await evm.findPayment({ ...params, toBlock: 100n })).toEqual(expected);
    expect(calls('eth_getBlockByNumber')).toEqual([confirmations]);
    expect(calls('eth_getLogs')).toMatchObject([{ toBlock: '0x10' }]);
  });

  it('承認数が不足していればログを検索しない', async () => {
    const calls = mockRpc();
    const evm = new EvmClient({ chain: polygon, confirmations: 2 });
    expect(await evm.findPayment(params)).toBeNull();
    expect(calls('eth_getLogs')).toEqual([]);
  });

  it('取引のブロックを1承認目として検索上限を計算する', async () => {
    const calls = mockRpc({ eth_blockNumber: '0x12' });
    const evm = new EvmClient({ chain: polygon, confirmations: 3 });
    expect(await evm.findPayment(params)).toEqual(expected);
    expect(calls('eth_getLogs')).toMatchObject([{ toBlock: '0x10' }]);
    expect(calls('eth_blockNumber')).toHaveLength(1);
  });

  it('最初の500ブロックが空なら次の範囲の先頭も検索する', async () => {
    const blockNumber = toHex(500n);
    const candidate = { ...log, blockNumber };
    const calls = mockRpc({
      eth_getBlockByNumber: { ...block, number: blockNumber },
      eth_getLogs: ({ fromBlock }: { fromBlock: string }) =>
        fromBlock === blockNumber ? [candidate] : [],
      eth_getTransactionReceipt: { ...receipt, blockNumber, logs: [candidate] },
    });
    expect(await client.findPayment({ ...params, fromBlock: 0n })).toEqual({
      ...expected,
      blockNumber: 500n,
    });
    expect(calls('eth_getLogs')).toMatchObject([
      { fromBlock: '0x0', toBlock: '0x1f3' },
      { fromBlock: '0x1f4', toBlock: '0x1f4' },
    ]);
  });

  it.each([1, 500, 501, 1001])(
    '%i ブロックに入金がない場合は両端を含めて重複や欠落なく検索する',
    async (count) => {
      const calls = mockRpc({
        eth_getBlockByNumber: { ...block, number: '0x500' },
        eth_getLogs: [],
      });
      expect(
        await client.findPayment({ ...params, fromBlock: 0n, toBlock: BigInt(count - 1) }),
      ).toBeNull();
      const ranges = [
        { fromBlock: '0x0', toBlock: toHex(Math.min(count - 1, 499)) },
        { fromBlock: '0x1f4', toBlock: toHex(Math.min(count - 1, 999)) },
        { fromBlock: '0x3e8', toBlock: '0x3e8' },
      ];
      expect(calls('eth_getLogs')).toMatchObject(ranges.slice(0, Math.ceil(count / 500)));
    },
  );

  it.each([
    { to: 'invalid' },
    { to: zeroAddress },
    { token: null },
    { token: { ...token, decimals: -1 } },
    { token: { ...token, address: zeroAddress } },
    { token: { ...token, address: 'invalid' } },
    { amount: 'invalid' },
    { amount: 1 },
    { amount: '0' },
    { amount: '-1' },
    { amount: '0.0000000000000000001' },
    { amount: String(maxUint256 + 1n) },
    { fromBlock: -1n },
    { toBlock: -1n },
    { fromBlock: 1 },
    { toBlock: '10' },
    { toBlock: 15n },
  ])('不正な入力（%#） を RPC 呼び出し前に拒否する', async (change) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    // @ts-expect-error JavaScript からの型違いも検証する
    await expect(client.findPayment({ ...params, ...change })).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('異なるチェーンの RPC では検索しない', async () => {
    const calls = mockRpc({ eth_chainId: '0x1' });
    await expect(client.findPayment(params)).rejects.toThrow(/chain id/i);
    expect(calls('eth_getLogs')).toEqual([]);
  });

  it.each(['eth_getLogs', 'eth_getTransactionReceipt', 'eth_getBlockByNumber'])(
    '%s の RPC エラーを伝える',
    async (method) => {
      mockRpc({ [method]: new Error('invalid params') });
      await expect(client.findPayment(params)).rejects.toThrow(/invalid params/i);
    },
  );

  it.each([
    { eth_getBlockByNumber: { ...block, number: null } },
    { eth_getBlockByNumber: { ...block, hash: null } },
    { eth_getTransactionReceipt: { ...receipt, logs: [{ ...log, logIndex: null }] } },
    { eth_getLogs: null },
    { eth_getLogs: [{ ...log, logIndex: null }] },
    { eth_getLogs: [{ ...log, transactionHash: '0x123' }] },
    { eth_getLogs: [{ ...log, blockNumber: '0x11' }] },
    { eth_getTransactionReceipt: { ...receipt, transactionHash: otherId } },
    { eth_getTransactionReceipt: { ...receipt, status: null } },
  ])('不正な RPC 応答を例外にする（%#）', async (change) => {
    mockRpc(change);
    await expect(client.findPayment(params)).rejects.toThrow();
  });
});
