import {describe,expect,it} from 'vitest';
import type {PlaceId} from '../../world/adventure/terrain';
import {advanceSonarDiscoveries,scheduleSonarDiscoveries} from '../../world/adventure/sonar-discovery';

const places = [
  {id:'painbomber', x:3, z:4},
  {id:'zhiji', x:16, z:0},
  {id:'virtualpad', x:17, z:0},
  {id:'beacon', x:0, z:0},
] as const;

describe('outward sonar contact', () => {
  it('reaches instruments in order and respects the original exclusive discovery radius', () => {
    const contacts = new Map<PlaceId,number>(), reached:PlaceId[] = [];
    scheduleSonarDiscoveries(contacts,places,new Set(),0,0,10);
    const take=(id:PlaceId)=>reached.push(id);
    advanceSonarDiscoveries(contacts,10.29,take);
    expect(reached).toEqual([]);
    advanceSonarDiscoveries(contacts,10.3,take);
    expect(reached).toEqual(['painbomber']);
    advanceSonarDiscoveries(contacts,11,take);
    expect(reached).toEqual(['painbomber','zhiji']);
    expect(contacts.size).toBe(0);
  });

  it('keeps the earliest arrival from consecutive pulses and ignores previously found sites', () => {
    const contacts = new Map<PlaceId,number>(), found=new Set<PlaceId>(['painbomber']);
    scheduleSonarDiscoveries(contacts,places,found,0,0,0);
    scheduleSonarDiscoveries(contacts,places,found,15,0,.75);
    expect(contacts.get('zhiji')).toBeCloseTo(.75+1/17);
    expect(contacts.has('painbomber')).toBe(false);
    scheduleSonarDiscoveries(contacts,places,found,4,0,1.5);
    expect(contacts.get('zhiji')).toBeCloseTo(.75+1/17);
  });
});
