import { describe, it } from 'vitest';
import { contract } from '../../src/storage/contract';
import { MemoryStorage } from '../../src/storage/memory';

describe('the storage double keeps the contract', () => {
  for (const c of contract) it(c.name, () => c.run(new MemoryStorage()));
});
