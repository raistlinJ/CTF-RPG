import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

const root = "theme-packs/JA-challenges";
const evidence = (name) => readFileSync(`${root}/${name}`);

test("JA challenges use VM files without attachments", () => {
  const content = JSON.parse(readFileSync("themes/student-branches/content.json"));
  const ja = content.filter((challenge) => challenge.id.startsWith("ja-"));
  assert.equal(ja.length, 25);
  for (const challenge of ja) {
    assert.equal(challenge.downloads.length, 0);
    const path = challenge.text.match(/\/home\/kali\/Desktop\/Challenges\/JA\/([\w-]+\.(?:pcap|img|txt|jsonl|elf))/);
    assert.ok(path, challenge.id);
    assert.ok(statSync(`${root}/${path[1]}`).size > 0);
    assert.doesNotMatch(challenge.text, /download/i);
  }
});

function packets(name) {
  const data = evidence(name);
  assert.equal(data.readUInt32LE(0), 0xa1b2c3d4);
  const result = [];
  for (let offset = 24; offset < data.length;) {
    assert.ok(offset + 16 <= data.length);
    const length = data.readUInt32LE(offset + 8);
    const frame = data.subarray(offset + 16, offset + 16 + length);
    assert.equal(frame.length, length);
    assert.equal(frame.readUInt16BE(12), 0x0800);
    const ip = 14;
    const ihl = (frame[ip] & 15) * 4;
    const protocol = frame[ip + 9];
    const src = [...frame.subarray(ip + 12, ip + 16)].join(".");
    const dst = [...frame.subarray(ip + 16, ip + 20)].join(".");
    const sourcePort = frame.readUInt16BE(ip + ihl);
    const destPort = frame.readUInt16BE(ip + ihl + 2);
    const tcpHeader = protocol === 6 ? (frame[ip + ihl + 12] >> 4) * 4 : 8;
    result.push({ src, dst, sourcePort, destPort, protocol,
      payload: frame.subarray(ip + ihl + tcpHeader) });
    offset += 16 + length;
  }
  return result;
}

test("JA medium and hard captures have varied, solvable surrounding traffic", () => {
  for (const [index, minimum] of [[3, 100], [4, 150], [5, 200]]) {
    const frames = packets(`wireshark-0${index}.pcap`);
    assert.ok(frames.length >= minimum);
    assert.ok(new Set(frames.map(({ src, dst }) => `${src}|${dst}`)).size >= 50);
    assert.ok(new Set(frames.map(({ destPort }) => destPort)).size >= 4);
    assert.deepEqual(new Set(frames.map(({ protocol }) => protocol)), new Set([6, 17]));
  }
  const capture = packets("wireshark-05.pcap");
  const target = capture.filter(({ src, dst, sourcePort, destPort }) =>
    src === "10.24.12.8" && dst === "198.51.100.44" &&
    sourcePort === 50301 && destPort === 80);
  assert.equal(target.length, 4);
  const reassembled = Buffer.concat(target.map(({ payload }) => payload)).toString();
  assert.match(reassembled, /X-Case: JA-W05/);
  assert.match(reassembled, /seal=FLAG\{PACKET_REASSEMBLED\}/);
});

test("JA memory, disk, encoding, and transcript evidence have decoys", () => {
  assert.ok(statSync(`${root}/ja-memory.elf`).size > 1_000_000_000);
  assert.ok(statSync(`${root}/symbols/linux/debian-5.10.0-46-cloud-amd64.json.xz`).size > 1_000_000);
  for (const [index, minimum] of [[3, 25], [4, 35], [5, 40]]) {
    const disk = evidence(`autopsy-0${index}.img`);
    const rootStart = 13 * 512;
    const entries = Array.from({ length: 64 }, (_, i) => disk[rootStart + i * 32]);
    assert.ok(entries.filter((byte) => byte !== 0).length >= minimum);
  }
  for (const [index, minimum] of [[3, 25], [4, 30], [5, 35]]) {
    assert.ok(evidence(`encoding-0${index}.txt`).toString().trimEnd().split("\n").length >= minimum);
  }
  const records = evidence("winter-agent-transcript.jsonl").toString().trimEnd().split("\n").map(JSON.parse);
  assert.equal(records.length, 12000);
  assert.ok(new Set(records.map(({ event }) => event)).size >= 10);
  assert.ok(new Set(records.map(({ dst_ip }) => dst_ip)).size >= 100);
  assert.equal(records.filter((record) => record.case === "JA-T01" && record.event === "route.commit" && record.approved === true).length, 1);
});
