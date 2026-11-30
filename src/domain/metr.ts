/**
 * Metric trees and their shorthand: `2+2+3`, `[3+2]*2`, `3:2+2`.
 *
 * From metr by Andy Chamberlain (https://github.com/apc518/metr).
 */

export class MetricTree {
  children: MetricTree[] = [];
  /** Set by the tree's root, in leaf order. */
  index?: number;

  /** A node, with a ratio for tuplets: `3:2` is a node of 3 leaves with ratio 3/2. */
  constructor(public ratio = 1) {}

  copy(): MetricTree {
    if (this.isLeaf()) return new MetricTree();
    const tree = new MetricTree(this.ratio);
    this.children.forEach((c) => tree.children.push(c.copy()));
    return tree;
  }

  addChild(tree: MetricTree): void {
    this.children.push(tree);
  }

  getMaxDepth(): number {
    if (this.isLeaf()) return 0;
    return 1 + Math.max(...this.children.map((t) => t.getMaxDepth()));
  }

  /**
   * The true width of the tree, taking tuplets into account. Without tuplets it
   * is the number of leaves: `1*3` is 3, `[2+3]*3` is 15, and `3:4*2` is 8 with
   * only 6 leaves.
   */
  getTrueWidth(): number {
    if (this.isLeaf()) return 1;
    let sum = 0;
    for (const child of this.children) sum += child.getTrueWidth() / this.ratio;
    return Math.round(sum);
  }

  /** Only different from getTrueWidth() if this node has a ratio other than 1. */
  childrensTrueWidthSum(): number {
    let total = 0;
    for (const child of this.children) total += child.getTrueWidth();
    return Math.round(total);
  }

  /**
   * Where each leaf sits in the cycle, as a portion of it: a root with four
   * leaves gives [0, 0.25, 0.5, 0.75].
   */
  getLeafNodeCyclePortionValues(): number[] {
    if (this.isLeaf()) return [0];
    const sizes = this.children.map((child) => child.getTrueWidth() / this.childrensTrueWidthSum());
    const values: number[] = [];
    let offset = 0;
    this.children.forEach((child, i) => {
      for (const v of child.getLeafNodeCyclePortionValues()) values.push(v * sizes[i]! + offset);
      offset += sizes[i]!;
    });
    return values;
  }

  getLeafNodeCount(): number {
    if (this.isLeaf()) return 1;
    let sum = 0;
    this.children.forEach((t) => (sum += t.getLeafNodeCount()));
    return sum;
  }

  getLeafParentCounts(): number[] {
    if (this.isLeaf()) return [];
    if (this.getMaxDepth() === 1) return [this.children.length];
    return this.children.flatMap((c) => c.getLeafParentCounts());
  }

  getLeafParentWidths(): number[] {
    if (this.isLeaf()) return [];
    if (this.getMaxDepth() === 1) return [this.getTrueWidth()];
    return this.children.flatMap((c) => c.getLeafParentWidths());
  }

  getChildrensTrueWidths(): number[] {
    return this.children.map((t) => t.getTrueWidth());
  }

  /** The likely time signature of the tree, taken as one bar: `3+2` is 5/8, `2+2+3` is 7/8. */
  getTimeSignature(): string {
    if (this.isLeaf()) return '?';
    const beatSizes = this.getChildrensTrueWidths();
    const layer = Math.floor(Math.log2(Math.max(...beatSizes)));
    const ignorePowersOf2MakeupExponent = largestPowerOf2ThatEvenlyDividesEverything(beatSizes);
    return `${this.getTrueWidth() / Math.pow(2, ignorePowersOf2MakeupExponent)}/${Math.pow(2, layer - ignorePowersOf2MakeupExponent + 2)}`;
  }

  isLeaf(): boolean {
    return this.children.length < 1;
  }

  /**
   * Prunes the leaves if every parent of a leaf has only one child. This does
   * not change the meter, but simplifies trees for simple meters like `1*4`.
   */
  pruneLeaves(): void {
    const onlyOnes = this.getLeafParentCounts().every((n) => n === 1) && this.getLeafParentWidths().every((w) => w === 1);
    if (onlyOnes) this.removeLeaves();
  }

  /** Removes all the leaves, so the parents of the old leaves become the new leaves. */
  removeLeaves(): void {
    if (this.getMaxDepth() === 1) {
      this.children = [];
      return;
    }
    this.children.forEach((c) => c.removeLeaves());
  }
}

function largestPowerOf2ThatEvenlyDividesEverything(ls: readonly number[]): number {
  let power = 0;
  let iterations = 0;
  const ITERATION_LIMIT = 100;
  while (ls.length > 0 && iterations < ITERATION_LIMIT) {
    if (ls.map((n) => n / Math.pow(2, power + 1)).every((item) => Math.floor(item) === item)) power += 1;
    else break;
    iterations += 1;
  }
  if (iterations >= ITERATION_LIMIT) throw new Error('Too many loops');
  return power;
}

const MAX_NODE_NUMBER = 1000;
const MIN_NODE_NUMBER = 1;
const MAX_VALUE_ALL = 1000;
const MIN_VALUE_ALL = 0;

