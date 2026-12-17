import residentsData from '../../data/residents.json';
import type { ResidentDef } from '../store/types';

export function getAllResidentDefs(): ResidentDef[] {
  return residentsData as ResidentDef[];
}

export function getResidentDef(id: string): ResidentDef | undefined {
  return getAllResidentDefs().find((r) => r.id === id);
}

export interface GridPoint {
  x: number;
  y: number;
}

// A* 격자 길찾기 (최대 탐색 제한으로 모바일 60fps 보호)
export function findPathAStar(
  start: GridPoint,
  goal: GridPoint,
  width: number,
  height: number,
  isBlocked: (x: number, y: number) => boolean,
  maxSteps = 400
): GridPoint[] {
  if (start.x === goal.x && start.y === goal.y) return [];
  if (isBlocked(goal.x, goal.y)) return [];

  const key = (p: GridPoint) => `${p.x},${p.y}`;
  const open: GridPoint[] = [start];
  const cameFrom = new Map<string, GridPoint>();
  const gScore = new Map<string, number>([[key(start), 0]]);
  const fScore = new Map<string, number>([[key(start), Math.abs(goal.x - start.x) + Math.abs(goal.y - start.y)]]);
  const closed = new Set<string>();

  let steps = 0;
  const dirs = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  while (open.length > 0 && steps < maxSteps) {
    steps++;
    let bestIdx = 0;
    let bestF = fScore.get(key(open[0])) ?? Infinity;
    for (let i = 1; i < open.length; i++) {
      const f = fScore.get(key(open[i])) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        bestIdx = i;
      }
    }

    const current = open.splice(bestIdx, 1)[0];
    const cKey = key(current);
    if (current.x === goal.x && current.y === goal.y) {
      const path: GridPoint[] = [];
      let cur: GridPoint | undefined = current;
      while (cur && !(cur.x === start.x && cur.y === start.y)) {
        path.unshift(cur);
        cur = cameFrom.get(key(cur));
      }
      return path;
    }

    closed.add(cKey);
    const curG = gScore.get(cKey) ?? Infinity;

    for (const d of dirs) {
      const nx = current.x + d.x;
      const ny = current.y + d.y;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      if (isBlocked(nx, ny)) continue;
      const neighbor = { x: nx, y: ny };
      const nKey = key(neighbor);
      if (closed.has(nKey)) continue;

      const tentativeG = curG + 1;
      if (tentativeG < (gScore.get(nKey) ?? Infinity)) {
        cameFrom.set(nKey, current);
        gScore.set(nKey, tentativeG);
        fScore.set(nKey, tentativeG + Math.abs(goal.x - nx) + Math.abs(goal.y - ny));
        if (!open.some((p) => p.x === nx && p.y === ny)) {
          open.push(neighbor);
        }
      }
    }
  }

  return [];
}
