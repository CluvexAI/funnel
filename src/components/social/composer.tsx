"use client";

// Social Media app: the "New Social Post" screen (full screen, with a live preview). Left: who to post to, the caption (one for all, or "Customize for each channel"), the toolbar, a follow-up comment,
// advanced options and each platform's rules. Right: a preview of the post as each channel will show it. Bottom: Save for later, and Post (now, scheduled, queued or for approval).

import { useEffect, useMemo, useState } from "react";
import type { PostTemplate } from "@/lib/social/content";
import type { SocialCategory } from "@/lib/social/more";
import { LIMITS, POST_TYPES, captionFor, platformInfo, type PlatformKey, type PostType, type SocialPost } from "@/lib/social/shared";
import { api, type PublicAccount } from "./api";
import { useSocial } from "./context";
import { PlatformDot, card, input, label, muted } from "./ui";
import { promptDialog } from "@/components/ui/dialogs";

export interface Prefill { caption?: string; link?: string; type?: PostType }

const TYPE_LABEL: Record<PostType, string> = { native: "Native post", reel: "Reel", story: "Story", carousel: "Carousel", short: "Short", imported: "Imported" };
const EMOJI = ["😀", "😍", "🎉", "🙏", "🔥", "✨", "❤️", "👍", "🚀", "💡", "📣", "🛍️", "🌟", "😊", "🥳", "💪", "📍", "⭐", "✅", "🎁"];

