// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
// Authoritative JA challenge source. Run evidence generator, then themes:build.
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stringify } from "yaml";
import { parseTheme } from "../lib/theme-schema.mjs";
import { parseChallenges } from "../lib/config-schema.mjs";
import { createWorld } from "../lib/world-data.mjs";
import { challengeLocationAvailable } from "../lib/challenge-placement.mjs";
import studentBranches from "../themes/student-branches/theme.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const theme = parseTheme(studentBranches);
const world = createWorld(theme.world);
const kali = "/home/kali/Desktop/Challenges/JA";
const points = [1, 2, 3, 5, 7];
const levels = ["Easy", "Easy-medium", "Medium", "Medium-hard", "Hard"];
const hintCosts = [[0, 0], [0, 1], [0, 1], [1, 2], [2, 3]];
const strongerHints = {
  volatility: [
    "Run linux.pslist.PsList and read the PID on the doom-update row under winter-sync.",
    "The updater's PID is 715. In linux.sockstat.Sockstat, read its Destination Addr rather than Source Addr.",
    "The giftledger child is mistletoe-cmd. Decode its -EncodedCommand from linux.psaux.PsAux using UTF-16LE.",
    "Use ribbon's rwx Anonymous Mapping in linux.malware.malfind.Malfind. Skip the 90 90 prefix; hex 46 4c 41 47 begins FLAG.",
    "In linux.lsof.Lsof, archive-worker has STAR-TRUCE-42.txt open. Recover it with linux.pagecache.InodePages --find and --dump.",
  ],
  wireshark: [
    "The relay query is frame 2; inspect its dns.qry.name field.",
    "The /dispatch request is the second HTTP packet. Its X-Holiday-Route field contains the value to submit.",
    "Narrow to TLS traffic from 10.24.12.8 to 198.51.100.44:443; inspect the production vault SNI, not staging names.",
    "The live TXT answers belong to star-key.doomstadt.test and star-key-2.doomstadt.test. Join only their data substrings in part order.",
    "Follow the TCP flow from 10.24.12.8:50301 to 198.51.100.44:80. Its reassembled POST has X-Case: JA-W05 and a seal parameter.",
  ],
  autopsy: [
    "Open NOTICE.TXT in the FAT12 root and use its approved seal; DRAFT.TXT contains an old value.",
    "In ROUTES.CSV, compare both route and status. The AURORA/APPROVED row is the only one to submit.",
    "VAULT.TXT carries both Hidden and System FAT attributes; read its text content after locating it.",
    "Look for the deleted name shown as ?OUTE.TXT. Its data cluster still contains text even though its FAT entry is free.",
    "The star-restoration,approved line points to SEAL.TXT. Ignore DRAFT.TXT and OLD.TXT.",
  ],
  encoding: [
    "Treat 46 as F and 4c as L, then continue byte by byte through the hex line.",
    "After Base64 decoding, the text starts SYNT{. ROT13 changes SYNT to FLAG.",
    "The route field begins with percent-encoded Base64 characters. Decode every %XX byte before Base64.",
    "For each byte b, compute b ^ 0x2a. The first decoded bytes spell FLAG.",
    "The reversed line becomes valid Base64. Its decoded text starts SYNT{, so ROT13 is the final step.",
  ],
  transcript: [
    "The approved JA-T01 route.commit is sequence 187. Read exit_ip, not peer_ip from heartbeat records.",
    "The ornament-7 record is sequence 473. Decode its payload field with Base64.",
    "The frost-ledger-38 record is sequence 801. Decode its payload two hex digits at a time.",
    "The committed STAR-24 plan.bind is sequence 1136. Its route_id has hyphens that must become underscores.",
    "The approved chain is truce-final. Decode seal.part at sequences 1488 and 1490, then join ordinal 1 before 2.",
  ],
};
const emptyRewards = () => ({ keys: [], incantations: [] });
const file = (stem, ext) => `${stem}.${ext}`;
const row = (subject, index, title, map, location, task, answer, hint, filename, dependsOn, reward) => ({
  id: `ja-${subject}-${String(index).padStart(2, "0")}`,
  map, location, object: `${String(index).padStart(2, "0")} · ${title}`,
  region: `JA · ${subject === "volatility" ? "Memory Desk" : subject === "wireshark" ? "Packet Watch" : subject === "autopsy" ? "Royal Disk Archive" : subject === "encoding" ? "Cipher Ward" : "Agent Transcript"} · ${levels[index - 1]}`,
  text: `${task}\n\nOn the Kali VM, analyze \`${kali}/${filename}\`. ${subject === "volatility" ? `OS clue: Debian GNU/Linux 11 (Bullseye), x86-64; kernel 5.10.0-46-cloud-amd64. Use Volatility 3's \`linux.*\` plugins and the matching symbols in \`${kali}/symbols\`.` : ""} Submit the requested result in \`FLAG{...}\` format.`,
  grading: "automatic", visibility: "visible", icon: "star", iconSize: 1,
  flags: [answer], caseSensitive: true, points: points[index - 1],
  hints: [
    { id: `${subject}-${index}-first`, label: "First clue", text: hint, cost: hintCosts[index - 1][0] },
    { id: `${subject}-${index}-second`, label: "Stronger clue", text: strongerHints[subject][index - 1], cost: hintCosts[index - 1][1] },
  ],
  downloads: [], dependsOn, rewards: reward ?? emptyRewards(),
});

