# Student Developer Branches: Doom’s Winter Dominion

The **Student Developer Branches** paired content pack includes 25 JA challenges and a 15-challenge main Story route. JA has five each for Volatility 3 memory-image analysis, Wireshark, Autopsy, encoding/decoding, and a 12,000-record agent transcript. Each series progresses through Easy, Easy-medium, Medium, Medium-hard, and Hard, worth 1, 2, 3, 5, and 7 points respectively. Every challenge has two hints. Their point costs by difficulty are 0/0, 0/1, 0/1, 1/2, and 2/3. Answers and flags are in the authored source, so replace them before a graded event. The instructor-facing `challenges.docx` at the workspace root follows `Sample Challenges.docx` and includes all 40 answers, hint costs, and solution steps.

## Install and evidence

Import `theme-packs/student-branches-theme.zip` with `theme-packs/student-branches-content.zip` as the matching content pack. The starter layout has 57 maps. JM keeps LAB and LMO. HT keeps HT1–HT4, HT6 and HT7 so existing directions still work. JA has five rooms. Only JA and Story have challenge content in this starter pack. Use a game ZIP from the running installation to preserve the other branches’ authored activities. The content pack includes the Story videos. Evidence files are supplied separately for the Kali VM and are not attached to the challenges.

To copy the evidence to the separate Kali VM, transfer `theme-packs/student-branches-evidence.zip` and extract it with:

```sh
mkdir -p /home/kali/Desktop/Challenges/JA
unzip student-branches-evidence.zip -d /home/kali/Desktop/Challenges/JA
```

Every challenge that names a file includes that exact Kali destination path. The ZIP contains two full memory captures, a matching Linux symbol file, packet captures, FAT12 disk images, encoding notes, agent transcripts, a student README, and checksums. The same JA capture supports five memory challenges; the Story capture supports three.

The medium and hard evidence includes surrounding records and plausible decoys. Wireshark 3–5 contain 123, 186, and 256 packets with varied IP pairs, source and destination ports, DNS, HTTP, TLS, and NTP traffic. The memory captures contain normal Debian services plus staged Doomstadt processes, varied sockets, open draft files, and anonymous executable memory. The later FAT12 images contain 30–46 root entries, including draft or deleted files, and the later encoding notes contain 26–36 decoy records. The JA transcript contains 12,000 records with competing candidate events. Challenge wording and hints identify the attributes needed to isolate each approved answer.

The Volatility 3 cases use **genuine QEMU RAM captures** from a clean Debian GNU/Linux 11 (Bullseye) x86-64 VM, kernel 5.10.0-46-cloud-amd64. The `.elf` files open with Volatility 3 2.28.2 or later and the bundled `symbols/linux/*.json.xz`. Their challenge text supplies the captured OS clue and points students to `linux.*` plugins. Run `VOL3=/path/to/vol python3 scripts/verify-memory-evidence.py` from the repository to check the images and refresh the actual Volatility output excerpts in `themes/student-branches/instructor-evidence`; those instructor reports stay outside the student ZIP. The `.pcap` files open in Wireshark; the `.img` files are FAT12 filesystems Autopsy can ingest.

## Route

Enter **JA** from the Student Developer Hub. Rocket Raccoon on the JA orbital station explains the route and the first hidden cache. Beta Ray Bill's office briefing opens the memory series. Unapproved Updater earns the **red key** for the orbital labs, Vault SNI earns the **blue key** for the royal archives, and Approved Aurora Row earns the **green key** for the service tunnels. Doctor Strange points to a second hidden cache in those tunnels. Students must stand on each cache's exact tile, **Search**, then wave **👋** to reveal the dependent challenge. The final transcript task requires all four technical series and the transcript route to be complete; it awards a gold key.

## Main Story route

Enter the top **STY** door in the Developer Hub to begin the Story route. The live transport labels are limited to three characters. Fifteen medium to hard challenges follow five acts: the silent relay, parcel archive, frost wards, orbital Star Engine, and Doom’s winter throne. Each act has evidence files; the three orbital memory challenges share the Story capture. The Glass Key (02), Night Manifest (04), Runestone Ward (08), and Doom’s Star Lift (10) award the red, blue, green, and silver keys for the next locked doors. Santa, Squirrel Girl, Doctor Strange, Rocket, and the Silver Surfer stand one tile from each room’s arrival point. Three hidden searches require their conversations and a wave. The final challenge is a three-tile Doctor Doom boss and awards the gold key.

Every Story challenge plays a distinct captioned four-second clip when encountered and another when solved. The clips use Doom holiday maps, character artwork, and animated packet, archive, ward, process, or agent motifs. Defeating Doom plays a ten-second, three-scene ending with original chime audio. The Story evidence is in `student-branches-evidence.zip`. Its PCAPs contain 152–223 frames, its FAT12 images contain 36–46 root entries, and its agent logs span 3,000–5,000 records each.

The scripted evidence is deterministic, fictional training data. Addresses in the cases use documentation IP ranges and `.test` hostnames. The QEMU captures are authentic but not byte-for-byte reproducible because process IDs, clocks, and kernel memory placement vary between runs. No external target is involved.

## Rebuild

```sh
python3 scripts/generate-ja-evidence.py
python3 scripts/generate-story-evidence.py
node scripts/generate-ja-challenges.mjs
node scripts/generate-story-challenges.mjs
python3 scripts/generate-story-videos.py
npm run themes:build
python3 scripts/generate-ja-docx.py '../Sample Challenges.docx' ../challenges.docx
python3 scripts/bundle-student-evidence.py
```

The evidence scripts rewrite the packet, disk, encoding, and transcript files in `theme-packs/JA-challenges` and `theme-packs/STORY-challenges`. They do not overwrite the captured `.elf` images. `scripts/memory-lab-fixture.py` is the source for the staged guest activity; recapturing memory requires a clean x64 guest and revalidating all PID answers. The challenge scripts rewrite the JA and Story YAML; edit the source scripts when changing questions or answers. The video script uses `STORY_CUTSCENES.json` and requires ffmpeg. The pack build validates dependencies and map placement, writes `content.json`, and rebuilds both Student Developer Branches packs. The document command refreshes the instructor sheet from the sample using `python-docx`. The bundle command creates the VM transfer ZIP.
