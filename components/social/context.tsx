"use client";

// Social Media app: what every tab shares: the brands, the selected brand, its accounts and groups, and the two dialogs (connect, new post).
// The selected brand is remembered in this browser; it is read after mount so the first render is the same on the server and the client.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AccountGroup, Brand, SocialPost } from "@/lib/social/shared";
import { api, type PublicAccount } from "./api";
import { ConnectDialog } from "./connect-dialog";
import { Composer, type Prefill } from "./composer";
import { SetupWizard } from "./wizard";

interface Ctx {
  loading: boolean;
  error: string;
  brands: Brand[];
  brand: Brand | null;
  selectBrand: (id: string) => void;
  addBrand: (name: string) => Promise<string | null>;
  accounts: PublicAccount[];
  groups: AccountGroup[];
  reload: () => Promise<void>;
  openConnect: () => void;
  openComposer: (post?: SocialPost | null, prefill?: Prefill) => void;
  openWizard: () => void;
  /** Bumped after a post changes, so the planner reloads. */
  postsVersion: number;
}

const SocialContext = createContext<Ctx | null>(null);
export const useSocial = (): Ctx => {
  const c = useContext(SocialContext);
  if (!c) throw new Error("useSocial outside SocialProvider");
  return c;
};

const KEY = "cluvex.social.brand";

export function SocialProvider({ children }: { children: React.ReactNode }) {
  const [brands, setBrands] = useState<Brand[]>([]);
  const [brandId, setBrandId] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<PublicAccount[]>([]);
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [connectOpen, setConnectOpen] = useState(false);
  const [composer, setComposer] = useState<{ open: boolean; post: SocialPost | null; prefill?: Prefill }>({ open: false, post: null });
  const [wizard, setWizard] = useState(false);
  const [wizardSkipped, setWizardSkipped] = useState(false);
  const [postsVersion, setPostsVersion] = useState(0);

  const loadBrands = useCallback(async () => {
    const r = await api.brands();
    if (!r.ok) { setError(r.error); setLoading(false); return; }
    setBrands(r.data.brands);
    let saved: string | null = null;
    try { saved = window.localStorage.getItem(KEY); } catch { /* private window: the first brand it is */ }
    setBrandId((cur) => cur && r.data.brands.some((b) => b.id === cur) ? cur : saved && r.data.brands.some((b) => b.id === saved) ? saved : r.data.brands[0]?.id ?? null);
  }, []);

  useEffect(() => { void loadBrands(); }, [loadBrands]);

  const reload = useCallback(async () => {
    if (!brandId) return;
    const [a, g] = await Promise.all([api.accounts(brandId), api.groups(brandId)]);
    if (a.ok) setAccounts(a.data.accounts); else setError(a.error);
    if (g.ok) setGroups(g.data.groups);
    setLoading(false);
  }, [brandId]);

  useEffect(() => { void reload(); }, [reload]);

  const selectBrand = useCallback((id: string) => {
    setBrandId(id);
    try { window.localStorage.setItem(KEY, id); } catch { /* not remembered */ }
  }, []);

  const addBrand = useCallback(async (name: string) => {
    const r = await api.createBrand({ name });
    if (!r.ok) return r.error;
    await loadBrands();
    selectBrand(r.data.brand.id);
    return null;
  }, [loadBrands, selectBrand]);

  const value = useMemo<Ctx>(() => ({
    loading, error, brands, brand: brands.find((b) => b.id === brandId) ?? null, selectBrand, addBrand, accounts, groups, reload, postsVersion,
    openConnect: () => setConnectOpen(true),
    openComposer: (post, prefill) => setComposer({ open: true, post: post ?? null, prefill }),
    openWizard: () => setWizard(true),
  }), [loading, error, brands, brandId, selectBrand, addBrand, accounts, groups, reload, postsVersion]);

  const brandNow = value.brand;
  return (
    <SocialContext.Provider value={value}>
      {children}
      {connectOpen ? <ConnectDialog onClose={() => setConnectOpen(false)} /> : null}
      {(wizard || (!!brandNow && brandNow.setupDone !== true && !wizardSkipped && !loading)) && brandNow ? <SetupWizard onClose={() => { setWizard(false); setWizardSkipped(true); void loadBrands(); }} /> : null}
      {composer.open ? <Composer post={composer.post} prefill={composer.prefill} onClose={() => setComposer({ open: false, post: null })} onSaved={() => setPostsVersion((v) => v + 1)} /> : null}
    </SocialContext.Provider>
  );
}
