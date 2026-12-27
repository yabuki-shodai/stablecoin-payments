import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pad, toHex } from 'viem';
import { polygon } from 'viem/chains';
import { type BaseClient, EvmClient, type EvmTransaction } from '../../src/index.ts';

const to = '0x2222222222222222222222222222222222222222';
const from = '0x3333333333333333333333333333333333333333';
const token = {
  name: 'USDC',
  symbol: 'USDC',
  decimals: 6,
  address: '0x1111111111111111111111111111111111111111',
};
const block = { number: '0x10', hash: '0x' + 'c'.repeat(64) };
const log = {
  address: token.address,
  topics: [
    '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
    pad(from),
    pad(to),
  ],
  data: toHex(1000000n, { size: 32 }),
  logIndex: '0x7',
  blockNumber: block.number,
  blockHash: block.hash,
  transactionHash: '0x' + 'a'.repeat(64),
  removed: false,
};
const receipt = { ...log, status: '0x1', logs: [log] };
const params = {
  to,
  token,
  amount: '1',
  fromBlock: 16n,
  pollingInterval: 1000,
  onPayment: vi.fn(),
  onError: vi.fn(),
};
const client: BaseClient<EvmTransaction> = new EvmClient({
  chain: polygon,
  rpcUrl: 'https://rpc.invalid',
});

