import test from 'node:test';
import assert from 'node:assert/strict';
import { atlasDate, photoYear, groupAtlasCities, atlasYears, yearbookData, photosOnThisDay } from '../src/lib/love-atlas.mjs';

test('dates respect Shanghai midnight and reject ambiguous or impossible calendar dates', () => {
  assert.equal(atlasDate('2026-12-31T18:00:00Z'), '2027-01-01');
  assert.equal(atlasDate('2026-02-29'), null);
  assert.equal(atlasDate('2026-02-29T00:00:00Z'), null);
  assert.equal(atlasDate('2024-02-29'), '2024-02-29');
  assert.equal(atlasDate('2026-11-14T12:30:00'), null);
  assert.equal(atlasDate('微信图片_20261114.jpg'), null);
});

test('photo years use stated dates and single-year trip ranges, never titles or export metadata', () => {
  assert.equal(photoYear({dateLabel:'2026.11.11—11.14'}), 2026);
  assert.equal(photoYear({dateLabel:'2026年11月11日至14日'}), 2026);
  assert.equal(photoYear({dateLabel:'2026.12.31—2027.01.01'}), null);
  assert.equal(photoYear({title:'2026的我们',trip:'2026年旅行',createdAt:'2026-11-14'}), null);
  assert.equal(photoYear({date:'2025-08-01',dateLabel:'2026.11.11—11.14'}), 2025);
});

test('city groups contain actual travel photos only and retain the original photo indices', () => {
  assert.deepEqual(groupAtlasCities([
    {category:'daily',location:'重庆'}, {category:'travel',location:'镇江',trip:'第一次旅行'},
    {category:'travel',location:'重庆',dateLabel:'2026.11.11—11.14'},
    {category:'travel',location:'镇江',trip:'第一次旅行'}, {category:'travel'},
  ]), [
    {city:'镇江',indexes:[1,3],trips:['第一次旅行'],dates:[]},
    {city:'重庆',indexes:[2],trips:[],dates:['2026.11.11—11.14']},
  ]);
});

test('annual collections keep undated photos separate and include only explicitly dated written records', () => {
  const data = {meetDate:'2026-01-11',relationshipDate:'2026-11-14',intro:'真实的相遇',letter:{paragraphs:[]},
    letters:[{date:'2025-12-31',title:'一封信'},{title:'未标日期'}],
    photos:[{dateLabel:'2026.11.11—11.14',category:'travel',location:'重庆'}, {title:'没有日期'}, {date:'2025-12-31'}]};
  const entries = [{type:'diary',value:{date:'2026-11-14',body:'今天'}}, {type:'anniversary',value:{date:'2027-01-01'}}, {type:'diary',createdAt:'2026-11-14',value:{date:'2025-08-01'}}];
  assert.deepEqual(atlasYears(data,entries),[2027,2026,2025]);
  const annual=yearbookData(data,entries,2026);
  assert.deepEqual(annual.photos,[0]);
  assert.deepEqual(annual.undatedPhotos,[1]);
  assert.equal(annual.milestones.length,2);
  assert.equal(annual.diaries.length,1);
  assert.equal(annual.letters.length,0);
  assert.equal(annual.anniversaries.length,0);
  assert.deepEqual(annual.cities,['重庆']);
});

test('on this day excludes ranges, unknown dates and the same year', () => {
  const photos=[{date:'2025-11-14'}, {date:'2026-11-14'}, {dateLabel:'2025.11.11—11.14'}, {}, {date:'2024-11-13T18:00:00Z'}];
  assert.deepEqual(photosOnThisDay(photos,new Date('2026-11-13T16:01:00Z')),[0,4]);
});
