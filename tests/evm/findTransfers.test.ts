import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAddress, maxUint256, pad, toHex, zeroAddress } from 'viem';
import { polygon } from 'viem/chains';
import {
  EvmClient,
  type BaseClient,
  type EvmTransaction,
  type FindTransfersParams,
  type Transfer,
} from '../../src/index.ts';

const client: BaseClient<EvmTransaction> = new EvmClient({
  chain: polygon,
  rpcUrl: 'https://rpc.invalid',
});
const token = {
  name: 'JPY Coin',
  symbol: 'JPYC',
  decimals: 18,
  address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
};
const usdc = {
  name: 'USD Coin',
  symbol: 'USDC',
  decimals: 6,
  address: '0x1111111111111111111111111111111111111111',
};
const from = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const to = '0xcccccccccccccccccccccccccccccccccccccccc';
const query: FindTransfersParams = { token, to, fromBlock: 1000n };
const topic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const units = 1000n * 10n ** 18n;
const log = {
  address: getAddress(token.address),
  topics: [topic, pad(from), pad(to)],
  data: toHex(units, { size: 32 }),
  transactionHash: '0x' + 'a'.repeat(64),
  blockHash: '0x' + 'b'.repeat(64),
  blockNumber: toHex(1000n),
  logIndex: '0xc',
  removed: false,
};

function mockRpc(batches: unknown[][] = [], head = 1000n, chainId: number = polygon.id) {
  const methods: string[] = [];
  const filters: { fromBlock: string; toBlock: string }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, options: { body: string }) => {
      const { id, method, params } = JSON.parse(options.body);
      methods.push(method);
      let result: unknown;
      if (method === 'eth_chainId') result = toHex(chainId);
      if (method === 'eth_blockNumber') result = toHex(head);
      if (method === 'eth_getLogs') {
        filters.push(params[0]);
        result = batches[filters.length - 1];
      }
      if (result === undefined)
        return Response.json({
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: 'RPC failure' },
        });
      return Response.json({ jsonrpc: '2.0', id, result });
    }),
  );
  return { methods, filters };
}

afterEach(() => vi.unstubAllGlobals());