const SUBTREE_SCOPE_OPEN = '[';
const SUBTREE_SCOPE_CLOSE = ']';
const ADDITION_OPERATOR = '+';
const TUPLET_OPERATOR = ':';
const MULTIPLY_OPERATOR = '*';
const DIGITS = '0123456789';
/** Characters allowed between tokens. */
const SPACING_CHARACTERS = ' ';

const SYNTAX_ERROR_MESSAGE_PREFIX = 'SYNTAX: ';

interface Token {
  value: number | string;
  idx: number;
  length: number;
}

/** The tokens of a shorthand string. Throws on a character that is not part of it. */
export function parseTokens(mts: string): Token[] {
  const tokens: Token[] = [];
  for (let charIdx = 0; charIdx < mts.length; charIdx++) {
    const ch = mts[charIdx]!;
    if ([SUBTREE_SCOPE_OPEN, SUBTREE_SCOPE_CLOSE, ADDITION_OPERATOR, TUPLET_OPERATOR, MULTIPLY_OPERATOR].includes(ch)) {
      tokens.push({ value: ch, idx: charIdx, length: 1 });
    } else if (DIGITS.includes(ch)) {
      let digitString = ch;
      while (mts[charIdx + 1] !== undefined && DIGITS.includes(mts[charIdx + 1]!)) {
        digitString += mts[charIdx + 1];
        charIdx += 1;
      }
      const val = parseInt(digitString, 10);
      const at = charIdx - digitString.length + 1;
      if (val > MAX_VALUE_ALL) throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Number "${digitString}" at index ${at} is too large (max ${MAX_VALUE_ALL})`);
      if (val < MIN_VALUE_ALL) throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Number "${digitString}" at index ${at} is too small (min ${MIN_VALUE_ALL})`);
      tokens.push({ value: val, idx: at, length: digitString.length });
    } else if (!SPACING_CHARACTERS.includes(ch)) {
      throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Invalid character "${ch}" at index ${charIdx}`);
    }
  }
  return tokens;
}

/** The metric tree of a shorthand string. Throws a SYNTAX error when it does not parse. */
export function createTreeFromMts(mts: string, doPrune = true): MetricTree {
  const tokens = parseTokens(mts);
  let leafIndex = 0;
  let i = 0;
  const increment = () => void (i += 1);

  function makeTreeRecursive(tree: MetricTree): void {
    const token = tokens[i];
    if (!token) return;

    if (typeof token.value === 'number') {
      if (token.value < MIN_NODE_NUMBER) throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Node number too small: ${token.value} at index ${token.idx} (min ${MIN_NODE_NUMBER})`);
      if (token.value > MAX_NODE_NUMBER) throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Node number too big: ${token.value} at index ${token.idx} (max ${MAX_NODE_NUMBER})`);
      const child = new MetricTree();
      Array.from({ length: token.value }, () => child.addChild(new MetricTree()));
      tree.addChild(child);
    } else if (token.value === SUBTREE_SCOPE_OPEN) {
      const child = new MetricTree();
      increment();
      makeTreeRecursive(child);
      tree.addChild(child);
    } else {
      throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Expected number or open bracket at index ${token.idx}`);
    }

    increment();
    if (!tokens[i]) return;

    if (tokens[i]!.value === TUPLET_OPERATOR) {
      increment();
      const n = tokens[i];
      if (typeof n?.value !== 'number') {
        const message = `${SYNTAX_ERROR_MESSAGE_PREFIX}Number expected after tuplet operator "${tokens[i - 1]?.value}"`;
        throw new Error(message + (n === undefined ? ` at index ${tokens[i - 1]?.idx}` : `, instead got: "${n.value}" at index ${n.idx}`));
      }
      const lastChild = tree.children[tree.children.length - 1]!;
      lastChild.ratio = lastChild.getTrueWidth() / n.value;
      increment();
    }

    if (!tokens[i]) return;

    if (tokens[i]!.value === MULTIPLY_OPERATOR) {
      increment();
      const n = tokens[i];
      if (typeof n?.value !== 'number') throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Expected number after multiplier at index ${tokens[i - 1]!.idx}`);
      const multiplier = n.value;
      if (multiplier > 0) {
        const lastChild = tree.children[tree.children.length - 1]!;
        Array.from({ length: multiplier - 1 }, () => tree.addChild(lastChild.copy()));
      } else if (multiplier === 0) {
        tree.children.pop();
      }
      increment();
    }

    if (!tokens[i]) return;

    if (tokens[i]!.value === ADDITION_OPERATOR) {
      increment();
      makeTreeRecursive(tree);
    } else if (tokens[i]!.value === SUBTREE_SCOPE_CLOSE) {
      return;
    } else {
      throw new Error(`${SYNTAX_ERROR_MESSAGE_PREFIX}Expected scope close or addition operator at index ${tokens[i]!.idx}`);
    }
  }

  function indexTreeRecursive(tree: MetricTree): void {
    if (tree.isLeaf()) {
      tree.index = leafIndex;
      leafIndex += 1;
      return;
    }
    for (const child of tree.children) indexTreeRecursive(child);
  }

  const createdTree = new MetricTree();
  makeTreeRecursive(createdTree);
  indexTreeRecursive(createdTree);
  if (doPrune) createdTree.pruneLeaves();
  return createdTree;
}
