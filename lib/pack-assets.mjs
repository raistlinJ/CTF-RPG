// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

export const assetKeyPattern =
  /^[a-f0-9]{64}\.(png|jpg|jpeg|webp|gif|mid|midi|wav|mp3|ogg|pdf|txt|csv|zip|bin|mp4|webm|glb)$/;

const markdown = unified().use(remarkParse).use(remarkGfm);
// Only local files are portable. Ignore routes, external sites, code samples
// and unused reference definitions. Keep the original Markdown formatting.
export function mapMarkdownFiles(text, mapPath) {
  if (!text?.includes("/")) return text;
  const definitions = new Map(), references = new Set(), edits = [];
  function link(node) {
    const path = node.url.split(/[?#]/, 1)[0];
    const upload = path.startsWith("/api/assets/") && assetKeyPattern.test(path.slice(12));
    const local = /^\/(?!api\/)(?:[\w.-]+\/)*[\w.-]+\.[\w-]+$/.test(path) &&
      !path.split("/").some(part => part === "." || part === "..");
    if (!upload && !local) return;
    const next = mapPath(path);
    if (next === path) return;
    const {start, end} = node.position;
    const source = text.slice(start.offset, end.offset);
    // Locate the destination after the label, even if the label also names the file.
    const labelEnd = node.children?.at(-1)?.position.end.offset ?? start.offset;
    const delimiter = node.type === "definition" ? "]:" : "](";
    const marker = source.indexOf(delimiter, labelEnd - start.offset);
    const index = source.indexOf(path, marker + 2);
    if (marker < 0 || index < 0) throw Error(`Cannot relocate Markdown file ${path}.`);
    edits.push({offset:start.offset + index, length:path.length, next});
  }
  function visit(node) {
    if (node.type === "link" || node.type === "image") link(node);
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
    if (node.type === "linkReference" || node.type === "imageReference")
      references.add(node.identifier);
    node.children?.forEach(visit);
  }
  visit(markdown.parse(text));
  for (const id of references) if (definitions.has(id)) link(definitions.get(id));
  for (const edit of edits.sort((a,b) => b.offset - a.offset))
    text = text.slice(0, edit.offset) + edit.next + text.slice(edit.offset + edit.length);
  return text;
}
export function contentAssets(challenges) {
  const paths = new Set(), inline = new Set();
  function collect(path) {
    paths.add(path);
    if (path.startsWith("/api/assets/")) inline.add(path);
    return path;
  }
  for (const c of challenges) {
    for (const path of [...c.downloads.map(d => d.url), c.discoveryVideo, c.solveVideo])
      if (path?.startsWith("/")) paths.add(path);
    mapMarkdownFiles(c.text, collect);
    for (const hint of c.hints || []) mapMarkdownFiles(hint.text, collect);
  }
  return { paths, inline };
}
export const contentPaths = challenges => [...contentAssets(challenges).paths];
