import zh from "../messages/zh.json";

export interface Landmark {
  id: "painbomber" | "zhiji" | "virtualpad";
  railT: number;
  href: string;
}

function projectLandmark(id: Landmark["id"], railT: number): Landmark {
  // Icon paths identify projects independently of translated names and item order.
  const project = zh.projects.openSource.items.find(
    (item) => item.image === `/images/projects/${id}-icon.png`,
  );
  if (!project) {
    throw new Error(`Missing project "${id}" in messages/zh.json projects.openSource.items`);
  }
  return { id, railT, href: project.href };
}

export const landmarks: Landmark[] = [
  projectLandmark("painbomber", 4 / 18),
  projectLandmark("zhiji", 9 / 18),
  projectLandmark("virtualpad", 14 / 18),
];

export function nearestUndiscovered(
  t: number,
  found: Set<string>,
  all: Landmark[],
): Landmark | null {
  const current = ((t % 1) + 1) % 1;
  let nearest: Landmark | null = null;
  let shortest = Infinity;

  for (const landmark of all) {
    if (found.has(landmark.id)) continue;
    const position = ((landmark.railT % 1) + 1) % 1;
    const separation = Math.abs(current - position);
    // The rail can be travelled in either direction, including across its seam.
    const distance = Math.min(separation, 1 - separation);
    if (distance < shortest) {
      shortest = distance;
      nearest = landmark;
    }
  }

  return nearest;
}
