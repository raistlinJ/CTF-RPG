import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const path = (name) => `theme-packs/STORY-challenges/${name}`;
const bytes = (name) => readFileSync(path(name));
const lines = (name) => bytes(name).toString().trimEnd().split('\n');

function capture(name) {
  const data = bytes(name);
  assert.equal(data.readUInt32LE(0), 0xa1b2c3d4);
  const frames = [];
  for (let offset = 24; offset < data.length;) {
    const size = data.readUInt32LE(offset + 8);
    const frame = data.subarray(offset + 16, offset + 16 + size);
    assert.equal(frame.length, size);
    const ip = 14, ihl = (frame[ip] & 15) * 4;
    const src = [...frame.subarray(ip + 12, ip + 16)].join('.');
    const dst = [...frame.subarray(ip + 16, ip + 20)].join('.');
    const protocol = frame[ip + 9], sport = frame.readUInt16BE(ip + ihl), dport = frame.readUInt16BE(ip + ihl + 2);
    const header = protocol === 6 ? (frame[ip + ihl + 12] >> 4) * 4 : 8;
    frames.push({ src, dst, protocol, sport, dport, payload: frame.subarray(ip + ihl + header) });
    offset += 16 + size;
  }
  return frames;
}

test('Story captures have varied traffic and the approved gateway reassembles', () => {
  for (const [name, minimum] of [['story-01-beacon.pcap', 150], ['story-02-key.pcap', 190], ['story-03-gateway.pcap', 220]]) {
    const frames = capture(name);
    assert.ok(frames.length >= minimum);
    assert.ok(new Set(frames.map(({ src, dst }) => `${src}/${dst}`)).size >= 100);
    assert.ok(new Set(frames.map(({ dport }) => dport)).size >= 4);
  }
  const gateway = capture('story-03-gateway.pcap').filter(({ src, dst, sport, dport }) =>
    src === '10.31.1.8' && dst === '198.51.100.64' && sport === 50201 && dport === 80);
  assert.equal(gateway.length, 3);
  assert.match(Buffer.concat(gateway.map(({ payload }) => payload)).toString(), /X-Route-Seal: FLAG\{FROST_PASS_9\}/);
});

test('Story disks, ciphers, memory image, and agent records contain solvable decoys', () => {
  for (const [name, minimum] of [['story-04-manifest.img', 35], ['story-05-deleted.img', 35], ['story-06-hidden.img', 45]]) {
    const data = bytes(name), root = 13 * 512;
    assert.equal(data.length, 128 * 1024);
    assert.ok(Array.from({ length: 64 }, (_, i) => data[root + i * 32]).filter(Boolean).length >= minimum);
  }
  assert.ok(lines('story-07-echo.txt').length >= 35);
  assert.ok(lines('story-08-rune.txt').length >= 45);
  assert.ok(lines('story-09-orbit.txt').length >= 49);
  assert.ok(statSync(path('story-memory.elf')).size > 1_000_000_000);
  assert.deepEqual([13, 14, 15].map(n => lines(`story-${n}-agents.jsonl`).length), [3000, 4000, 5000]);
  const final = lines('story-15-agents.jsonl').map(JSON.parse).filter(record => record.case === 'STORY-15');
  assert.equal(final.filter(record => record.event === 'seal.approve' && record.chain === 'truce-final' && record.status === 'approved').length, 1);
  const parts = final.filter(record => record.event === 'seal.part' && record.chain === 'truce-final').sort((a, b) => a.ordinal - b.ordinal);
  assert.equal(parts.map(record => Buffer.from(record.payload, 'base64').toString()).join(''), 'FLAG{WINTER_STAR_REBORN}');
});

test('Every Story challenge has a video and the boss uses the ending clip', () => {
  const content = JSON.parse(readFileSync('themes/student-branches/content.json'));
  const story = content.filter(challenge => challenge.id.startsWith('story-'));
  const actEntryPrerequisites = new Map([[4, 'story-02'], [7, 'story-04'], [10, 'story-08'], [13, 'story-10']]);
  assert.equal(story.length, 15);
  for (const [index, challenge] of story.entries()) {
    assert.ok(challenge.points >= 3);
    assert.equal(challenge.downloads.length, 0);
    assert.doesNotMatch(challenge.text, /download/i);
    const evidence = challenge.text.match(/\/home\/kali\/Desktop\/Challenges\/JA\/(story-[\w-]+\.(?:pcap|img|txt|jsonl|elf))/);
    assert.ok(evidence, challenge.id);
    assert.ok(statSync(path(evidence[1])).size > 0);
    for (const url of [challenge.discoveryVideo, challenge.solveVideo]) {
      const video = readFileSync(`public${url}`);
      assert.equal(video.toString('ascii', 4, 8), 'ftyp');
    }
    if (index) assert.deepEqual(challenge.dependsOn.filter(id => !id.startsWith('npe:')), [actEntryPrerequisites.get(index + 1) ?? story[index - 1].id]);
  }
  assert.equal(story.at(-1).icon, 'boss');
  assert.equal(story.at(-1).solveVideo, '/videos/student-branches/story/story-ending.mp4');
  assert.deepEqual(story.filter(c => c.rewards.keys.length).map(c => [c.id, c.rewards.keys[0]]), [
    ['story-02', 'red'], ['story-04', 'blue'], ['story-08', 'green'], ['story-10', 'silver'], ['story-15', 'gold'],
  ]);
});