function rpc(overrides: Record<string, unknown> = {}) {
  const results: Record<string, unknown> = {
    eth_chainId: '0x89',
    eth_getBlockByNumber: block,
    eth_getLogs: [log],
    eth_getTransactionReceipt: receipt,
    ...overrides,
  };
  const calls = vi.fn(async (_url: string, options: { body: string }) => {
    const { id, method, params } = JSON.parse(options.body);
    const handler = results[method];
    const result = typeof handler === 'function' ? handler(...params) : handler;
    return Response.json({ jsonrpc: '2.0', id, result: await result });
  });
  vi.stubGlobal('fetch', calls);
  return { results, calls };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('watchPayment', () => {
  it('確定した入金を一度だけ通知する', async () => {
    const { calls } = rpc({ eth_getLogs: [log, log] });
    client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(5000);
    expect(params.onPayment).toHaveBeenCalledExactlyOnceWith({
      txId: log.transactionHash,
      eventIndex: 7,
      blockNumber: 16n,
    });
    expect(params.onError).not.toHaveBeenCalled();
    expect(JSON.parse(calls.mock.calls[1]![1].body).params[0]).toBe('finalized');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('承認数を満たすまで検索を待ち、未取得のレシートを再確認する', async () => {
    const { results } = rpc({ eth_blockNumber: '0x10', eth_getTransactionReceipt: null });
    new EvmClient({ chain: polygon, confirmations: 2 }).watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    results.eth_blockNumber = '0x11';
    await vi.advanceTimersByTimeAsync(1000);
    expect(params.onPayment).not.toHaveBeenCalled();
    results.eth_getTransactionReceipt = receipt;
    await vi.advanceTimersByTimeAsync(1000);
    expect(params.onPayment).toHaveBeenCalledTimes(1);
  });
  it('金額違い、自己送金、削除されたログ、別トークン、別の宛先を無視する', async () => {
    const [topic] = log.topics;
    const { calls } = rpc({
      eth_getLogs: [
        { ...log, data: toHex(1n, { size: 32 }) },
        { ...log, topics: [topic, pad(to), pad(to)] },
        { ...log, removed: true },
        { ...log, address: from },
        { ...log, topics: [topic, pad(to), pad(from)] },
      ],
    });
    const stop = client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    stop();
    expect(calls).toHaveBeenCalledTimes(3);
    expect(params.onPayment).not.toHaveBeenCalled();
    expect(params.onError).not.toHaveBeenCalled();
  });
  it('レシート内の別のログで決済を成立させない', async () => {
    rpc({ eth_getTransactionReceipt: { ...receipt, logs: [{ ...log, logIndex: '0x8' }] } });
    const stop = client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    stop();
    expect(params.onPayment).not.toHaveBeenCalled();
    expect(params.onError).not.toHaveBeenCalled();
  });
  it('チェーンの不一致を通知し、復旧後に同じ範囲を検索する', async () => {
    const { results } = rpc({ eth_chainId: '0x1' });
    client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    expect(params.onError).toHaveBeenCalledTimes(1);
    results.eth_chainId = '0x89';
    await vi.advanceTimersByTimeAsync(1000);
    expect(params.onPayment).toHaveBeenCalledTimes(1);
  });
  it('停止後は進行中の取得が完了しても通知しない', async () => {
    const pending = Promise.withResolvers<typeof receipt>();
    rpc({ eth_getTransactionReceipt: pending.promise });
    const stop = client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(100);
    stop();
    pending.resolve(receipt);
    await vi.advanceTimersByTimeAsync(3000);
    expect(params.onPayment).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('検索済みの範囲を重複させずに分割する', async () => {
    const { calls } = rpc({ eth_getLogs: [], eth_getBlockByNumber: { ...block, number: '0x200' } });
    const stop = client.watchPayment({ ...params, fromBlock: 0n });
    await vi.advanceTimersByTimeAsync(1200);
    stop();
    const ranges = calls.mock.calls
      .map(([, o]) => JSON.parse(o.body))
      .filter((r) => r.method === 'eth_getLogs')
      .map((r) => [r.params[0].fromBlock, r.params[0].toBlock]);
    expect(ranges).toEqual([
      ['0x0', '0x1f3'],
      ['0x1f4', '0x200'],
    ]);
  });
  it('不正な開始位置と間隔を同期的に拒否する', () => {
    expect(() => client.watchPayment({ ...params, fromBlock: -1n })).toThrow(RangeError);
    expect(() => client.watchPayment({ ...params, pollingInterval: 0 })).toThrow(RangeError);
  });

  it.each([1, 'safe'] as const)(
    '%s で検索済みの空ブロックが差し替わったら入金を検出する',
    async (confirmations) => {
      const old = { ...block, hash: '0x' + 'b'.repeat(64) };
      const { results } = rpc({
        eth_blockNumber: block.number,
        eth_getBlockByNumber: old,
        eth_getLogs: [],
      });
      new EvmClient({ chain: polygon, confirmations }).watchPayment(params);
      await vi.advanceTimersByTimeAsync(50);
      const head = { number: '0x11', hash: '0x' + 'd'.repeat(64) };
      results.eth_blockNumber = head.number;
      results.eth_getBlockByNumber = (height: string) => (height === block.number ? block : head);
      results.eth_getLogs = ({ fromBlock }: { fromBlock: string }) =>
        fromBlock === block.number ? [log] : [];
      await vi.advanceTimersByTimeAsync(2000);
      expect(params.onPayment).toHaveBeenCalledExactlyOnceWith({
        txId: log.transactionHash,
        eventIndex: 7,
        blockNumber: 16n,
      });
      expect(params.onError).not.toHaveBeenCalled();
    },
  );

  it('先頭のレシートが pending でも次の500ブロックを検索する', async () => {
    const later = { ...log, transactionHash: '0x' + 'b'.repeat(64), blockNumber: '0x204' };
    rpc({
      eth_getBlockByNumber: { ...block, number: later.blockNumber },
      eth_getLogs: ({ fromBlock }: { fromBlock: string }) =>
        fromBlock === block.number ? [log] : [later],
      eth_getTransactionReceipt: (hash: string) =>
        hash === later.transactionHash ? { ...later, status: '0x1', logs: [later] } : null,
    });
    client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    expect(params.onPayment).toHaveBeenCalledExactlyOnceWith({
      txId: later.transactionHash,
      eventIndex: 7,
      blockNumber: 516n,
    });
    expect(params.onError).not.toHaveBeenCalled();
  });

  it('再確認時は pending のブロックだけを再検索する', async () => {
    const getLogs = vi.fn(() => [log]);
    const { results } = rpc({
      eth_getLogs: getLogs,
      eth_getTransactionReceipt: null,
      eth_getBlockByNumber: (height: string) =>
        height === block.number ? block : { ...block, number: '0x20' },
    });
    client.watchPayment(params);
    await vi.advanceTimersByTimeAsync(50);
    results.eth_getTransactionReceipt = receipt;
    await vi.advanceTimersByTimeAsync(1000);
    expect(getLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ fromBlock: '0x10', toBlock: '0x10' }),
    );
    expect(params.onPayment).toHaveBeenCalledTimes(1);
  });

  it('再確認中にRPCエラーが発生しても未確認のブロックを保持する', async () => {
    const { results } = rpc({ eth_getTransactionReceipt: null });
    const onError = vi.fn(() => {
      results.eth_getTransactionReceipt = receipt;
    });
    client.watchPayment({ ...params, onError });
    await vi.advanceTimersByTimeAsync(50);
    results.eth_getTransactionReceipt = () => Promise.reject(new Error('offline'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(params.onPayment).toHaveBeenCalledTimes(1);
  });

  it('同じ条件の監視はそれぞれ独立して一度だけ通知する', async () => {
    rpc();
    const onPayment = vi.fn();
    client.watchPayment(params);
    client.watchPayment({ ...params, onPayment });
    await vi.advanceTimersByTimeAsync(3000);
    expect(params.onPayment).toHaveBeenCalledTimes(1);
    expect(onPayment).toHaveBeenCalledExactlyOnceWith(params.onPayment.mock.calls[0]![0]);
  });

  it.each(['throw', 'reject'])('onError が %s しても監視を続ける', async (mode) => {
    const { results } = rpc({ eth_chainId: '0x1' });
    const onError = vi.fn(() => {
      if (mode === 'throw') throw new Error('callback');
      return Promise.reject(new Error('callback'));
    });
    client.watchPayment({ ...params, onError });
    await vi.advanceTimersByTimeAsync(50);
    results.eth_chainId = '0x89';
    await vi.advanceTimersByTimeAsync(1000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(params.onPayment).toHaveBeenCalledTimes(1);
  });

  it('入金通知とエラー通知が両方失敗しても再通知しない', async () => {
    rpc();
    const onPayment = vi.fn().mockRejectedValue(new Error('delivery'));
    const onError = vi.fn().mockRejectedValue(new Error('callback'));
    client.watchPayment({ ...params, onPayment, onError });
    await vi.advanceTimersByTimeAsync(3000);
    expect(onPayment).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('delivery'));
    expect(vi.getTimerCount()).toBe(0);
  });
});
