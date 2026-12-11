import { indexShards } from './indexer.ts';

console.log('Indexing Pirate-Face magnet shards...');
const res = await indexShards();
console.log(
  `Indexed ${res.rowsIndexed.toLocaleString()} active models (${res.removedCount.toLocaleString()} removed excluded) across ${res.totalFiles} shards in ${(res.durationMs / 1000).toFixed(2)}s.`
);
