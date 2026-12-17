"use client";
// CTF-RPG — Copyright (c) 2026 Jaime C Acosta
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import GridSize from "../../grid-size";
import AdminHeader from "../../admin-header";
import ThemeNav from "../theme-nav";
import { BOSS_STYLES, themeBossStyles } from "@/lib/challenge-icon.mjs";
import { IMAGE_FILE_LIMIT, MAX_THEME_BOSSES, MAX_THEME_CHARACTERS, MAX_THEME_MAPS } from "@/lib/pack-limits.mjs";
import { Portrait, AdminAvatarPreview } from "@/app/page";
import type { Settings } from "../media/media-types";

type Tab = "players" | "entities" | "admins" | "bosses" | "maps";
type Addition = { gridScale?: number; name: string; sprite: string; file: File | null };
type ImageOption = { src: string; label: string };
const tabs: {id:Tab;label:string}[] = [{id:"players",label:"Players"},{id:"entities",label:"Non-playable"},{id:"admins",label:"Admins"},{id:"bosses",label:"Bosses"},{id:"maps",label:"Map artwork"}];
const blank: Addition = { name: "", sprite: "", file: null };
const uploadOption = "upload-new-image";

function ImagePicker({ label, value, options, fallback, disabled, onChange, onUpload }: {
  label: string;
  value: string | null;
  options: ImageOption[];
  fallback: string;
  disabled: boolean;
  onChange: (src: string | null) => void;
  onUpload?: (file: File) => void;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [choosingUpload, setChoosingUpload] = useState(false);
  return <>
    <label className="theme-media-picker">
      <span>{label}</span>
      <select disabled={disabled} value={choosingUpload ? uploadOption : value || ""} onChange={e => {
        const selected = e.currentTarget.value;
        if (selected === uploadOption) {
          setChoosingUpload(true);
          fileInput.current?.click();
          return;
        }
        setChoosingUpload(false);
        onChange(selected || null);
      }}>
        {onUpload && <option value={uploadOption}>Upload new image…</option>}
        <option value="">{fallback}</option>
        {options.map(o => <option key={o.src} value={o.src}>{o.label} · {o.src.split("/").at(-1)?.slice(0, 14)}</option>)}
      </select>
    </label>
    {onUpload && <label hidden={!choosingUpload} className="theme-media-file-picker">
      Choose image file
      <input ref={fileInput} type="file" accept=".png,.jpg,.jpeg,.webp,.gif" disabled={disabled} onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (!file) return;
        setChoosingUpload(false);
        onUpload(file);
      }} />
    </label>}
  </>;
}