const volTasks = [
  ["Unapproved Updater", "Doom's updater is a child of winter-sync in the captured memory. Use Volatility 3 to find its PID.", "FLAG{715}", "Run linux.pslist.PsList and compare the PID and PPID columns for winter-sync and doom-update."],
  ["Updater's Remote End", "Correlate the process list with socket data. Which remote IPv4 address belongs to doom-update?", "FLAG{198.51.100.73}", "Match doom-update's PID between linux.pslist.PsList and linux.sockstat.Sockstat; inspect Destination Addr."],
  ["Encoded Mistletoe Command", "Find giftledger's mistletoe-cmd child. Decode its -EncodedCommand as Base64 UTF-16LE and submit the flag.", "FLAG{IRON_MISTLETOE}", "Use linux.pstree.PsTree to identify the child and linux.psaux.PsAux to read its complete arguments."],
  ["Ribbon in Memory", "Find ribbon's anonymous writable and executable memory region with Volatility 3. Decode its hex preview as ASCII after the NOP bytes.", "FLAG{RIBBON_INJECT}", "Run linux.malware.malfind.Malfind and inspect ribbon's rwx mapping."],
  ["Sealed Star File", "The archive-worker process holds many files open. Find the sealed STAR-TRUCE file with Volatility 3, recover its cached contents, and submit its SEAL value.", "FLAG{STAR_TRUCE_42}", "Run linux.lsof.Lsof to identify the full path, then linux.pagecache.InodePages --find with --dump to recover the text."],
];
const wireTasks = [
  ["Sleigh DNS Call", "Which queried DNS name is the Holiday Star relay, rather than a health check or backup? Submit the hostname inside FLAG braces.", "FLAG{star-relay.doomstadt.test}", "Filter on dns and inspect query names."],
  ["Dispatch Header", "Inspect HTTP requests. Submit the exact X-Holiday-Route header value from /dispatch.", "FLAG{SLEIGH_ROUTE_7}", "Filter http and expand the request headers for /dispatch."],
  ["Vault SNI", "Many TLS ClientHello messages appear. Submit the production winter vault SNI hostname inside FLAG braces; ignore staging and decoy names.", "FLAG{vault.winter.latveria.test}", "Filter tls.handshake.extensions_server_name and compare SNI hostnames across flows."],
  ["Split Snowstar TXT", "The current star key is split across TXT answers for star-key.doomstadt.test and star-key-2.doomstadt.test. Join their part=1 and part=2 data fields; ignore retired answers.", "FLAG{DNS_SNOWSTAR}", "Filter dns.txt, then narrow by the two current star-key query names."],
  ["Reassembled Restoration", "Find the POST /star/restore flow with X-Case: JA-W05 among other traffic. Its HTTP request is split across packets. Follow that TCP stream and submit its seal parameter.", "FLAG{PACKET_REASSEMBLED}", "Filter tcp.port == 80, find the JA-W05 flow, then Follow TCP Stream to reassemble its request."],
];
const diskTasks = [
  ["Parcel Desk Notice", "Add the FAT12 image to Autopsy as a disk image. Read NOTICE.TXT and submit its approved seal, not the draft.", "FLAG{PARCEL_LEDGER_OPEN}", "Browse root files in the file tree."],
  ["Approved Aurora Row", "In ROUTES.CSV, locate the row whose route is AURORA and status is APPROVED. Submit its seal.", "FLAG{AURORA_MANIFEST}", "Autopsy's text view can display the CSV; compare both route and status."],
  ["Hidden Vault Note", "Find the file marked hidden and system in the FAT12 root. Read its Winter Star access seal.", "FLAG{HIDDEN_GIFT_VAULT}", "Inspect file metadata/attributes, then open VAULT.TXT."],
  ["Deleted Sleigh Route", "Recover the deleted root entry named ?OUTE.TXT. Read its route seal; the OLD file is a decoy.", "FLAG{DELETED_SLEIGH_ROUTE}", "Enable deleted-file view. The first character of a FAT deleted entry is replaced with 0xE5."],
  ["Approved Star Timeline", "Use TIMELINE.CSV to identify the approved star-restoration file, then read that file's seal.", "FLAG{HOLIDAY_STAR_RESTORED}", "Follow the approved row's filename, not the newest or draft file."],
];
const encTasks = [
  ["Silver Hex Wrapping", "Decode the hex ASCII bytes in Doctor Doom's silver wrapping note.", "FLAG{IRON_HOLLY}", "Each pair of hex digits is one ASCII byte."],
  ["Rocket's Rotating Ornament", "Decode Rocket's Base64 ornament, then apply ROT13 to the decoded text.", "FLAG{RIBBON_RIBBON}", "The intermediate result begins SYNT{...}."],
  ["Percent-Wrapped Dispatch", "Percent-decode the route field, then Base64-decode the resulting payload.", "FLAG{MISTLETOE_RELAY}", "URL decoding must happen before Base64."],
  ["Strange's XOR Ward", "In the ward ledger, select ward=live. XOR its hex bytes with the one-byte key 0x2a and read the result as ASCII.", "FLAG{XOR_WINTER_WARD}", "Find ward=live before converting its hex to bytes and applying XOR."],
  ["Three-Layer Star Seal", "In the seal ledger, use seal=final. Reverse its payload, Base64-decode it, then apply ROT13. The Snowflake Cache must be opened first.", "FLAG{THREE_LAYER_STAR}", "Talk to Doctor Strange for the cache tile; Search it and wave, then select seal=final and apply all three transforms."],
];
const transcript = file("winter-agent-transcript", "jsonl");
const transcriptTasks = [
  ["Approved Exit IP", "The 12,000-line agent transcript contains many candidate IPs. Find the approved route.commit event for case JA-T01 and submit its exit_ip inside FLAG braces.", "FLAG{203.0.113.77}", "Search for JA-T01 and require event=route.commit and approved=true."],
  ["Rocket's Red Ornament", "Find ornament.decode for case JA-T02 with ornament_id ornament-7. Base64-decode its payload and submit the result.", "FLAG{ROCKETS_RED_ORNAMENT}", "A JSONL-aware filter or text search for ornament-7 avoids the heartbeat decoys."],
  ["Frost Ledger", "Find ledger.decode for case JA-T03 and ledger_id frost-ledger-38. Decode its hex-ascii payload.", "FLAG{FROST_LEDGER_38}", "Read the encoding field; it is hex ASCII."],
  ["Committed North Gate", "After opening Rocket's invisible Frost Cache on the station, locate plan.bind for ticket STAR-24 with status committed. Submit route_id inside FLAG braces, replacing hyphens with underscores.", "FLAG{NORTH_GATE_12}", "Rocket gives the exact Search tile. Wave to the discovered cache, then filter ticket STAR-24."],
  ["Final Truce Chain", "Correlate seal.part records with chain truce-final and its approved seal.approve. Base64-decode the parts, join them by ordinal, and submit the restored flag.", "FLAG{DOOMSTAR_RESTORED}", "There are two approved parts. Sort by ordinal before joining."],
];