describe('findTransfers', () => {
  it('BaseClientからJPYCの入金履歴を取得し、実際のログ番号を返す', async () => {
    const { filters } = mockRpc([[log]]);
    const transfers: Transfer[] = await client.findTransfers(query);
    expect(transfers).toEqual([
      {
        token,
        from: getAddress(from),
        to: getAddress(to),
        amount: '1000',
        blockNumber: 1000n,
        blockHash: log.blockHash,
        txId: log.transactionHash,
        eventIndex: 12,
      },
    ]);
    expect(filters[0]).toMatchObject({ address: token.address, topics: [topic, null, pad(to)] });
  });

  it('送金元のみでUSDCの出金を検索し小数金額を完全一致で比較する', async () => {
    const { filters } = mockRpc([
      [1500000n, 1500001n].map((value) => ({
        ...log,
        address: usdc.address,
        data: toHex(value, { size: 32 }),
      })),
    ]);
    expect(
      await client.findTransfers({ token: usdc, from, amount: '1.50', fromBlock: 1000n }),
    ).toMatchObject([{ token: usdc, amount: '1.5' }]);
    expect(filters[0]).toMatchObject({ topics: [topic, pad(from), null] });
  });

  it('送金元と送金先を同時指定し、大文字小文字を区別せず、不一致・削除済みのログを除外する', async () => {
    const { filters } = mockRpc([
      [
        { ...log, address: usdc.address },
        { ...log, topics: [topic, pad(to), pad(to)] },
        { ...log, topics: [topic, pad(from), pad(from)] },
        { ...log, removed: true },
        { ...log, data: toHex(units + 1n, { size: 32 }) },
        { ...log, data: '0x' },
        log,
      ],
    ]);
    expect(await client.findTransfers({ ...query, from, amount: '1000' })).toMatchObject([
      { amount: '1000' },
    ]);
    expect(filters[0]).toMatchObject({ topics: [topic, pad(from), pad(to)] });
  });

  it('金額未指定なら同一取引の複数イベントもブロック番号・ログ番号順に返し、取引やレシートの追加取得をしない', async () => {
    const { methods } = mockRpc(
      [
        [
          {
            ...log,
            blockNumber: toHex(1001),
            transactionHash: '0x' + 'd'.repeat(64),
            logIndex: '0x0',
          },
          log,
          { ...log, logIndex: '0x2', data: toHex(0, { size: 32 }) },
        ],
      ],
      1001n,
    );
    expect(await client.findTransfers(query)).toMatchObject([
      { eventIndex: 2, amount: '0' },
      { eventIndex: 12, amount: '1000' },
      { eventIndex: 0, blockNumber: 1001n },
    ]);
    expect(methods).toEqual(['eth_chainId', 'eth_blockNumber', 'eth_getLogs']);
  });

  it.each([
    ['自己送金', to, to],
    ['ミント', zeroAddress, to],
    ['バーン', from, zeroAddress],
  ] as const)('%sでゼロ金額を指定できる', async (_, sender, recipient) => {
    const event = { ...log, topics: [topic, pad(sender), pad(recipient)] };
    mockRpc([[event, { ...event, data: toHex(0, { size: 32 }), logIndex: '0x1' }]]);
    expect(
      await client.findTransfers({ ...query, from: sender, to: recipient, amount: '0' }),
    ).toMatchObject([{ amount: '0', eventIndex: 1 }]);
  });

  it.each([
    [1000n, [[1000, 1000]]],
    [1499n, [[1000, 1499]]],
    [
      1500n,
      [
        [1000, 1499],
        [1500, 1500],
      ],
    ],
    [
      2200n,
      [
        [1000, 1499],
        [1500, 1999],
        [2000, 2200],
      ],
    ],
  ] as const)(
    '終了ブロック%sまで重複や欠落なく検索し、該当なしなら空配列を返す',
    async (toBlock, ranges) => {
      const { methods, filters } = mockRpc(ranges.map(() => []));
      expect(await client.findTransfers({ ...query, toBlock })).toEqual([]);
      expect(filters.map((f) => [Number(f.fromBlock), Number(f.toBlock)])).toEqual(ranges);
      expect(methods).toEqual(['eth_chainId', ...ranges.map(() => 'eth_getLogs')]);
    },
  );

  it('検索開始時の最新ブロックを一度だけ取得し、境界の送金を両方含める', async () => {
    const { methods } = mockRpc(
      [[{ ...log, blockNumber: toHex(1499) }], [{ ...log, blockNumber: toHex(1500) }]],
      1500n,
    );
    expect(await client.findTransfers(query)).toMatchObject([
      { blockNumber: 1499n },
      { blockNumber: 1500n },
    ]);
    expect(methods).toEqual(['eth_chainId', 'eth_blockNumber', 'eth_getLogs', 'eth_getLogs']);
  });

  it('開始ブロックが最新を超える場合はログを取得しない', async () => {
    const { methods } = mockRpc([], 999n);
    expect(await client.findTransfers(query)).toEqual([]);
    expect(methods).toEqual(['eth_chainId', 'eth_blockNumber']);
  });

  it.each([
    [{ token: undefined }, 'INVALID_TOKEN'],
    [{ token: { ...token, address: zeroAddress } }, 'INVALID_ADDRESS'],
    [{ token: { ...token, address: 'bad' } }, 'INVALID_ADDRESS'],
    [{ token: { ...token, decimals: 256 } }, 'INVALID_DECIMALS'],
    [{ from: 'bad' }, 'INVALID_ADDRESS'],
    [{ to: 'bad' }, 'INVALID_ADDRESS'],
    [{ to: undefined }, 'MISSING_TRANSFER_FILTER'],
    [{ amount: '1e3' }, 'INVALID_AMOUNT_FORMAT'],
    [{ amount: '-1' }, 'INVALID_AMOUNT_FORMAT'],
    [{ amount: 1 }, 'INVALID_AMOUNT_TYPE'],
    [{ amount: '0.0000000000000000001' }, 'AMOUNT_PRECISION_EXCEEDED'],
    [{ amount: String(maxUint256 + 1n), token: { ...token, decimals: 0 } }, 'AMOUNT_OUT_OF_RANGE'],
    [{ fromBlock: undefined }, 'INVALID_BLOCK_RANGE'],
    [{ fromBlock: 1 }, 'INVALID_BLOCK_RANGE'],
    [{ toBlock: 1000 }, 'INVALID_BLOCK_RANGE'],
    [{ fromBlock: -1n }, 'INVALID_BLOCK_RANGE'],
    [{ toBlock: -1n }, 'INVALID_BLOCK_RANGE'],
    [{ toBlock: 999n }, 'INVALID_BLOCK_RANGE'],
  ])('不正な入力 %o をRPCの前に %s で拒否する', async (input, code) => {
    const { methods } = mockRpc();
    // @ts-expect-error JavaScript からの不正な値も検証する
    await expect(client.findTransfers({ ...query, ...input })).rejects.toMatchObject({
      name: 'ValidationError',
      code,
    });
    expect(methods).toEqual([]);
  });

  it('チェーンIDが異なる場合は検索しない', async () => {
    const { methods } = mockRpc([], 1000n, 1);
    await expect(client.findTransfers(query)).rejects.toThrow('Unexpected RPC chain');
    expect(methods).toEqual(['eth_chainId']);
  });

  it.each([
    { transactionHash: null },
    { transactionHash: '0x' + 'z'.repeat(64) },
    { blockHash: '0x1' },
    { blockNumber: null },
    { blockNumber: toHex(999) },
    { blockNumber: toHex(1001) },
    { logIndex: null },
    { logIndex: '-1' },
    { logIndex: '1.5' },
    { logIndex: '0x20000000000000' },
  ])('不正なRPCログ %j は例外にする', async (input) => {
    mockRpc([[{ ...log, ...input }]]);
    await expect(client.findTransfers(query)).rejects.toThrow('Invalid transfer log');
  });

  it.each([0, 1])('%iバッチ成功後のRPCエラーで空配列や部分結果を返さない', async (count) => {
    mockRpc(count ? [[log]] : [], 1500n);
    await expect(client.findTransfers(query)).rejects.toThrow('RPC failure');
  });
});
