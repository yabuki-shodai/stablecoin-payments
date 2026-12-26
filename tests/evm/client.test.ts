import { afterEach, describe, expect, it, vi } from 'vitest';
import { maxUint256, pad, toHex, zeroAddress } from 'viem';
import { polygon, polygonAmoy } from 'viem/chains';
import { EvmClient } from '../../src/evm/client.ts';

const client = new EvmClient({ chain: polygon, rpcUrl: 'https://rpc.invalid' });
const token = {
  name: 'Test JPYC',
  symbol: 'JPYC',
  decimals: 18,
  address: '0x1111111111111111111111111111111111111111',
};
const to = '0x2222222222222222222222222222222222222222';
const from = '0x3333333333333333333333333333333333333333';
const payment = { to, token, amount: '1500' };
const verification = { ...payment, txId: '0x' + 'a'.repeat(64) };
const units = 1_500_000_000_000_000_000_000n;

afterEach(() => vi.unstubAllGlobals());

describe('createPayment', () => {
  it('JPYC の送金先と金額を署名なしの transfer 呼び出しに変換する', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await client.createPayment(payment)).toEqual({
      to: token.address,
      data: '0xa9059cbb' + pad(to).slice(2) + toHex(units, { size: 32 }).slice(2),
      value: 0n,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    [{ to: 'invalid' }, 'INVALID_ADDRESS'],
    [{ to: zeroAddress }, 'INVALID_ADDRESS'],
    [{ token: { ...token, address: zeroAddress } }, 'INVALID_ADDRESS'],
    [{ token: { ...token, decimals: 256 } }, 'INVALID_DECIMALS'],
    [{ amount: '0' }, 'AMOUNT_NOT_POSITIVE'],
    [{ amount: '0.0000000000000000001' }, 'AMOUNT_PRECISION_EXCEEDED'],
    [{ amount: String(maxUint256 + 1n), token: { ...token, decimals: 0 } }, 'AMOUNT_OUT_OF_RANGE'],
  ])('不正な入力 %j を %s で拒否する', async (input, code) => {
    await expect(client.createPayment({ ...payment, ...input })).rejects.toMatchObject({ code });
  });
});

function mockRpc(results: Record<string, unknown>) {
  const fetch = vi.fn(async (_url: string, options: { body: string }) => {
    const { id, method } = JSON.parse(options.body);
    const result = results[method];
    return Response.json({ jsonrpc: '2.0', id, result });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

describe('getBalance', () => {
  it('RPC URLを省略すると指定チェーンのデフォルトRPCを使用する', async () => {
    const fetch = mockRpc({ eth_call: toHex(0n, { size: 32 }) });
    const testnet = new EvmClient({ chain: polygonAmoy });
    await testnet.getBalance({ address: to, token });
    expect(fetch.mock.calls[0]?.[0]).toBe(new URL(polygonAmoy.rpcUrls.default.http[0]).href);
  });

  it('独自のRPC URLを指定するとデフォルトRPCより優先する', async () => {
    const fetch = mockRpc({ eth_call: toHex(0n, { size: 32 }) });
    await client.getBalance({ address: to, token });
    expect(fetch.mock.calls[0]?.[0]).toBe('https://rpc.invalid/');
  });

  it('指定したアドレスの残高を小数桁数に合わせて表示する', async () => {
    const fetch = mockRpc({ eth_call: toHex(1_230_000n, { size: 32 }) });
    expect(await client.getBalance({ address: to, token: { ...token, decimals: 6 } })).toBe('1.23');
    expect(JSON.parse(fetch.mock.calls[0]![1].body).params[0]).toMatchObject({
      to: token.address,
      data: '0x70a08231' + pad(to).slice(2),
    });
  });
});

describe('verifyPayment', () => {
  const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
  const log = {
    address: token.address,
    topics: [topic, pad(from), pad(to)],
    data: toHex(units, { size: 32 }),
    logIndex: '0x7',
  };
  const receipt = {
    transactionHash: verification.txId,
    status: '0x1',
    blockNumber: '0x10',
    logs: [log],
  };

  it('確定した送金の実際のログ番号を返す', async () => {
    const fetch = mockRpc({
      eth_getBlockByNumber: { number: '0x10' },
      eth_getTransactionReceipt: { ...receipt, logs: [{ ...log, address: from }, log] },
    });
    expect(await client.verifyPayment(verification)).toEqual({ status: 'verified', eventIndex: 7 });
    expect(JSON.parse(fetch.mock.calls[0]![1].body).params).toEqual(['finalized', false]);
  });

  it.each([
    ['レシート未取得', null, 'pending'],
    ['ブロック未確定', { ...receipt, blockNumber: '0x11' }, 'pending'],
    ['取引失敗', { ...receipt, status: '0x0' }, 'failed'],
    ['削除済みのログ', { ...receipt, logs: [{ ...log, removed: true }] }, 'failed'],
    ['別トークン', { ...receipt, logs: [{ ...log, address: from }] }, 'failed'],
    ['金額違い', { ...receipt, logs: [{ ...log, data: toHex(1n, { size: 32 }) }] }, 'failed'],
    ['宛先違い', { ...receipt, logs: [{ ...log, topics: [topic, pad(to), pad(from)] }] }, 'failed'],
    ['自己送金', { ...receipt, logs: [{ ...log, topics: [topic, pad(to), pad(to)] }] }, 'failed'],
  ])('%s の場合は対応するステータスを返す', async (_, result, status) => {
    mockRpc({ eth_getBlockByNumber: { number: '0x10' }, eth_getTransactionReceipt: result });
    expect(await client.verifyPayment(verification)).toMatchObject({ status });
  });

  it('別の取引のレシートが返された場合は例外にする', async () => {
    mockRpc({
      eth_getBlockByNumber: { number: '0x10' },
      eth_getTransactionReceipt: { ...receipt, transactionHash: '0x' + 'b'.repeat(64) },
    });
    await expect(client.verifyPayment(verification)).rejects.toThrow(/hash mismatch/i);
  });

  it('不正な取引ハッシュを拒否する', async () => {
    await expect(client.verifyPayment({ ...verification, txId: '0x123' })).rejects.toMatchObject({
      code: 'INVALID_TX_ID',
    });
  });

  it('RPC エラーは決済結果に変換せず例外として伝える', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ jsonrpc: '2.0', id: 1, result: { number: '0x10' } }))
        .mockResolvedValueOnce(
          Response.json({
            jsonrpc: '2.0',
            id: 2,
            error: { code: -32602, message: 'invalid params' },
          }),
        ),
    );
    await expect(client.verifyPayment(verification)).rejects.toThrow(/invalid params/i);
  });
});