const toLocal = (t: number | null): string => (t === null ? "" : new Date(t - new Date(t).getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
const fromLocal = (v: string): number | null => (v ? new Date(v).getTime() : null);

function Avatars({ accounts, max = 8 }: { accounts: PublicAccount[]; max?: number }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center" }}>
      {accounts.slice(0, max).map((a, i) => <span key={a.id} style={{ marginLeft: i ? -8 : 0, border: "2px solid var(--bg-panel)", borderRadius: "50%", display: "inline-flex" }}><PlatformDot platform={a.platform} size={26} /></span>)}
      {accounts.length > max ? <span style={{ marginLeft: 6, fontSize: "0.78rem", color: "var(--text-muted)" }}>+{accounts.length - max}</span> : null}
    </span>
  );
}

function Preview({ account, text, media, when }: { account: PublicAccount; text: string; media: string[]; when: number | null }) {
  const info = platformInfo(account.platform);
  const image = media.find((u) => /^https?:\/\//i.test(u) && !/\.(mp4|mov|m4v|webm)(\?|#|$)/i.test(u));
  const actions = account.platform === "instagram" ? ["♡", "💬", "➤"] : account.platform === "facebook" ? ["👍 Like", "💬 Comment", "↗ Share"] : ["♡ Like", "💬 Reply", "↗ Share"];
  return (
    <article style={{ ...card, padding: "0.8rem 0.9rem", background: "var(--bg-hover, rgba(127,127,127,.06))" }} aria-label={`Preview for ${account.name}`}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <PlatformDot platform={account.platform} size={34} />
        <div style={{ lineHeight: 1.25, flex: 1, minWidth: 0 }}>
          <b style={{ fontSize: "0.86rem" }}>{account.name}</b>
          <div style={{ ...muted, fontSize: "0.68rem", letterSpacing: "0.04em" }}>{when ? new Date(when).toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).toUpperCase() : "JUST NOW"} · {info?.label}</div>
        </div>
      </div>
      <div style={{ margin: "10px 0", fontSize: "0.9rem", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{text ? text.slice(0, 600) : <span style={muted}>Your caption appears here.</span>}</div>
      {image ? <img src={image} alt="" style={{ width: "100%", maxHeight: 260, objectFit: "cover", borderRadius: 10 }} /> : (
        <div style={{ ...muted, textAlign: "center", border: "1px dashed var(--border)", borderRadius: 10, padding: "1.6rem 1rem", fontSize: "0.8rem" }}>Make your post stand out with photos or a video or a GIF</div>
      )}
      <div style={{ display: "flex", justifyContent: "space-around", marginTop: 10, paddingTop: 8, borderTop: "1px solid var(--border)", ...muted, fontSize: "0.8rem" }}>{actions.map((x) => <span key={x}>{x}</span>)}</div>
    </article>
  );
}

export function Composer({ post, prefill, onClose, onSaved }: { post: SocialPost | null; prefill?: Prefill; onClose: () => void; onSaved: () => void }) {
  const { brand, accounts, groups } = useSocial();
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [categories, setCategories] = useState<SocialCategory[]>([]);
  const [caption, setCaption] = useState(post?.caption ?? prefill?.caption ?? "");
  const [variants, setVariants] = useState<Partial<Record<PlatformKey, string>>>(post?.variants ?? {});
  const [custom, setCustom] = useState(Object.keys(post?.variants ?? {}).length > 0);
  const [tab, setTab] = useState<"all" | PlatformKey>("all");
  const [link, setLink] = useState(post?.link ?? prefill?.link ?? "");
  const [media, setMedia] = useState((post?.mediaUrls ?? []).join("\n"));
  const [showMedia, setShowMedia] = useState((post?.mediaUrls ?? []).length > 0);
  const [type, setType] = useState<PostType>(post?.type ?? prefill?.type ?? "native");
  const [ids, setIds] = useState<string[]>(post?.accountIds ?? []);
  const [showPicker, setShowPicker] = useState(true);
  const [search, setSearch] = useState("");
  const [firstComment, setFirstComment] = useState(post?.firstComment ?? "");
  const [when, setWhen] = useState(toLocal(post?.scheduledAt ?? null));
  const [categoryId, setCategoryId] = useState(post?.categoryId ?? "");
  const [advanced, setAdvanced] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [menu, setMenu] = useState(false);
  const [previewTab, setPreviewTab] = useState<"all" | PlatformKey>("all");
  const [busy, setBusy] = useState(false);
  const [ai, setAi] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  useEffect(() => {
    if (!brand) return;
    void api.templates(brand.id).then((r) => { if (r.ok) setTemplates(r.data.templates); });
    void api.categories(brand.id).then((r) => { if (r.ok) setCategories(r.data.categories); });
  }, [brand]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const live = accounts.filter((a) => a.status === "connected");
  const chosen = ids.map((id) => accounts.find((a) => a.id === id)).filter((a): a is PublicAccount => !!a);
  const platformsChosen = useMemo(() => [...new Set(chosen.map((a) => a.platform))], [chosen]);
  const editing: "all" | PlatformKey = custom && tab !== "all" && platformsChosen.includes(tab) ? tab : "all";
  const text = editing === "all" ? caption : variants[editing] ?? "";
  const limit = editing === "all"
    ? Math.min(LIMITS.caption, ...chosen.filter((a) => !(custom && variants[a.platform])).map((a) => platformInfo(a.platform)?.maxCaption ?? LIMITS.caption))
    : platformInfo(editing)?.maxCaption ?? LIMITS.caption;
  const over = text.length > limit;
  const mediaList = media.split(/\s*\n\s*/).map((s) => s.trim()).filter(Boolean);
  const toggle = (id: string) => setIds((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const setText = (v: string) => (editing === "all" ? setCaption(v) : setVariants((m) => ({ ...m, [editing]: v })));
  const add = (s: string) => setText(text + s);
  const shown = live.filter((a) => `${a.name} ${a.handle}`.toLowerCase().includes(search.trim().toLowerCase()));
  const scheduledAt = fromLocal(when);

  const draft = () => ({
    caption, link, mediaUrls: mediaList, type, accountIds: ids, scheduledAt,
    variants: custom ? Object.fromEntries(Object.entries(variants).filter(([k, v]) => v && platformsChosen.includes(k as PlatformKey))) : {}, firstComment,
  });

  const run = async (how: "draft" | "schedule" | "now" | "approval") => {
    if (!brand) return;
    setError(""); setMenu(false);
    if (categoryId && how !== "draft" && !ids.length) { setError("Choose at least one account to add the post to a category queue."); return; }
    if (how === "schedule" && !categoryId && (!ids.length || !when)) { setError("Choose at least one account and a date and time to schedule."); return; }
    if (how === "now" && !ids.length) { setError("Choose at least one account to publish to."); return; }
    setBusy(true);
    const d = draft();
    // Saved first (as a draft or an edit), then asked to schedule or publish, so a refusal never loses what was typed.
    const savedPost = post
      ? await api.updatePost(brand.id, post.id, d)
      : await api.createPost(brand.id, { ...d, scheduledAt: how === "draft" ? null : d.scheduledAt, submit: how === "approval" });
    if (!savedPost.ok) { setBusy(false); setError(savedPost.error); return; }
    const id = savedPost.data.post.id;
    let step = { ok: true as boolean, error: "" };
    const ask = async (fn: () => ReturnType<typeof api.act>) => { const r = await fn(); step = r.ok ? { ok: true, error: "" } : { ok: false, error: r.error }; };
    if (how === "schedule" && categoryId) await ask(() => api.queuePost(brand.id, id, categoryId)); // the next free slot of the category
    else if (how === "schedule") await ask(() => api.act(brand.id, id, "schedule", { scheduledAt: d.scheduledAt ?? undefined }));
    else if (how === "now") await ask(() => api.act(brand.id, id, "publish-now"));
    setBusy(false);
    onSaved();
    if (!step.ok) { setError(`Saved as a draft, but: ${step.error}`); return; }
    onClose();
  };

  const saveTemplate = async () => {
    if (!brand) return;
    const name = (await promptDialog("Name this template"));
    if (!name) return;
    const r = await api.saveTemplate(brand.id, { name, caption, link, type });
    setError(r.ok ? "" : r.error); setSaved(r.ok ? `Saved as template "${name}".` : "");
  };

  const askAi = async () => {
    if (!brand) return;
    setAi(true); setError("");
    const r = await api.writeCaption(brand.id, text, platformsChosen);
    setAi(false);
    if (!r.ok) { setError(r.error); return; }
    setText(r.data.caption);
  };

  const mainLabel = categoryId ? "Add to queue" : when ? "Schedule" : "Post now";
  const mainHow: "schedule" | "now" = categoryId || when ? "schedule" : "now";
  const previewAccounts = previewTab === "all" ? chosen : chosen.filter((a) => a.platform === previewTab);
  const tools: { icon: string; title: string; on: () => void }[] = [
    { icon: "😊", title: "Emoji", on: () => setEmoji((v) => !v) },
    { icon: "🖼", title: "Add photos or videos", on: () => setShowMedia((v) => !v) },
    { icon: "#", title: "Hashtag", on: () => add(text.endsWith(" ") || text === "" ? "#" : " #") },
    { icon: "🔗", title: "Link", on: () => setAdvanced(true) },
  ];

  return (
    <div role="dialog" aria-modal="true" aria-label="New social post" style={{ position: "fixed", inset: 0, zIndex: 80, background: "var(--bg, #0b0b0f)", display: "grid", gridTemplateRows: "auto 1fr auto" }}>
      <header style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", padding: "10px 16px", borderBottom: "1px solid var(--border)", background: "var(--bg-panel)" }}>
        <button type="button" className="btn-secondary" aria-label="Back" onClick={onClose} style={{ justifySelf: "start", padding: "4px 12px" }}>‹ Back</button>
        <b style={{ fontSize: "1rem" }}>{post ? "Edit Social Post" : "New Social Post"}</b>
        <span />
      </header>

      <div style={{ overflowY: "auto", padding: "16px" }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 460px), 1fr))", gap: 16, alignItems: "start" }}>
          {/* ── left: the post */}
          <div style={{ ...card, padding: "1rem 1.1rem", display: "grid", gap: 14 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={label}>Post to</span>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.84rem" }}>
                  <input type="checkbox" role="switch" checked={custom} onChange={(e) => { setCustom(e.target.checked); setTab("all"); }} />Customize for each channel
                </label>
              </div>
              <button type="button" onClick={() => setShowPicker((v) => !v)} aria-expanded={showPicker} style={{ ...input, display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer", textAlign: "left" }}>
                {chosen.length ? <Avatars accounts={chosen} /> : <span style={muted}>Choose accounts</span>}
                <span aria-hidden>{showPicker ? "▴" : "▾"}</span>
              </button>
              {chosen.length ? <button type="button" onClick={() => setIds([])} style={{ background: "none", border: "none", color: "var(--accent)", fontSize: "0.76rem", cursor: "pointer", padding: "4px 0" }}>Clear all</button> : null}
              {showPicker ? (
                live.length === 0 ? <p style={muted}>No account is connected yet. Close this and press <b>Socials</b> to connect one.</p> : (
                  <div style={{ marginTop: 6, display: "grid", gap: 8 }}>
                    {live.length > 6 ? <input aria-label="Search accounts" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search accounts" style={input} /> : null}
                    {groups.length ? <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{groups.map((g) => <button key={g.id} type="button" className="btn-secondary" style={{ padding: "3px 10px", fontSize: "0.76rem" }} onClick={() => setIds([...new Set([...ids, ...g.accountIds.filter((x) => live.some((a) => a.id === x))])])}>＋ {g.name}</button>)}</div> : null}
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {shown.map((a) => {
                        const on = ids.includes(a.id);
                        const cannot = a.mode !== "sandbox" && !platformInfo(a.platform)?.publish;
                        return (
                          <button key={a.id} type="button" aria-pressed={on} disabled={cannot} title={cannot ? `Posting to ${platformInfo(a.platform)?.label} is not available yet` : undefined} onClick={() => toggle(a.id)}
                            style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 12px 5px 6px", borderRadius: 999, cursor: cannot ? "not-allowed" : "pointer", fontSize: "0.82rem", border: `1px solid ${on ? "var(--accent)" : "var(--border)"}`, background: on ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)", opacity: cannot ? 0.5 : 1 }}>
                            <PlatformDot platform={a.platform} size={22} />{a.name}
                          </button>
                        );
                      })}
                      {live.length > 1 ? <button type="button" className="btn-secondary" style={{ padding: "3px 10px", fontSize: "0.76rem" }} onClick={() => setIds(live.filter((a) => a.mode === "sandbox" || platformInfo(a.platform)?.publish).map((a) => a.id))}>Select all</button> : null}
                    </div>
                  </div>
                )
              ) : null}
            </div>

            <div>
              {templates.length ? (
                <div style={{ marginBottom: 8 }}>
                  <label htmlFor="sm-tpl" style={label}>Start from a template</label>
                  <select id="sm-tpl" value="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) { setCaption(t.caption); setLink(t.link); setType(t.type); } }} style={{ ...input, maxWidth: 320 }}>
                    <option value="">Choose…</option>
                    {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
              ) : null}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <label htmlFor="sm-caption" style={label}>Type content</label>
                <span style={{ ...muted, fontSize: "0.74rem", color: over ? "#EF4444" : "var(--text-muted)" }}>Char limit: {chosen.length ? limit : "—"}</span>
              </div>
              {custom && platformsChosen.length ? (
                <div role="tablist" aria-label="Channel" style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
                  {(["all", ...platformsChosen] as const).map((t) => (
                    <button key={t} type="button" role="tab" aria-selected={editing === t} onClick={() => setTab(t)} style={{ padding: "3px 12px", borderRadius: 999, cursor: "pointer", fontSize: "0.78rem", border: `1px solid ${editing === t ? "var(--accent)" : "var(--border)"}`, background: editing === t ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)" }}>
                      {t === "all" ? "Everywhere else" : platformInfo(t)?.label}{t !== "all" && variants[t] ? " ✎" : ""}
                    </button>
                  ))}
                </div>
              ) : null}
              <textarea id="sm-caption" value={text} onChange={(e) => setText(e.target.value)} rows={7} placeholder={editing === "all" ? "Write your post…" : `Write the ${platformInfo(editing)?.label} version…`} style={{ ...input, resize: "vertical" }} />
              <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", marginTop: 6 }}>
                <button type="button" className="btn-primary" disabled={ai} onClick={() => void askAi()} title="Write a caption from the words you typed" style={{ padding: "4px 14px", fontSize: "0.8rem" }}>{ai ? "Writing…" : "✦ AI"}</button>
                {tools.map((t) => <button key={t.title} type="button" className="btn-secondary" aria-label={t.title} title={t.title} onClick={t.on} style={{ padding: "3px 10px", fontSize: "0.9rem" }}>{t.icon}</button>)}
                <span style={{ ...muted, fontSize: "0.76rem", marginLeft: "auto", color: over ? "#EF4444" : "var(--text-muted)" }}>{text.length} / {chosen.length ? limit : "—"}{over ? " (too long)" : ""}</span>
              </div>
              {emoji ? <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6, padding: 6, border: "1px solid var(--border)", borderRadius: 10 }}>{EMOJI.map((e) => <button key={e} type="button" onClick={() => add(e)} style={{ background: "none", border: "none", fontSize: "1.2rem", cursor: "pointer" }}>{e}</button>)}</div> : null}
              {showMedia ? (
                <div style={{ marginTop: 8 }}>
                  <label htmlFor="sm-media" style={label}>Photos and videos: web addresses, one per line</label>
                  <textarea id="sm-media" value={media} onChange={(e) => setMedia(e.target.value)} rows={2} placeholder="https://example.com/photo.jpg" style={{ ...input, resize: "vertical" }} />
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="sm-first" style={{ ...label, textTransform: "none", letterSpacing: 0, fontSize: "0.84rem" }}>Follow up comment</label>
              <textarea id="sm-first" value={firstComment} maxLength={500} rows={2} onChange={(e) => setFirstComment(e.target.value)} placeholder="Your first comment…" style={{ ...input, resize: "vertical" }} />
              <div style={{ ...muted, fontSize: "0.74rem", display: "flex", justifyContent: "space-between" }}><span>Added under the post on Facebook, Instagram and Bluesky.</span><span>Char limit: 500</span></div>
            </div>

            {chosen.length ? <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.84rem" }}><span style={muted}>Posted on:</span><Avatars accounts={chosen} max={5} /></div> : null}

            <div>
              <button type="button" onClick={() => setAdvanced((v) => !v)} aria-expanded={advanced} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-primary)", fontSize: "0.86rem", padding: 0 }}>Advanced options {advanced ? "▴" : "›"}</button>
              {advanced ? (
                <div style={{ display: "grid", gap: 12, marginTop: 10 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                    <div><label htmlFor="sm-link" style={label}>Link (optional)</label><input id="sm-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" style={input} /></div>
                    <div><label htmlFor="sm-type" style={label}>Type</label><select id="sm-type" value={type} onChange={(e) => setType(e.target.value as PostType)} style={input}>{POST_TYPES.filter((t) => t !== "imported").map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}</select></div>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
                    <div><label htmlFor="sm-when" style={label}>Date and time</label><input id="sm-when" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} style={input} /><div style={{ ...muted, fontSize: "0.74rem" }}>In your browser&apos;s time zone.</div></div>
                    {categories.length ? (
                      <div><label htmlFor="sm-cat" style={label}>Category queue (optional)</label>
                        <select id="sm-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} style={input}><option value="">No category: use the date</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                        {categoryId ? <div style={{ ...muted, fontSize: "0.74rem" }}>Takes the next free slot of this category.</div> : null}
                      </div>
                    ) : null}
                  </div>
                  <div><button type="button" className="btn-secondary" disabled={!caption.trim()} onClick={() => void saveTemplate()} style={{ padding: "3px 12px", fontSize: "0.8rem" }}>Save as template</button></div>
                </div>
              ) : null}
            </div>

            {platformsChosen.map((p) => {
              const info = platformInfo(p)!;
              return (
                <details key={p} style={{ borderTop: "1px solid var(--border)", paddingTop: 8 }}>
                  <summary style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 8, fontSize: "0.86rem" }}><PlatformDot platform={p} size={20} /> {info.label} options</summary>
                  <ul style={{ ...muted, fontSize: "0.8rem", margin: "8px 0 0", paddingLeft: "1.2rem", display: "grid", gap: 2 }}>
                    <li>Up to {info.maxCaption.toLocaleString()} characters.</li>
                    {info.needsMedia ? <li>Needs a photo or a video.</li> : null}
                    {!info.publish ? <li>Posting is not available yet for this platform.</li> : null}
                    {["facebook", "instagram", "bluesky"].includes(p) ? <li>Follow up comment is added after posting.</li> : <li>No follow up comment on this platform.</li>}
                  </ul>
                </details>
              );
            })}

            {error ? <p role="alert" style={{ color: "#EF4444", fontSize: "0.86rem", margin: 0 }}>{error}</p> : null}
            {saved ? <p style={{ ...muted, color: "#22C55E", margin: 0 }} aria-live="polite">{saved}</p> : null}
          </div>

          {/* ── right: the preview */}
          <aside style={{ ...card, padding: "1rem 1.1rem", display: "grid", gap: 10, alignContent: "start" }} aria-label="Post preview">
            <b style={{ fontSize: "0.95rem" }}>Post Preview</b>
            <div role="tablist" aria-label="Preview channel" style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["all", ...platformsChosen] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={previewTab === t} onClick={() => setPreviewTab(t)} style={{ padding: "3px 12px", borderRadius: 999, cursor: "pointer", fontSize: "0.78rem", border: `1px solid ${previewTab === t ? "var(--accent)" : "var(--border)"}`, background: previewTab === t ? "color-mix(in srgb, var(--accent) 16%, transparent)" : "transparent", color: "var(--text-primary)" }}>
                  {t === "all" ? "All" : platformInfo(t)?.label}
                </button>
              ))}
            </div>
            {previewAccounts.length === 0 ? <p style={muted}>Choose an account to see how the post will look.</p> : previewAccounts.map((a) => (
              <Preview key={a.id} account={a} text={captionFor({ caption, variants: custom ? variants : undefined }, a.platform) + (link ? `\n\n${link}` : "")} media={mediaList} when={scheduledAt} />
            ))}
          </aside>
        </div>
      </div>

      <footer style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "10px 16px", borderTop: "1px solid var(--border)", background: "var(--bg-panel)", position: "relative" }}>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void run("draft")}>Save for later</button>
        <div style={{ position: "relative", display: "flex" }}>
          <button type="button" className="btn-primary" disabled={busy || over} onClick={() => void run(mainHow)} style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }}>{busy ? "Saving…" : mainLabel}</button>
          <button type="button" className="btn-primary" aria-label="More ways to post" aria-expanded={menu} disabled={busy} onClick={() => setMenu((v) => !v)} style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeft: "1px solid rgba(255,255,255,.3)", padding: "0 10px" }}>▾</button>
          {menu ? (
            <div role="menu" style={{ position: "absolute", right: 0, bottom: "calc(100% + 6px)", ...card, padding: 4, minWidth: 190, display: "grid", zIndex: 5 }}>
              {([["Post now", "now"], ["Schedule", "schedule"], ["Ask for approval", "approval"]] as const).map(([t, how]) => (
                <button key={t} type="button" role="menuitem" disabled={busy || over || (how === "approval" && !!post)} onClick={() => void run(how)} style={{ background: "none", border: "none", textAlign: "left", padding: "8px 12px", cursor: "pointer", color: "var(--text-primary)", fontSize: "0.86rem", borderRadius: 8 }}>{t}</button>
              ))}
            </div>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