const challenges = [];
const addSeries = (name, tasks, map, locations, firstDependency, keyAward, fileFor) => {
  tasks.forEach(([title, task, answer, hint], n) => {
    const index = n + 1;
    const id = `ja-${name}-${String(index).padStart(2, "0")}`;
    const dependsOn = n ? [`ja-${name}-${String(n).padStart(2, "0")}`] : [firstDependency];
    if (name === "encoding" && index === 5) dependsOn.push("npe:ja-snowflake-cache:opened");
    if (name === "transcript" && index === 4) dependsOn.push("npe:ja-frost-cache:opened");
    if (name === "transcript" && index === 5) dependsOn.push("ja-volatility-05", "ja-wireshark-05", "ja-autopsy-05", "ja-encoding-05");
    const reward = index === keyAward?.index ? { keys: [keyAward.color], incantations: [] } : undefined;
    const c = row(name, index, title, map, locations[n], task, answer, hint, fileFor(index), dependsOn, reward);
    if (!challengeLocationAvailable(world, challenges, map, c.location.x, c.location.y, id, c)) throw Error(`Invalid JA challenge tile: ${id}`);
    challenges.push(c);
  });
};
addSeries("volatility", volTasks, "ja-latverian-offices", [{x:12,y:10},{x:20,y:10},{x:28,y:14},{x:12,y:18},{x:28,y:18}], "npe:ja-bill:briefing", { index: 1, color: "red" }, () => "ja-memory.elf");
addSeries("wireshark", wireTasks, "ja-orbital-labs", [{x:16,y:10},{x:8,y:18},{x:16,y:18},{x:24,y:18},{x:32,y:18}], "ja-volatility-01", { index: 3, color: "blue" }, i => file(`wireshark-${String(i).padStart(2,"0")}`, "pcap"));
addSeries("autopsy", diskTasks, "ja-royal-archives", [{x:8,y:20},{x:16,y:20},{x:20,y:20},{x:24,y:20},{x:32,y:20}], "ja-wireshark-03", { index: 2, color: "green" }, i => file(`autopsy-${String(i).padStart(2,"0")}`, "img"));
addSeries("encoding", encTasks, "ja-service-tunnels", [{x:12,y:18},{x:16,y:18},{x:20,y:18},{x:24,y:18},{x:28,y:18}], "ja-autopsy-02", null, i => file(`encoding-${String(i).padStart(2,"0")}`, "txt"));
addSeries("transcript", transcriptTasks, "ja-orbital-station", [{x:8,y:10},{x:20,y:10},{x:16,y:14},{x:24,y:14},{x:32,y:18}], "npe:ja-rocket:briefing", { index: 5, color: "gold" }, () => transcript);

parseChallenges(stringify({ challenges }), theme.world.maps.map(m => m.id));
writeFileSync(resolve(root, "themes/student-branches/challenges.yaml"), stringify({ challenges }));
console.log(`Wrote ${challenges.length} JA challenges`);
