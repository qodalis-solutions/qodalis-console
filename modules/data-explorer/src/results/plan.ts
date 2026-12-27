import type { DataExplorerPlanNode } from '../api';

/** What a node costs by itself: its cost less its children's (a node's cost often includes theirs). */
function ownCost(node: DataExplorerPlanNode): number {
  if (node.cost === undefined) return 0;
  const inChildren = node.children.reduce((sum, child) => sum + (child.cost ?? 0), 0);
  return Math.max(0, node.cost - inChildren);
}

/** The node with the highest cost of its own (the first of equals); undefined when no node has a cost above zero. */
export function costliestNode(root: DataExplorerPlanNode): DataExplorerPlanNode | undefined {
  let best: DataExplorerPlanNode | undefined;
  let bestCost = 0;
  const visit = (node: DataExplorerPlanNode) => {
    const cost = ownCost(node);
    if (cost > bestCost) {
      best = node;
      bestCost = cost;
    }
    node.children.forEach(visit);
  };
  visit(root);
  return best;
}
