import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Building2,
  User as UserIcon,
  Users,
  Save,
  Trash2,
  Loader2,
  Sparkles,
  Key,
  EyeOff,
  Eye,
  Palette,
  Upload,
} from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useOrg } from "@/contexts/org-context";
import { useOrgRole } from "@/lib/use-org-role";
import { joinById } from "@/lib/relations";
import { supabase } from "@/integrations/supabase/client";
import { fmtDate } from "@/lib/format";
import { useQueryClient } from "@tanstack/react-query";
import { APP_NAME, BRANDING_LOGO_TYPES, isHexColor, normaliseBranding, pageTitle, validateLogoFile } from "@/lib/brand";
import { orgBrandingKey } from "@/lib/use-org-branding";

export const Route = createFileRoute("/_authenticated/settings")({
  head: () => ({ meta: [{ title: pageTitle("Settings") }] }),
  component: Settings,
});

type Tab = "workspace" | "branding" | "profile" | "team" | "ai";

const ROLES = ["owner", "admin", "accountant", "sales", "inventory", "viewer"] as const;
type Role = (typeof ROLES)[number];

interface Member {
  id: string;
  user_id: string;
  role: Role;
  created_at: string;
  profile: { full_name: string | null; avatar_url: string | null } | null;
}

function Settings() {
  const [tab, setTab] = useState<Tab>("workspace");

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto w-full">
      <div className="mb-8 animate-reveal">
        <h1 className="text-2xl font-bold tracking-tight mb-1">Settings</h1>
        <p className="text-muted-foreground">Workspace, profile, and team access</p>
      </div>

      <div className="flex gap-1 border-b border-border mb-8 overflow-x-auto">
        {(
          [
            { id: "workspace", label: "Workspace", icon: Building2 },
            { id: "branding", label: "Branding", icon: Palette },
            { id: "profile", label: "Profile", icon: UserIcon },
            { id: "team", label: "Team", icon: Users },
            { id: "ai", label: "AI", icon: Sparkles },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2.5 flex items-center gap-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.id
                ? "border-accent text-accent"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            <t.icon className="size-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {tab === "workspace" && <WorkspacePanel />}
      {tab === "branding" && <BrandingPanel />}
      {tab === "profile" && <ProfilePanel />}
      {tab === "team" && <TeamPanel />}
      {tab === "ai" && <AiPanel />}
    </div>
  );
}

/* ───── Workspace ───── */
function WorkspacePanel() {
  const { currentOrg, refresh } = useOrg();
  const { isAdmin } = useOrgRole();
  const [form, setForm] = useState({ name: "", country: "", currency: "", tax_regime: "" });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (currentOrg) {
      supabase
        .from("organizations")
        .select("name,country,currency,tax_regime")
        .eq("id", currentOrg.id)
        .single()
        .then(({ data }) => {
          if (data)
            setForm({
              name: data.name ?? "",
              country: data.country ?? "",
              currency: data.currency ?? "",
              tax_regime: data.tax_regime ?? "",
            });
        });
    }
  }, [currentOrg]);

  const save = async () => {
    if (!currentOrg || !isAdmin) return;
    setSaving(true);
    setMsg(null);
    const { error } = await supabase.from("organizations").update(form).eq("id", currentOrg.id);
    setSaving(false);
    if (error) setMsg(error.message);
    else {
      setMsg("Saved");
      refresh();
      setTimeout(() => setMsg(null), 2000);
    }
  };

  if (!currentOrg) return <Empty>No workspace selected.</Empty>;

  return (
    <Card
      title="Workspace details"
      subtitle={isAdmin ? "Visible across invoices, reports and emails" : "Read-only — only owners and admins can edit workspace details"}
    >
      <fieldset disabled={!isAdmin} className="grid grid-cols-1 md:grid-cols-2 gap-5 disabled:opacity-70">
        <Field label="Name">
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className={inputCls}
          />
        </Field>
        <Field label="Country (ISO)">
          <input
            value={form.country}
            onChange={(e) => setForm({ ...form, country: e.target.value.toUpperCase() })}
            maxLength={2}
            className={inputCls}
          />
        </Field>
        <Field label="Currency (ISO)">
          <input
            value={form.currency}
            onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
            maxLength={3}
            className={inputCls}
          />
        </Field>
        <Field label="Tax regime">
          <input
            value={form.tax_regime}
            onChange={(e) => setForm({ ...form, tax_regime: e.target.value })}
            placeholder="VAT, GST, Sales Tax…"
            className={inputCls}
          />
        </Field>
      </fieldset>
      <div className="flex items-center gap-3 mt-6">
        <button
          onClick={save}
          disabled={saving || !isAdmin}
          className="px-4 py-2 bg-accent text-accent-foreground rounded-md font-medium text-sm flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          Save changes
        </button>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </Card>
  );
}

