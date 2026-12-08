// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
// Authoritative source for the fifteen-challenge Story branch.
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { parseTheme } from '../lib/theme-schema.mjs';
import { parseChallenges } from '../lib/config-schema.mjs';
import { createWorld } from '../lib/world-data.mjs';
import { findChallengeLocation } from '../lib/challenge-placement.mjs';
import themeSource from '../themes/student-branches/theme.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const theme = parseTheme(themeSource), world = createWorld(theme.world);
const kali = '/home/kali/Desktop/Challenges/JA';
const specs = [
  { title: 'The Stolen Heat Beacon', map: 'story-post-office', file: 'story-01-beacon.pcap', points: 3, answer: 'FLAG{198.51.100.64}',
    task: 'When the Holiday Star dimmed, Santa captured Doom’s relay traffic. Find the POST /heat/beacon request marked X-Case: STORY-01 and X-Status: approved. Submit its destination IPv4 address inside FLAG braces.',
    hint: 'Filter HTTP traffic for /heat/beacon and compare the case and status headers.', stronger: 'The approved POST starts at 10.31.1.8:50101; read its destination IP, not the rehearsal flow.', npc: 'npe:story-santa:briefing' },
  { title: 'The Glass Key', map: 'story-post-office', file: 'story-02-key.pcap', points: 3, answer: 'FLAG{NORTH_GLASS}',
    task: 'Doom’s relay hid the glass key in two DNS TXT answers. Join the current part=1 data from key.winterstar.test with the current part=2 data from key-2.winterstar.test. Ignore retired records. Solving this case earns the red key for the ARC door.',
    hint: 'Filter dns.txt, then inspect status=current and part fields.', stronger: 'Read the data fields in part order from key.winterstar.test and key-2.winterstar.test.', key: 'red' },
  { title: 'Open the Archive Gate', map: 'story-post-office', file: 'story-03-gateway.pcap', points: 5, answer: 'FLAG{FROST_PASS_9}',
    task: 'With the glass key restored, examine the next capture. Follow the TCP stream carrying POST /gateway/open with X-Case: STORY-03. Submit its X-Route-Seal header value to document how Doom opened the gate.',
    hint: 'Find the approved gateway flow and reassemble its split HTTP headers.', stronger: 'Follow the flow 10.31.1.8:50201 to 198.51.100.64:80; read X-Route-Seal.' },
  { title: 'Night Manifest', map: 'story-parcel-depot', file: 'story-04-manifest.img', points: 3, answer: 'FLAG{NIGHT_MANIFEST}',
    task: 'Squirrel Girl recovered an archive disk. Open ROUTES.CSV, find route NIGHT with status approved, and submit that row’s seal to earn the blue key for the TUN door.',
    hint: 'Add the FAT12 image to Autopsy and read ROUTES.CSV.', stronger: 'The approved NIGHT row is near the end of the CSV, after draft and retired rows.', key: 'blue' },
  { title: 'Deleted Ion Dispatch', map: 'story-parcel-depot', file: 'story-05-deleted.img', points: 5, answer: 'FLAG{ARCHIVE_ION}',
    task: 'Doom deleted the Ion convoy dispatch. Use INDEX.TXT to identify the deleted root entry ?ON.TXT, recover it in Autopsy, and submit the value marked current. Ignore old rehearsal notes.',
    hint: 'Enable deleted-file view in Autopsy and use the name clue from INDEX.TXT.', stronger: 'The deleted ?ON.TXT data cluster still contains current=FLAG{...}; ignore OLD.TXT.', npc: 'npe:story-squirrel:briefing' },
  { title: 'Hidden Tunnel Vector', map: 'story-parcel-depot', file: 'story-06-hidden.img', points: 5, answer: 'FLAG{TUNNEL_VECTOR}',
    task: 'After speaking with Squirrel Girl and opening the hidden parcel tag, inspect the disk image. Find the file with both Hidden and System attributes. Submit its tunnel vector marked current to identify the hidden passage.',
    hint: 'Ask Squirrel Girl where to Search, wave to the tag you find, then inspect FAT file attributes.', stronger: 'Stand on (8,18), use Search nearby, wave to the tag, then read TUNNEL.TXT with Hidden and System attributes.', npc: 'npe:story-parcel-tag:opened' },
  { title: 'Echo of Yule', map: 'story-service-tunnels', file: 'story-07-echo.txt', points: 3, answer: 'FLAG{ECHO_OF_YULE}',
    task: 'The first tunnel ward holds an encoded message from the rescue team. Select the status=live line, Base64-decode its payload, then apply ROT13. Submit the resulting flag.',
    hint: 'There are many draft rows; select the live row before decoding.', stronger: 'The Base64 result starts SYNT{. ROT13 turns it into the submitted flag.' },
  { title: 'Runestone Ward', map: 'story-service-tunnels', file: 'story-08-rune.txt', points: 5, answer: 'FLAG{RUNESTONE_42}',
    task: 'Doctor Strange’s second ward marks one rune as live. Select rune=live, convert its hex to bytes, then XOR every byte with 0x2a. Submit the decoded flag to earn the green key for the ENG door.',
    hint: 'Talk to Doctor Strange; the live record is distinct from the many drafts.', stronger: 'Use rune=live. Apply byte XOR, not text substitution; the decoded bytes begin FLAG.', npc: 'npe:story-strange:briefing', key: 'green' },
  { title: 'Orbit Through the Rune', map: 'story-service-tunnels', file: 'story-09-orbit.txt', points: 5, answer: 'FLAG{ORBITAL_ROUTE}',
    task: 'After activating the hidden frost rune, open the final ward note. Select status=final, reverse its payload, Base64-decode it, then apply ROT13. Submit the resulting flag to confirm the route to the Star Engine.',
    hint: 'After Strange’s briefing, stand on (32,18), use Search nearby, and wave to the rune.', stronger: 'Select status=final after opening the rune; reverse, Base64-decode, then ROT13.', npc: 'npe:story-rune:opened' },
  { title: 'Doom’s Star Lift', map: 'story-orbital-labs', file: 'story-memory.elf', points: 3, answer: 'FLAG{732}',
    task: 'Rocket found an outbound socket owned by star-lift, the process stealing the Star’s warmth. Match its PID between Volatility 3 process and socket results, then submit the PID inside FLAG braces to earn the silver key for the THR door.',
    hint: 'Run linux.pslist.PsList, then linux.sockstat.Sockstat; match star-lift by PID.', stronger: 'The star-lift socket points to 203.0.113.101:8443; its PID is 732.', npc: 'npe:story-rocket:briefing', key: 'silver' },
  { title: 'The Frozen Injection', map: 'story-orbital-labs', file: 'story-memory.elf', points: 5, answer: 'FLAG{ICE_DREAM}',
    task: 'The star-lift process has an anonymous memory region that is writable and executable. Run Volatility 3 malfind, skip the leading 90 90 NOP bytes, and decode the remaining hex preview as ASCII.',
    hint: 'Select the star-lift row with rwx protection in linux.malware.malfind.Malfind.', stronger: 'PID 732 has the region. Skip 90 90 and decode the hex beginning 46 4c 41 47.' },
  { title: 'The Throne Channel', map: 'story-orbital-labs', file: 'story-memory.elf', points: 5, answer: 'FLAG{THRONE_CHANNEL}',
    task: 'Rocket traces the lift to an open THRONE-CHANNEL.txt file. Locate it with Volatility 3, recover its cached contents from the memory image, and submit the SEAL value to confirm the throne channel.',
    hint: 'Use linux.lsof.Lsof for the full path, then linux.pagecache.InodePages --find with --dump.', stronger: 'The full path ends /home/lab/doomwinter/THRONE-CHANNEL.txt. Read the recovered SEAL line.' },
  { title: 'The Committed Relay', map: 'story-castle', file: 'story-13-agents.jsonl', points: 3, answer: 'FLAG{203.0.113.211}',
    task: 'Inside Castle Doom, the agent log lists conflicting exit addresses. Find case STORY-13 with event relay.commit and approved=true. Submit its exit_ip inside FLAG braces.',
    hint: 'Filter the JSONL records by case, event, and approved state.', stronger: 'Sequence 421 is the approved relay.commit; sequence 170 is a rejected decoy.' },
  { title: 'Warmth Override', map: 'story-castle', file: 'story-14-agents.jsonl', points: 5, answer: 'FLAG{WARMTH_OVERRIDE}',
    task: 'The Silver Surfer’s truce override is in the agent log. Find the seal.audit record for case STORY-14 with seal_id WARMTH-7 and status accepted. Decode its hex-ascii payload and submit the flag.',
    hint: 'Talk to the Silver Surfer and filter by seal_id and accepted status.', stronger: 'Sequence 584 is accepted. Decode its payload two hex digits per byte; sequence 246 is retired.', npc: 'npe:story-surfer:briefing' },
  { title: 'Doctor Doom: Winter Dominion', map: 'story-castle', file: 'story-15-agents.jsonl', points: 7, answer: 'FLAG{WINTER_STAR_REBORN}',
    task: 'Doom’s final chain holds the Holiday Star’s remaining warmth. Activate the hidden Star sigil, then use the STORY-15 agent log: confirm seal.approve for chain truce-final, Base64-decode its three seal.part payloads, and join them by ordinal. Submit the resulting flag to restore the Star and defeat Doom.',
    hint: 'After the Surfer’s briefing, stand on (31,18), use Search nearby, and wave to the sigil. Then distinguish truce-final from draft.', stronger: 'The approved chain has parts at sequences 481, 618, and 793; sort by ordinal before joining.', npc: 'npe:story-star-sigil:opened', key: 'gold', boss: true },
];
const actEntryPrerequisites = { 4: 'story-02', 7: 'story-04', 10: 'story-08', 13: 'story-10' };
const story = [];
for (const [index, spec] of specs.entries()) {
  const n = index + 1, id = `story-${String(n).padStart(2, '0')}`;
  const cost = spec.points === 3 ? [0, 1] : spec.points === 5 ? [1, 2] : [2, 3];
  const challenge = {
    id, map: spec.map, location: { x: 12 + index % 3 * 6, y: 12 + Math.floor(index / 3) % 2 * 3 },
    object: `${String(n).padStart(2, '0')} · ${spec.title}`, region: `Story · Act ${Math.floor(index / 3) + 1}`,
    text: `${spec.task}\n\nOn the Kali VM, analyze \`${kali}/${spec.file}\`. ${spec.file.endsWith('.elf') ? `OS clue: Debian GNU/Linux 11 (Bullseye), x86-64; kernel 5.10.0-46-cloud-amd64. Use Volatility 3's \`linux.*\` plugins and the matching symbols in \`${kali}/symbols\`.` : ''} Submit the requested result in \`FLAG{...}\` format.`,
    grading: 'automatic', visibility: 'visible', caseSensitive: true, flags: [spec.answer], points: spec.points,
    icon: spec.boss ? 'boss' : 'star', iconSize: spec.boss ? 3 : 1, bossStyle: spec.boss ? 'boss-doctor-doom' : 'classic',
    dependsOn: [...(index ? [actEntryPrerequisites[n] ?? `story-${String(n - 1).padStart(2, '0')}`] : []), ...(spec.npc ? [spec.npc] : [])],
    hints: [
      { id: `story-${n}-first`, label: 'First clue', text: spec.hint, cost: cost[0] },
      { id: `story-${n}-second`, label: 'Stronger clue', text: spec.stronger, cost: cost[1] },
    ],
    downloads: [],
    discoveryVideo: `/videos/student-branches/story/story-${String(n).padStart(2, '0')}-pre.mp4`,
    solveVideo: spec.boss ? '/videos/student-branches/story/story-ending.mp4' : `/videos/student-branches/story/story-${String(n).padStart(2, '0')}-post.mp4`,
    rewards: { keys: spec.key ? [spec.key] : [], incantations: [] },
  };
  const found = findChallengeLocation(world, [...story, challenge], spec.map, challenge.location, id);
  if (!found) throw Error(`No placement for ${id}`);
  challenge.location = found;
  story.push(challenge);
}
const yaml = `# Story branch, generated by scripts/generate-story-challenges.mjs\n${stringify({ challenges: story })}`;
parseChallenges(yaml, theme.world.maps.map(map => map.id), false);
writeFileSync(resolve(root, 'themes/student-branches/story-challenges.yaml'), yaml);
console.log(`Wrote ${story.length} Story challenges`);