function UploadPreview({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const preview = image.current;
    if (!preview) return;
    const url = URL.createObjectURL(file);
    preview.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img ref={image} className="new-appearance-preview" alt="New image preview" />;
}

function AppearancesPanel({onDirtyChange}:{onDirtyChange:(dirty:boolean)=>void}) {
  const [settings,setSettings] = useState<Settings|null>(null), [tab,setTab] = useState<Tab>("players");
  const [newPlayer,setNewPlayer] = useState<Addition>(blank), [newEntity,setNewEntity] = useState<Addition>(blank), [newBoss,setNewBoss] = useState<Addition>(blank), [newMap,setNewMap] = useState<Addition>(blank);
  const [dirty,setDirty] = useState(false), [busy,setBusy] = useState(false), [error,setError] = useState(""), [message,setMessage] = useState("");
  useEffect(()=>{
    let live=true;
    void fetch("/api/admin/theme-media").then(async r=>{const d=await r.json() as Settings&{error?:string};if(!r.ok)throw Error(d.error||"Administrator access required.");if(live)setSettings(d);}).catch(e=>{if(live)setError(e.message);});
    return()=>{live=false;};
  },[]);
  useEffect(()=>{const sync=()=>{const requested=new URLSearchParams(window.location.search).get("tab") || (window.location.hash==="#map-artwork"?"maps":"players");setTab(tabs.find(t=>t.id===requested)?.id||"players");};queueMicrotask(sync);window.addEventListener("popstate",sync);return()=>window.removeEventListener("popstate",sync);},[]);
  useEffect(()=>{onDirtyChange(dirty);},[dirty,onDirtyChange]);
  const styles = settings ? themeBossStyles(settings) : [];
  const options = settings ? [...new Map([
    ...settings.media.map(item=>[item.src,item.name] as const), ...settings.suppliedMedia.map(item=>[item.src,item.name] as const),
    ...settings.characters.filter(c=>c.sprite).map(c=>[c.sprite!,c.name] as const), ...settings.maps.filter(m=>m.background).map(m=>[m.background!,m.name] as const),
    ...styles.filter(style=>style.sprite).map(style=>[style.sprite,style.label] as const),
  ]).entries()].map(([src,label])=>({src,label})) : [];
  const update=(next:Settings)=>{setSettings(next);setDirty(true);setMessage("");setError("");};
  const edit=(setter:(v:Addition)=>void,v:Addition)=>{setter(v);setDirty(true);setMessage("");setError("");};
  const additions=[newPlayer,newEntity,newBoss,newMap];
  const incomplete = additions.some(v => !!v.name.trim() !== !!(v.sprite || v.file)) || !!settings?.bosses.some(b => !settings.bossSprites[b.id]);
  function select(next:Tab){setTab(next);window.history.pushState(null,"",`/admin/theme/appearances?tab=${next}`);}
  async function save(){
    if(!settings||busy||incomplete)return;
    setBusy(true);setError("");setMessage("");
    try {
      const uploads: File[] = [];
      const imageChoice = (item: Addition, field: "sprite" | "background") => item.file
        ? { uploadIndex: uploads.push(item.file) - 1 }
        : { [field]: item.sprite };
      const assignment = {
        action:"assign",revision:settings.revision,characterSprites:Object.fromEntries(settings.characters.map(c=>[c.id,c.sprite])),adminSprite:settings.adminSprite,
        bossSprites:Object.fromEntries(styles.map(s=>[s.id,settings.bossSprites[s.id]||null])),mapBackgrounds:Object.fromEntries(settings.maps.map(m=>[m.id,m.background])),
        newAppearances: [
          ...(newPlayer.name.trim() ? [{ name: newPlayer.name, appearanceFor: "player", ...imageChoice(newPlayer, "sprite") }] : []),
          ...(newEntity.name.trim() ? [{ name: newEntity.name, appearanceFor: "entity", ...imageChoice(newEntity, "sprite") }] : []),
        ],
        newBosses: newBoss.name.trim() ? [{ name: newBoss.name, ...imageChoice(newBoss, "sprite") }] : [],
        newMaps: newMap.name.trim() ? [{ name: newMap.name, gridScale: newMap.gridScale, ...imageChoice(newMap, "background") }] : [],
      };
      const payload = JSON.stringify(assignment);
      const form = new FormData();
      form.set("assignment", payload);
      uploads.forEach(file => form.append("files", file));
      const r = await fetch("/api/admin/theme-media", {
        method: "POST",
        ...(uploads.length ? { body: form } : { body: payload, headers: { "Content-Type": "application/json" } }),
      });
      const d=await r.json() as Settings&{error?:string};if(!r.ok)throw Error(d.error||"Appearances could not be saved.");
      setSettings(d);setNewPlayer(blank);setNewEntity(blank);setNewBoss(blank);setNewMap(blank);setDirty(false);
      setMessage("Appearances and locations saved. Reload the game to use them.");
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  }
  function imagePicker(label: string, value: string | null, onChange: (src: string | null) => void, fallback: string) {
    return <ImagePicker label={label} value={value} onChange={onChange} fallback={fallback} options={options} disabled={busy} />;
  }
  function addForm(title: string, value: Addition, setter: (v: Addition) => void, disabled = false) {
    return <fieldset className="theme-media-new" disabled={busy || disabled}>
      <legend>{title}</legend>
      {setter === setNewMap && <GridSize value={value.gridScale ?? 1} onChange={gridScale => edit(setter, { ...value, gridScale })} />}
      <label>Name<input maxLength={80} value={value.name} onChange={e => edit(setter, { ...value, name: e.target.value })} /></label>
      <ImagePicker label="Image" value={value.sprite} options={options} fallback={value.file ? "New upload selected" : "Choose an image"}
        disabled={busy || disabled} onChange={src => edit(setter, { ...value, sprite: src || "", file: null })}
        onUpload={file => {
          if (!/\.(png|jpe?g|webp|gif)$/i.test(file.name) || file.size < 16 || file.size > IMAGE_FILE_LIMIT) {
            setError(`Choose a PNG, JPEG, WebP, or GIF image up to ${IMAGE_FILE_LIMIT / 1048576} MB.`);
            setMessage("");
            return;
          }
          edit(setter, { ...value, sprite: "", file });
        }} />
      {value.file && <div className="theme-media-upload-preview">
        <UploadPreview file={value.file} />
        <span>{value.file.name}</span>
        <button type="button" className="text-button" onClick={() => edit(setter, { ...value, file: null })}>Remove file</button>
      </div>}
      {value.sprite && <img className="new-appearance-preview" src={value.sprite} alt="New image preview" />}
      {disabled && <p>This catalog has reached its limit.</p>}
    </fieldset>;
  }
  function characterRows(role:"player"|"entity"){return settings && <div className="theme-media-assignments">{settings.characters.filter(c=>role==="player"?c.appearanceFor!=="entity":c.appearanceFor!=="player").map(c=><div className="theme-media-assignment" key={c.id}><Portrait hero={c}/><div><strong>{c.name}</strong><small>{c.appearanceFor==="both"?"Players and non-playable entities":role==="player"?"Player":"Non-playable entity"}</small></div>{imagePicker(`Image for ${c.name}`,c.sprite,src=>update({...settings,characters:settings.characters.map(item=>item.id===c.id?{...item,sprite:src}:item)}),"Use fallback sprite")}</div>)}</div>;}
  return <section aria-label="Appearance assignments">
    <p className="admin-page-description">Add player, non-playable, and boss appearances or new maps. Choose a theme image or upload one when you name the item.</p>
    {error&&<p className="error" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
    {!settings?!error&&<p>Loading appearances…</p>:<div className="theme-media-page">
      <div className="theme-media-tabs" role="tablist" aria-label="Appearance categories" onKeyDown={e=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;e.preventDefault();const i=tabs.findIndex(t=>t.id===tab),next=e.key==="Home"?tabs[0]:e.key==="End"?tabs.at(-1)!:tabs[(i+(e.key==="ArrowRight"?1:tabs.length-1))%tabs.length];select(next.id);e.currentTarget.querySelector<HTMLButtonElement>(`#appearance-tab-${next.id}`)?.focus();}}>
        {tabs.map(t=><button type="button" role="tab" id={`appearance-tab-${t.id}`} key={t.id} aria-controls={`appearance-panel-${t.id}`} aria-selected={tab===t.id} tabIndex={tab===t.id?0:-1} onClick={()=>select(t.id)}>{t.label}</button>)}
      </div>
      <section id="appearance-panel-players" role="tabpanel" aria-labelledby="appearance-tab-players" hidden={tab!=="players"} className="admin-editor theme-media-section"><div id="selectable-characters"><h2>Players</h2><p>Selectable appearances for student accounts.</p>{characterRows("player")}{addForm("Add a player appearance",newPlayer,setNewPlayer,settings.characters.length>=MAX_THEME_CHARACTERS)}</div></section>
      <section id="appearance-panel-entities" role="tabpanel" aria-labelledby="appearance-tab-entities" hidden={tab!=="entities"} className="admin-editor theme-media-section"><h2>Non-playable</h2><p>Appearances for characters placed on maps. Place them and edit their dialogue in <a href="/admin/theme/maps?tab=entities">Maps &amp; transport</a>.</p>{characterRows("entity")}{addForm("Add a non-playable appearance",newEntity,setNewEntity,settings.characters.length>=MAX_THEME_CHARACTERS)}</section>
      <section id="appearance-panel-admins" role="tabpanel" aria-labelledby="appearance-tab-admins" hidden={tab!=="admins"} className="admin-editor theme-media-section"><h2>Admins</h2><p>This reserved appearance identifies administrator accounts in the game.</p><div className="theme-media-assignment theme-media-admin-avatar"><AdminAvatarPreview sprite={settings.adminSprite}/><div><strong>Administrator</strong><small>Administrator accounts only</small></div>{imagePicker("Image for administrator",settings.adminSprite,src=>update({...settings,adminSprite:src}),"Use default administrator")}</div></section>
      <section id="appearance-panel-bosses" role="tabpanel" aria-labelledby="appearance-tab-bosses" hidden={tab!=="bosses"} className="admin-editor theme-media-section"><h2>Bosses</h2><p>Choose these appearances when editing a boss challenge. Each can use a 1 × 1, 2 × 2 or 3 × 3 allocation.</p><div className="theme-media-assignments">{styles.map(style=><div className="theme-media-assignment" key={style.id}><img src={style.sprite || BOSS_STYLES[0].sprite} alt=""/><strong>{style.label}</strong>{imagePicker(`Image for ${style.label}`,settings.bossSprites[style.id]||null,src=>update({...settings,bossSprites:{...settings.bossSprites,[style.id]:src||""}}),BOSS_STYLES.some(s=>s.id===style.id)?"Built-in artwork":"Choose an image")}</div>)}</div>{addForm("Add a boss appearance",newBoss,setNewBoss,settings.bosses.length>=MAX_THEME_BOSSES)}</section>
      <section id="appearance-panel-maps" role="tabpanel" aria-labelledby="appearance-tab-maps" hidden={tab!=="maps"} className="admin-editor theme-media-section"><div id="map-artwork"><h2>Map artwork</h2><p>Assign backgrounds or add new locations. Choose a grid size when creating a location or resize it in the map editor.</p><div className="theme-media-assignments">{settings.maps.map(m=><div className="theme-media-assignment" key={m.id}>{m.background&&<img src={m.background} alt=""/>}<strong>{m.name}</strong>{imagePicker(`Background for ${m.name}`,m.background,src=>update({...settings,maps:settings.maps.map(item=>item.id===m.id?{...item,background:src}:item)}),"No background image")}<a className="text-button" href={`/admin/theme/maps?map=${encodeURIComponent(m.id)}`}>Edit ground, spawn &amp; transport</a>{Object.hasOwn(m,"originalBackground")&&<button type="button" className="text-button" disabled={busy} onClick={()=>update({...settings,maps:settings.maps.map(item=>item.id===m.id?{...item,background:item.originalBackground??null}:item)})}>Reset original artwork</button>}</div>)}</div>
        <p>New locations start with a center spawn and walkable ground. After saving, edit their ground and spawn, then add a transport from another map to connect them.</p>{addForm("Add a map location",newMap,setNewMap,settings.maps.length>=MAX_THEME_MAPS)}</div></section>
      <div className="appearance-save"><button className="primary" type="button" disabled={busy||!dirty||incomplete} onClick={()=>void save()}>{busy ? "Saving…" : additions.some(v => v.file) ? "Upload & save" : "Save appearances"}</button>{dirty&&<small>Changes in every tab are saved together.</small>}</div>
      {incomplete&&<p role="status">Finish each new name and image, and choose an image for every custom boss, before saving.</p>}
    </div>}
  </section>;
}
export default function AppearancesAdmin(){
  const [dirty,setDirty]=useState(false);
  useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[dirty]);
  return <main className="admin-studio"><AdminHeader active="theme"/><section className="admin-workspace"><ThemeNav active="appearances"/><h1>Appearances</h1>{dirty&&<p className="save-note" role="status">Save your appearance changes before leaving this page.</p>}<AppearancesPanel onDirtyChange={setDirty}/></section></main>;
}
