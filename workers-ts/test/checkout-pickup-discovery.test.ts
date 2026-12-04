import { describe, expect, it } from 'vitest';
import { ValidateException } from '@/utils/errors';
import {
  checkoutPickupDistance, hasCheckoutPickupCoordinateQuery, locationOrderedPickupStores, parseCheckoutPickupCoordinates,
} from '@/services/store/CheckoutPickupDiscovery';

const parse = (query: string) => parseCheckoutPickupCoordinates(new URLSearchParams(query));
const zero = { latitude: 0, longitude: 0 };
const row = (id: number, latitude: string, longitude: string) => ({id, latitude, longitude, name: 'store-'+id});

describe('checkout-only pickup proximity', () => {
  it('requires one explicit complete decimal coordinate pair and preserves original absent mode', () => {
    expect(parse('')).toBeNull();
    expect(parse('page=2&is_store=2')).toBeNull();
    expect(parse('latitude=0&longitude=0')).toEqual(zero);
    expect(parse('longitude=-180&latitude=%2B90')).toEqual({latitude:90,longitude:-180});
    expect(parse('latitude=-90.0&longitude=%2B180.000')).toEqual({latitude:-90,longitude:180});
    for (const query of [
      'latitude=0','longitude=0','latitude=&longitude=0','latitude=0&longitude=',
      'latitude=90.1&longitude=0','latitude=-90.1&longitude=0','latitude=0&longitude=180.1',
      'latitude=0&longitude=-180.1','latitude=NaN&longitude=1','latitude=0&longitude=Infinity',
      'latitude=90.0000000000000000001&longitude=0','latitude=-90.0000000000000000001&longitude=0',
      'latitude=0&longitude=180.0000000000000000001','latitude=0&longitude=-180.000000000000000001',
      'latitude=0x0&longitude=0','latitude=1e-5&longitude=0','latitude=0&longitude=1junk',
      'latitude=0&latitude=0&longitude=0','latitude=0&longitude=0&longitude=0',
      'latitude%5B%5D=0&longitude%5B%5D=0','latitude=0&longitude=0&latitude%5B1%5D=2',
      'LATITUDE=0&LONGITUDE=0','latitude=%200&longitude=0','latitude=0&longitude=0%20','latitude=0%0A&longitude=0',
      'latitude=1.12345678901234567890123456789&longitude=0',
    ]) {
      expect(hasCheckoutPickupCoordinateQuery(new URLSearchParams(query)),query).toBe(true);
      expect(() => parse(query),query).toThrow(ValidateException);
    }
  });

  it('orders rounded metres and exact id ties, adds only correct m/km labels and preserves unlocated rows', () => {
    const rows = [
      row(1,'0','0.02'), row(2,'','0'), row(3,'0','0.009'), row(4,' -0.009 ','0 '),
      row(5,'0','-0.00899'), row(6,'0','0'), row(7,'0.01169','0'), row(8,'NaN','0'),
      row(9,'91','0'), row(10,'0','181'), row(11,'1e2','0'), row(12,'0','-'), row(13,'0\n','0'),
    ];
    const before = structuredClone(rows);
    const result = locationOrderedPickupStores(rows,zero);
    expect(result.map(item=>[item.id,item.distance,item.range])).toEqual([
      [6,0,'0m'],[5,999,'999m'],[3,1000,'1.0km'],[4,1000,'1.0km'],[7,1299,'1.2km'],[1,2223,'2.2km'],
      [2,undefined,undefined],[8,undefined,undefined],[9,undefined,undefined],[10,undefined,undefined],
      [11,undefined,undefined],[12,undefined,undefined],[13,undefined,undefined],
    ]);
    expect(rows).toEqual(before);
    for(const item of result) {
      const {distance,range,...original}=item;
      expect(original).toEqual(before.find(r=>r.id===item.id));
      if (distance===undefined) { expect(item).not.toHaveProperty('distance'); expect(item).not.toHaveProperty('range'); }
    }
  });

  it('handles poles, antimeridian and antipodes with finite local spherical distance', () => {
    expect(checkoutPickupDistance({latitude:90,longitude:180},{latitude:90,longitude:-180})).toBe(0);
    expect(checkoutPickupDistance({latitude:0,longitude:179.999},{latitude:0,longitude:-179.999})).toBe(222);
    expect(checkoutPickupDistance(zero,{latitude:0,longitude:180})).toBe(Math.round(6_367_000*Math.PI));
    expect(locationOrderedPickupStores([row(2,'0','')],zero)).toEqual([row(2,'0','')]);
  });
});
