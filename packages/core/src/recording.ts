import type { HistoryEvent, NodeSnapshot } from './state'

// Copy only the block containing a changed node. Frames share every other
// block and never point to the live registry or to an older history event.
const blockSize = 64
type Entry = [string, NodeSnapshot]

type Index = { positions: Map<string, number>; blocks: Entry[][] }
const indexes = new WeakMap<HistoryEvent, Index>()

// A renderer usually reads only one or two nodes. Copied or imported frames
// still work through the public, serializable snapshot.
export function recordedNode(event: HistoryEvent, key: string) {
  const index = indexes.get(event)
  if (!index) {
    return Object.hasOwn(event.snapshot, key) ? event.snapshot[key] : undefined
  }
  const n = index.positions.get(key)
  if (n !== undefined) {
    return index.blocks[Math.floor(n / blockSize)]?.[n % blockSize]?.[1]
  }
}

function materialize(blocks: Entry[][]): HistoryEvent['snapshot'] {
  // Populate a dictionary without inherited setters (including __proto__).
  // Restore the plain-object API only after every key is an own property.
  const snapshot: HistoryEvent['snapshot'] = Object.create(null)
  for (const entries of blocks) {
    for (const [key, node] of entries) {
      snapshot[key] = node
    }
  }
  Object.setPrototypeOf(snapshot, Object.prototype)
  return snapshot
}

export class Recording {
  private positions = new Map<string, number>()
  private blocks: Entry[][] = []

  set(node: NodeSnapshot) {
    let index = this.positions.get(node.key)
    if (index === undefined) {
      index = this.positions.size
      this.positions.set(node.key, index)
    }
    const block = Math.floor(index / blockSize)
    const entries = this.blocks[block]?.slice() ?? []
    entries[index % blockSize] = [node.key, node]
    this.blocks[block] = entries
  }

  attach(event: HistoryEvent) {
    // Positions are append-only. A key added later has no entry in these blocks.
    indexes.set(event, {
      blocks: this.blocks.slice(),
      positions: this.positions
    })
    event.hasSnapshot = true
    let snapshot: HistoryEvent['snapshot'] | undefined
    // Most events only need a label. Build the public key index once, on
    // first inspection, including for frames retained beyond history expiry.
    Object.defineProperty(event, 'snapshot', {
      enumerable: true,
      configurable: true,
      get() {
        if (!snapshot) {
          snapshot = materialize(indexes.get(event)!.blocks)
          // Single-node reads can now use the plain snapshot. Let this frame's
          // compact index go even if a caller retains the event indefinitely.
          indexes.delete(event)
        }
        return snapshot
      }
    })
  }
}
