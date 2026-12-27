import {
  createPublicClient,
  encodeFunctionData,
  erc20Abi,
  getAbiItem,
  http,
  isAddressEqual,
  isHash,
  maxUint256,
  type Address,
  type Chain,
  type Hex,
  type PublicClient,
} from 'viem';
import { BaseClient } from '../core/client.ts';
import { ValidationError } from '../errors/validationError.ts';
import type {
  BalanceParams,
  FindTransfersParams,
  PaymentParams,
  Transfer,
} from '../types/index.ts';
import { formatAmount } from '../utils/formatAmount.ts';
import { parseAmount } from '../utils/parseAmount.ts';
import {
  validateAddress,
  validateBlockRange,
  validatePayment,
  validateToken,
} from './utils/index.ts';

const TRANSFER_EVENT = getAbiItem({ abi: erc20Abi, name: 'Transfer' });
const LOG_BATCH_SIZE = 500n;

export type EvmClientConfig = {
  chain: Chain;
  rpcUrl?: string;
  timeout?: number;
};

export type EvmTransaction = { to: Address; data: Hex; value: bigint };

export class EvmClient extends BaseClient<EvmTransaction> {
  private readonly rpc: PublicClient;

  constructor(config: EvmClientConfig) {
    super();
    this.rpc = createPublicClient({
      chain: config.chain,
      transport: http(config.rpcUrl, { timeout: config.timeout ?? 30_000 }),
    });
  }

  async createPayment(params: PaymentParams): Promise<EvmTransaction> {
    const { recipient, contract, units } = validatePayment(params);
    return {
      to: contract,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [recipient, units],
      }),
      value: 0n,
    };
  }

  async getBalance({ address, token }: BalanceParams): Promise<string> {
    const owner = validateAddress(address);
    const contract = validateToken(token);
    const balance = await this.rpc.readContract({
      address: contract,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [owner],
    });
    return formatAmount(balance, token.decimals);
  }

  async findTransfers(params: FindTransfersParams): Promise<Transfer[]> {
    const { token, from, to, amount, fromBlock, toBlock } = params;
    const contract = validateToken(token);
    validateBlockRange(fromBlock, toBlock);
    if (from === undefined && to === undefined) {
      throw new ValidationError('MISSING_TRANSFER_FILTER', 'Expected from or to');
    }
    const sender = from === undefined ? undefined : validateAddress(from, { allowZero: true });
    const recipient = to === undefined ? undefined : validateAddress(to, { allowZero: true });
    const units = amount === undefined ? undefined : parseAmount(amount, token.decimals);
    if (units !== undefined && units > maxUint256) {
      throw new ValidationError('AMOUNT_OUT_OF_RANGE', 'Amount exceeds uint256');
    }

    if ((await this.rpc.getChainId()) !== this.rpc.chain?.id) {
      throw new Error('Unexpected RPC chain');
    }
    const searchEndBlock = toBlock ?? (await this.rpc.getBlockNumber({ cacheTime: 0 }));
    if (typeof searchEndBlock !== 'bigint' || searchEndBlock < 0n) {
      throw new Error('Invalid latest block number in RPC response');
    }

    const transfers: Transfer[] = [];
    for (
      let batchFromBlock = fromBlock;
      batchFromBlock <= searchEndBlock;
      batchFromBlock += LOG_BATCH_SIZE
    ) {
      const batchLimit = batchFromBlock + LOG_BATCH_SIZE - 1n;
      const batchToBlock = batchLimit < searchEndBlock ? batchLimit : searchEndBlock;
      const logs = await this.rpc.getLogs({
        address: contract,
        event: TRANSFER_EVENT,
        args: { from: sender, to: recipient },
        strict: true,
        fromBlock: batchFromBlock,
        toBlock: batchToBlock,
      });

      for (const log of logs) {
        if (log.removed) continue;
        const { transactionHash, blockHash, blockNumber, logIndex, args } = log;
        if (
          !isHash(transactionHash) ||
          !isHash(blockHash) ||
          typeof blockNumber !== 'bigint' ||
          blockNumber < batchFromBlock ||
          blockNumber > batchToBlock ||
          !Number.isSafeInteger(logIndex) ||
          logIndex < 0
        ) {
          throw new Error('Invalid transfer log in RPC response');
        }
        if (
          !isAddressEqual(log.address, contract) ||
          (sender && !isAddressEqual(args.from, sender)) ||
          (recipient && !isAddressEqual(args.to, recipient)) ||
          (units !== undefined && args.value !== units)
        )
          continue;

        transfers.push({
          txId: transactionHash,
          eventIndex: logIndex,
          blockNumber,
          blockHash,
          from: args.from,
          to: args.to,
          amount: formatAmount(args.value, token.decimals),
          token,
        });
      }
    }

    return transfers.sort((a, b) => {
      if (a.blockNumber === b.blockNumber) return a.eventIndex - b.eventIndex;
      return a.blockNumber < b.blockNumber ? -1 : 1;
    });
  }
}
