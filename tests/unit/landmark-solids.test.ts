import {describe, expect, it} from 'vitest';
import {buildSolidGeometry, type LandmarkId} from '../../world/scenes/landmarks.js';

describe('landmark solids in a back-face-culled renderer', () => {
  for (const id of ['painbomber', 'zhiji', 'virtualpad'] as LandmarkId[]) {
    it(`${id} exposes the outward face of every solid triangle`, () => {
      const vertices = buildSolidGeometry(id);
      for (let i = 0; i < vertices.length; i += 30) {
        const ax = vertices[i + 10] - vertices[i], ay = vertices[i + 11] - vertices[i + 1], az = vertices[i + 12] - vertices[i + 2];
        const bx = vertices[i + 20] - vertices[i], by = vertices[i + 21] - vertices[i + 1], bz = vertices[i + 22] - vertices[i + 2];
        const facing = (ay * bz - az * by) * vertices[i + 3]
          + (az * bx - ax * bz) * vertices[i + 4]
          + (ax * by - ay * bx) * vertices[i + 5];
        expect(facing, `${id} triangle ${i / 30}`).toBeGreaterThan(0);
      }
    });
  }
});