/* ───── Branding (no-code, per workspace) ───── */
function BrandingPanel() {
  const { currentOrg } = useOrg();
  const { isAdmin } = useOrgRole();
  const qc = useQueryClient();
  const [form, setForm] = useState({ logo_url: "", brand_color: "", invoice_footer: "" });
  const [available, setAvailable] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!currentOrg) return;
    supabase
      .from("organizations")
      .select("logo_url,brand_color,invoice_footer")
      .eq("id", currentOrg.id)
      .single()
      .then(({ data, error }) => {
        // Column missing = branding migration not applied on this database yet.
        if (error) return setAvailable(false);
        setAvailable(true);
        setForm({
          logo_url: data?.logo_url ?? "",
          brand_color: data?.brand_color ?? "",
          invoice_footer: data?.invoice_footer ?? "",
        });
      });
  }, [currentOrg]);

  const upload = async (file: File) => {
    if (!currentOrg) return;
    const problem = validateLogoFile(file);
    if (problem) return setMsg(problem);
    setUploading(true);
    setMsg(null);
    const ext = file.name.split(".").pop()?.toLowerCase() || "png";
    const path = `${currentOrg.id}/logo-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { contentType: file.type, upsert: true });
    setUploading(false);
    if (error) return setMsg(error.message);
    const { data } = supabase.storage.from("branding").getPublicUrl(path);
    setForm((f) => ({ ...f, logo_url: data.publicUrl }));
    setMsg("Logo uploaded — click Save to apply it.");
  };

  const save = async () => {
    if (!currentOrg || !isAdmin) return;
    if (form.brand_color.trim() && !isHexColor(form.brand_color.trim())) {
      return setMsg("Brand colour must be a hex value like #2E5CF6.");
    }
    setSaving(true);
    setMsg(null);
    const { error } = await supabase
      .from("organizations")
      .update(normaliseBranding(form))
      .eq("id", currentOrg.id);
    setSaving(false);
    if (error) return setMsg(error.message);
    await qc.invalidateQueries({ queryKey: orgBrandingKey(currentOrg.id) });
    setMsg("Saved");
    setTimeout(() => setMsg(null), 2000);
  };

  if (!currentOrg) return <Empty>No workspace selected.</Empty>;
  if (!available)
    return (
      <Empty>
        Branding needs the <code>20261210000000_workspace_branding.sql</code> migration. Run{" "}
        <code>database/upgrade-1.0.7.sql</code> in the Supabase SQL Editor, then reload.
      </Empty>
    );

  const colorOk = !form.brand_color || isHexColor(form.brand_color);

  return (
    <div className="space-y-6">
      <Card
        title="Workspace branding"
        subtitle={
          isAdmin
            ? "Your logo, colour and footer appear in the sidebar and on printed / PDF invoices. No code needed."
            : "Read-only — only owners and admins can change branding"
        }
      >
        <fieldset disabled={!isAdmin} className="grid grid-cols-1 md:grid-cols-2 gap-5 disabled:opacity-70">
          <Field label="Logo">
            <div className="flex items-center gap-3">
              <div className="size-16 rounded-lg border border-border bg-white grid place-items-center overflow-hidden shrink-0">
                {form.logo_url ? (
                  <img src={form.logo_url} alt="Workspace logo" className="max-h-full max-w-full object-contain" />
                ) : (
                  <span className="text-[10px] text-muted-foreground">No logo</span>
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className="px-3 py-1.5 border border-border rounded-md text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:bg-muted w-fit">
                  {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                  Upload image
                  <input
                    type="file"
                    accept={BRANDING_LOGO_TYPES.join(",")}
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) upload(f);
                      e.target.value = "";
                    }}
                  />
                </label>
                {form.logo_url && (
                  <button type="button" onClick={() => setForm({ ...form, logo_url: "" })} className="text-xs text-muted-foreground hover:text-destructive text-left">
                    Remove logo
                  </button>
                )}
                <span className="text-[11px] text-muted-foreground">PNG, JPG, SVG or WebP · max 1 MB</span>
              </div>
            </div>
          </Field>
          <Field label="Brand colour">
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={colorOk && form.brand_color ? form.brand_color : "#2E5CF6"}
                onChange={(e) => setForm({ ...form, brand_color: e.target.value.toUpperCase() })}
                className="h-9 w-12 rounded border border-border bg-background p-0.5"
                aria-label="Pick brand colour"
              />
              <input
                value={form.brand_color}
                onChange={(e) => setForm({ ...form, brand_color: e.target.value })}
                placeholder="#2E5CF6"
                maxLength={7}
                className={`${inputCls} font-mono ${colorOk ? "" : "border-destructive"}`}
              />
            </div>
          </Field>
          <div className="md:col-span-2">
            <Field label="Invoice footer">
              <textarea
                value={form.invoice_footer}
                onChange={(e) => setForm({ ...form, invoice_footer: e.target.value })}
                maxLength={500}
                rows={3}
                placeholder="Bank details, payment terms, registration number, thank-you note…"
                className={inputCls}
              />
            </Field>
          </div>
        </fieldset>
        <div className="flex items-center gap-3 mt-6">
          <button
            onClick={save}
            disabled={saving || !isAdmin || !colorOk}
            className="px-4 py-2 bg-accent text-accent-foreground rounded-md font-medium text-sm flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            Save branding
          </button>
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      </Card>
      <p className="text-xs text-muted-foreground">
        The product name shown on the login page and browser tab ({APP_NAME}) is set by whoever deploys the app, using{" "}
        <code>VITE_APP_NAME</code> / <code>VITE_APP_LOGO_URL</code> in <code>.env</code> — see HowToSetup.md → Branding.
      </p>
    </div>
  );
}

/* ───── Profile ───── */
function ProfilePanel() {
  const { user } = useAuth();
  const [fullName, setFullName] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .single()
      .then(({ data }) => setFullName(data?.full_name ?? ""));
  }, [user]);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    setMsg(null);
    const { error } = await supabase
      .from("profiles")
      .update({ full_name: fullName })
      .eq("id", user.id);
    setSaving(false);
    if (error) setMsg(error.message);
    else {
      setMsg("Saved");
      setTimeout(() => setMsg(null), 2000);
    }
  };

  return (
    <Card title="Your profile" subtitle="Shown to teammates across the workspace">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="Full name">
          <input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Email">
          <input value={user?.email ?? ""} disabled className={inputCls + " opacity-60"} />
        </Field>
      </div>
      <div className="flex items-center gap-3 mt-6">
        <button
          onClick={save}
          disabled={saving}
          className="px-4 py-2 bg-accent text-accent-foreground rounded-md font-medium text-sm flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          Save
        </button>
        {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      </div>
    </Card>
  );
}

/* ───── Team ───── */
function TeamPanel() {
  const { currentOrg } = useOrg();
  const { user } = useAuth();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [myRole, setMyRole] = useState<Role | null>(null);

  const load = async () => {
    if (!currentOrg) return;
    setLoading(true);
    // organization_members has no FK to profiles, so join in the client.
    const { data } = await supabase
      .from("organization_members")
      .select("id,user_id,role,created_at")
      .eq("organization_id", currentOrg.id)
      .order("created_at", { ascending: true });
    const rows = (data ?? []) as Omit<Member, "profile">[];
    const { data: profiles } = rows.length
      ? await supabase
          .from("profiles")
          .select("id,full_name,avatar_url")
          .in("id", rows.map((m) => m.user_id))
      : { data: [] };
    const list: Member[] = joinById(
      rows,
      "user_id",
      (profiles ?? []) as { id: string; full_name: string | null; avatar_url: string | null }[],
      "profile",
      (p) => ({ full_name: p.full_name, avatar_url: p.avatar_url }),
    );
    setMembers(list);
    setMyRole(list.find((m) => m.user_id === user?.id)?.role ?? null);
    setLoading(false);
  };

  useEffect(() => {
    load(); /* eslint-disable-next-line */
  }, [currentOrg?.id, user?.id]);

  const canManage = myRole === "owner" || myRole === "admin";

  const changeRole = async (id: string, role: Role) => {
    await supabase.from("organization_members").update({ role }).eq("id", id).eq("organization_id", currentOrg!.id);
    load();
  };

  const remove = async (id: string) => {
    if (!confirm("Remove this member from the workspace?")) return;
    await supabase.from("organization_members").delete().eq("id", id).eq("organization_id", currentOrg!.id);
    load();
  };

  if (!currentOrg) return <Empty>No workspace selected.</Empty>;

  return (
    <Card
      title="Team members"
      subtitle={canManage ? "Manage roles and access" : "Read-only — contact an owner or admin"}
    >
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 border-b border-border">
            <tr>
              <th className="px-4 py-2.5 text-left font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
                Member
              </th>
              <th className="px-4 py-2.5 text-left font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
                Role
              </th>
              <th className="px-4 py-2.5 text-left font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">
                Joined
              </th>
              <th className="px-4 py-2.5"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading && (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {members.map((m) => {
              const isSelf = m.user_id === user?.id;
              const isOwner = m.role === "owner";
              const editable = canManage && !isOwner && !isSelf;
              return (
                <tr key={m.id} className="hover:bg-muted/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="size-8 rounded-full bg-accent/10 text-accent flex items-center justify-center text-[11px] font-bold uppercase">
                        {(m.profile?.full_name ?? "?").slice(0, 2)}
                      </div>
                      <div>
                        <div className="font-medium">
                          {m.profile?.full_name ?? "Unknown"}{" "}
                          {isSelf && (
                            <span className="text-[10px] text-muted-foreground">(you)</span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {editable ? (
                      <select
                        value={m.role}
                        onChange={(e) => changeRole(m.id, e.target.value as Role)}
                        className="bg-background border border-border rounded px-2 py-1 text-xs font-mono uppercase"
                      >
                        {ROLES.filter((r) => r !== "owner").map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-muted">
                        {m.role}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground text-xs">
                    {fmtDate(m.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {editable && (
                      <button
                        onClick={() => remove(m.id)}
                        className="p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                        title="Remove"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground mt-4">
        Invitations are coming soon. For now, share the signup link — new accounts get their own
        workspace and can be added here on request.
      </p>
    </Card>
  );
}

/* ───── AI (bring-your-own-key) ───── */
function AiPanel() {
  const { user, session } = useAuth();
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const savedKey = typeof meta.openrouter_api_key === "string" ? meta.openrouter_api_key : "";
  const savedModel = typeof meta.openrouter_model === "string" ? meta.openrouter_model : "";

  useEffect(() => {
    if (user) setModel(savedModel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id ?? ""]);

  const save = async () => {
    if (!session) return;
    const key = apiKey.trim();
    if (key && !key.startsWith("sk-or-")) {
      setErr('OpenRouter keys start with "sk-or-" — that doesn\'t look like one.');
      return;
    }
    setSaving(true);
    setMsg(null);
    setErr(null);
    const data: Record<string, string | null> = { openrouter_model: model.trim() || null };
    if (key) data.openrouter_api_key = key;
    const { error } = await supabase.auth.updateUser({ data });
    setSaving(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setApiKey("");
    setMsg(
      key
        ? "Saved — Freya now uses your OpenRouter key."
        : savedKey
          ? "Saved — OpenRouter key already active."
          : "Saved.",
    );
    setTimeout(() => setMsg(null), 2500);
  };

  const removeKey = async () => {
    if (!session) return;
    setRemoving(true);
    setErr(null);
    const { error } = await supabase.auth.updateUser({ data: { openrouter_api_key: null } });
    setRemoving(false);
    if (error) {
      setErr(error.message);
      return;
    }
    setMsg("Key removed — Freya falls back to the platform default.");
    setTimeout(() => setMsg(null), 2500);
  };

  const maskedKey = savedKey
    ? savedKey.slice(0, 9) + "•".repeat(Math.max(6, savedKey.length - 13)) + savedKey.slice(-4)
    : "";

  return (
    <Card
      title="Freya's AI model"
      subtitle="Bring your own OpenRouter key — Freya runs on the model you choose"
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Field label="OpenRouter API key">
          <div className="relative">
            <Key className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type={show ? "text" : "password"}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={savedKey ? maskedKey : "sk-or-v1-…"}
              autoComplete="off"
              spellCheck={false}
              className={inputCls + " pl-9 pr-10 font-mono text-[13px]"}
            />
            <button
              type="button"
              onClick={() => setShow((s) => !s)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              title={show ? "Hide" : "Show"}
            >
              {show ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
        </Field>
        <Field label="Model (optional)">
          <input
            value={model}
            onChange={(e) => setModel(e.target.value)}
            placeholder="google/gemini-2.5-flash"
            spellCheck={false}
            className={inputCls + " font-mono text-[13px]"}
          />
        </Field>
      </div>

      <div className="flex items-start gap-2 mt-3 p-3 rounded-md bg-muted/30 border border-border">
        <Sparkles className="size-3.5 mt-0.5 text-accent shrink-0" />
        <p className="text-xs text-muted-foreground leading-relaxed">
          {savedKey ? (
            <>
              Connected with your key <span className="font-mono text-[11px]">{maskedKey}</span>
              {savedModel && (
                <>
                  {" "}
                  using model <span className="font-mono text-[11px]">{savedModel}</span>
                </>
              )}
              .{" "}
              <button
                onClick={removeKey}
                className="underline hover:text-destructive transition-colors disabled:opacity-50"
                disabled={removing}
              >
                {removing ? "Removing…" : "Remove key"}
              </button>
            </>
          ) : (
            <>
              No personal key yet — Freya uses the platform's default model while in beta.{" "}
              <a
                href="https://openrouter.ai/keys"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-foreground transition-colors"
              >
                Get a free OpenRouter key ↗
              </a>{" "}
            </>
          )}
        </p>
      </div>

      <p className="text-[11px] text-muted-foreground mt-3">
        Your key is stored in your account's secure user metadata and is only readable by our server
        when serving your own AI Agent requests — it's never shared, logged, or used for other
        users.
      </p>

      <div className="flex items-center gap-3 mt-6">
        <button
          onClick={save}
          disabled={saving}
          className="px-4 py-2 bg-accent text-accent-foreground rounded-md font-medium text-sm flex items-center gap-2 hover:opacity-90 transition-opacity disabled:opacity-50"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          Save
        </button>
        {(msg || err) && (
          <span className={`text-xs ${err ? "text-destructive" : "text-muted-foreground"}`}>
            {err ?? msg}
          </span>
        )}
      </div>
    </Card>
  );
}

/* ───── helpers ───── */
const inputCls =
  "w-full bg-background border border-border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent/30 focus:border-accent";

function Card({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="border border-border rounded-xl bg-card p-6 animate-reveal">
      <div className="mb-5">
        <h2 className="font-bold text-base tracking-tight">{title}</h2>
        {subtitle && <p className="text-sm text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
        {label}
      </span>
      {children}
    </label>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="p-12 text-center text-muted-foreground border border-dashed border-border rounded-xl">
      {children}
    </div>
  );
}
